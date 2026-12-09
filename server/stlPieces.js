// Makes the trimmed model from the exe's TrimModel.stl.
//
// The exe cuts the scan along the trimline, but its file still holds the gum strip on the
// other side of the cut, and in a few places the strip is still joined to the model right
// at the trimline. So:
//   1. the triangles touching the trimline (closer than 0.2 mm) are set aside; this breaks
//      the joins, so the model and the strip become separate pieces
//   2. the biggest piece is the trimmed model (if two pieces are close in size, the one on the
//      teeth side: lower on the upper jaw, higher on the lower jaw)
//   3. the set-aside triangles go back to the piece they touch (each one to the nearest piece),
//      so the model keeps its full edge; the ones that belong to the strip are dropped
//   4. everything that is not the model (the strip, loose crumbs) is dropped
const fs = require("fs");

const WELD = 1e4; // corners closer than 0.0001 mm count as the same point
const NEAR_LINE = 0.2; // triangles closer than this to the trimline (mm) are set aside in step 1
const LINE_STEP = 0.1; // the trimline is sampled every 0.1 mm
const CELL = 0.5; // size of the search grid (mm), must be bigger than NEAR_LINE

function isBinaryStl(buf) {
  if (buf.length < 84) return false;
  const n = buf.readUInt32LE(80);
  return 84 + n * 50 === buf.length;
}

// Trimline.csv -> dense list of [x, y, z] points along the line
function readTrimline(file) {
  const pts = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const p = line.trim().split(/[,;\s]+/).map(Number);
    if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) pts.push(p.slice(0, 3));
  }
  if (pts.length < 2) return null;
  const dense = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length]; // closed line: the last point joins the first
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const steps = Math.max(1, Math.ceil(len / LINE_STEP));
    if (len > 5) {
      dense.push(a); // a big jump (open line): do not fill it
      continue;
    }
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return dense;
}

// "is this point closer than NEAR_LINE to the trimline?" (3D)
function makeNearLine(points) {
  const grid = new Map();
  const key = (i, j, k) => i + "," + j + "," + k;
  for (const p of points) {
    const k = key(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL), Math.floor(p[2] / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  const r2 = NEAR_LINE * NEAR_LINE;
  return (x, y, z) => {
    const i0 = Math.floor(x / CELL);
    const j0 = Math.floor(y / CELL);
    const k0 = Math.floor(z / CELL);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++)
        for (let k = k0 - 1; k <= k0 + 1; k++) {
          const cell = grid.get(key(i, j, k));
          if (!cell) continue;
          for (const p of cell) {
            if ((p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2 < r2) return true;
          }
        }
    return false;
  };
}

// srcFile: the exe's TrimModel.stl, trimlineFile: the Trimline.csv it was cut with.
// Writes the trimmed model to dstFile and returns numbers for the log.
function makeTrimmedModel(srcFile, trimlineFile, jaw, dstFile) {
  const buf = fs.readFileSync(srcFile);

  // only binary STL can be changed; anything else is copied unchanged
  if (!isBinaryStl(buf)) {
    if (srcFile !== dstFile) fs.copyFileSync(srcFile, dstFile);
    return { total: null, removed: 0, kept: null, note: "not a binary STL, copied unchanged" };
  }
  const n = buf.readUInt32LE(80);

  // corners of every triangle, and a point number for each corner (same place = same number)
  const V = new Float32Array(n * 9);
  for (let t = 0; t < n; t++) for (let i = 0; i < 9; i++) V[t * 9 + i] = buf.readFloatLE(84 + t * 50 + 12 + i * 4);
  const ids = new Map();
  const F = new Int32Array(n * 3);
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < 3; c++) {
      const o = t * 9 + c * 3;
      const key = Math.round(V[o] * WELD) + "," + Math.round(V[o + 1] * WELD) + "," + Math.round(V[o + 2] * WELD);
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
      }
      F[t * 3 + c] = id;
    }
  }
  const nPoints = ids.size;

  // 1. set aside the triangles touching the trimline
  const line = trimlineFile && fs.existsSync(trimlineFile) ? readTrimline(trimlineFile) : null;
  const aside = new Uint8Array(n);
  let asideCount = 0;
  if (line) {
    const nearLine = makeNearLine(line);
    for (let t = 0; t < n; t++) {
      for (let c = 0; c < 3; c++) {
        const o = t * 9 + c * 3;
        if (nearLine(V[o], V[o + 1], V[o + 2])) {
          aside[t] = 1;
          asideCount++;
          break;
        }
      }
    }
  }

  // 2. pieces of the other triangles (union-find on the points)
  const parent = new Int32Array(nPoints);
  for (let i = 0; i < nPoints; i++) parent[i] = i;
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let t = 0; t < n; t++) {
    if (aside[t]) continue;
    const a = find(F[t * 3]);
    for (let c = 1; c < 3; c++) {
      const b = find(F[t * 3 + c]);
      if (a !== b) parent[b] = a;
    }
  }
  const size = new Map();
  for (let t = 0; t < n; t++) {
    if (aside[t]) continue;
    const g = find(F[t * 3]);
    size.set(g, (size.get(g) || 0) + 1);
  }
  let model = -1;
  let best = 0;
  for (const [g, c] of size) {
    if (c > best) {
      best = c;
      model = g;
    }
  }
  // If another piece is almost as big, pick by height instead: the model holds the teeth,
  // which point down on the upper jaw and up on the lower jaw (Z is up in the scans).
  const big = [...size].filter(([, c]) => c >= best * 0.3).map(([g]) => g);
  if (big.length > 1) {
    const sumZ = new Map(big.map((g) => [g, 0]));
    for (let t = 0; t < n; t++) {
      if (aside[t]) continue;
      const g = find(F[t * 3]);
      if (sumZ.has(g)) sumZ.set(g, sumZ.get(g) + (V[t * 9 + 2] + V[t * 9 + 5] + V[t * 9 + 8]) / 3);
    }
    const meanZ = (g) => sumZ.get(g) / size.get(g);
    model = big.reduce((a, b) => ((jaw === "upper" ? meanZ(b) < meanZ(a) : meanZ(b) > meanZ(a)) ? b : a));
  }

  // label of every point: its piece (-1 = only used by set-aside triangles)
  const label = new Int32Array(nPoints).fill(-1);
  for (let t = 0; t < n; t++) {
    if (aside[t]) continue;
    const g = find(F[t * 3]);
    for (let c = 0; c < 3; c++) label[F[t * 3 + c]] = g;
  }

  // 3. give the set-aside triangles back to the piece they touch, ring by ring from the pieces
  //    (so a join between model and strip is split in the middle)
  const triLabel = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) if (!aside[t]) triLabel[t] = find(F[t * 3]);
  let pending = [];
  for (let t = 0; t < n; t++) if (aside[t]) pending.push(t);
  while (pending.length) {
    const next = [];
    const newly = [];
    for (const t of pending) {
      let g = -1;
      for (let c = 0; c < 3 && g === -1; c++) g = label[F[t * 3 + c]];
      if (g === -1) next.push(t);
      else newly.push([t, g]);
    }
    if (!newly.length) break; // the rest touches no piece at all (loose)
    for (const [t, g] of newly) {
      triLabel[t] = g;
      for (let c = 0; c < 3; c++) if (label[F[t * 3 + c]] === -1) label[F[t * 3 + c]] = g;
    }
    pending = next;
  }

  // 4. keep only the model
  let kept = 0;
  for (let t = 0; t < n; t++) if (triLabel[t] === model) kept++;
  const out = Buffer.alloc(84 + kept * 50);
  buf.copy(out, 0, 0, 80); // keep the header
  out.writeUInt32LE(kept, 80);
  let k = 0;
  for (let t = 0; t < n; t++) {
    if (triLabel[t] !== model) continue;
    buf.copy(out, 84 + k * 50, 84 + t * 50, 84 + t * 50 + 50);
    k++;
  }
  fs.writeFileSync(dstFile, out);

  return {
    total: n,
    removed: n - kept,
    kept,
    note: line ? `(${asideCount} triangles at the trimline checked, ${size.size} pieces)` : "no trimline found: kept the biggest piece only",
  };
}

module.exports = { makeTrimmedModel };
