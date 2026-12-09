// Makes the trimmed model from the exe's TrimModel.stl.
// The exe's file still holds the gum strip on the far side of the trimline (above it on the
// upper jaw, below it on the lower jaw), and that strip is joined to the model in places.
// So:
//   1. every triangle on the gum side of the trimline is removed (cut along the trimline)
//   2. of what is left, small loose pieces (crumbs) are dropped; the big piece(s) stay
// Z is up in the scans: the upper jaw keeps what is BELOW its trimline, the lower jaw what is ABOVE.
const fs = require("fs");

const WELD = 1e4; // corners closer than 0.0001 mm count as the same point
const LINE_STEP = 0.25; // the trimline is sampled every 0.25 mm
const CELL = 2; // size of the search grid (mm)
const CRUMB = 0.05; // a piece smaller than 5% of the biggest piece is a loose crumb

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
  if (pts.length < 3) return null;
  const dense = [];
  const last = pts[pts.length - 1];
  const closed = Math.hypot(pts[0][0] - last[0], pts[0][1] - last[1], pts[0][2] - last[2]) < 2;
  const count = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const steps = Math.max(1, Math.ceil(len / LINE_STEP));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  if (!closed) dense.push(last);
  return dense;
}

// fast "which trimline point is nearest (seen from above, x and y only)"
function makeNearest(points) {
  const grid = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const p of points) {
    const k = key(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  return (x, y) => {
    const ci = Math.floor(x / CELL);
    const cj = Math.floor(y / CELL);
    let best = null;
    let bestD = Infinity;
    for (let r = 0; r < 500; r++) {
      // once something is found, rings farther than it cannot hold a nearer point
      if (best && (r - 1) * CELL > Math.sqrt(bestD)) break;
      for (let i = ci - r; i <= ci + r; i++) {
        for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue; // only the ring
          const cell = grid.get(key(i, j));
          if (!cell) continue;
          for (const p of cell) {
            const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
            if (d < bestD) {
              bestD = d;
              best = p;
            }
          }
        }
      }
    }
    return best;
  };
}

// triangle t of a binary STL buffer: its 3 corners as 9 numbers
function corners(buf, t) {
  const off = 84 + t * 50 + 12;
  const v = new Array(9);
  for (let i = 0; i < 9; i++) v[i] = buf.readFloatLE(off + i * 4);
  return v;
}

// drops the small loose pieces (crumbs) of the listed triangles
function biggestPiece(buf, list) {
  const pointIds = new Map();
  const corner = new Int32Array(list.length * 3);
  list.forEach((t, k) => {
    const v = corners(buf, t);
    for (let c = 0; c < 3; c++) {
      const key = Math.round(v[c * 3] * WELD) + "," + Math.round(v[c * 3 + 1] * WELD) + "," + Math.round(v[c * 3 + 2] * WELD);
      let id = pointIds.get(key);
      if (id === undefined) {
        id = pointIds.size;
        pointIds.set(key, id);
      }
      corner[k * 3 + c] = id;
    }
  });

  const parent = new Int32Array(pointIds.size);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let k = 0; k < list.length; k++) {
    const a = find(corner[k * 3]);
    for (let c = 1; c < 3; c++) {
      const b = find(corner[k * 3 + c]);
      if (a !== b) parent[b] = a;
    }
  }

  const count = new Map();
  for (let k = 0; k < list.length; k++) {
    const g = find(corner[k * 3]);
    count.set(g, (count.get(g) || 0) + 1);
  }
  let best = 0;
  for (const c of count.values()) best = Math.max(best, c);
  const big = new Set([...count].filter(([, c]) => c >= best * CRUMB).map(([g]) => g));
  return { kept: list.filter((t, k) => big.has(find(corner[k * 3]))), pieces: count.size };
}

// srcFile: the exe's TrimModel.stl, trimlineFile: the Trimline.csv it was cut with,
// jaw: "upper" or "lower". Writes the trimmed model to dstFile and returns numbers for the log.
function makeTrimmedModel(srcFile, trimlineFile, jaw, dstFile) {
  const buf = fs.readFileSync(srcFile);

  // only binary STL can be changed; anything else is copied unchanged
  if (!isBinaryStl(buf)) {
    if (srcFile !== dstFile) fs.copyFileSync(srcFile, dstFile);
    return { total: null, cut: 0, crumbs: 0, pieces: 1, kept: null, note: "not a binary STL, copied unchanged" };
  }
  const n = buf.readUInt32LE(80);
  let list = Array.from({ length: n }, (_, t) => t);

  // 1. cut along the trimline
  let cut = 0;
  const line = trimlineFile && fs.existsSync(trimlineFile) ? readTrimline(trimlineFile) : null;
  if (line) {
    const nearest = makeNearest(line);
    const keepBelow = jaw === "upper";
    list = list.filter((t) => {
      const v = corners(buf, t);
      const x = (v[0] + v[3] + v[6]) / 3;
      const y = (v[1] + v[4] + v[7]) / 3;
      const z = (v[2] + v[5] + v[8]) / 3;
      const p = nearest(x, y);
      const keep = keepBelow ? z <= p[2] : z >= p[2];
      if (!keep) cut++;
      return keep;
    });
  }

  // 2. drop the loose crumbs
  const before = list.length;
  const { kept, pieces } = biggestPiece(buf, list);

  const out = Buffer.alloc(84 + kept.length * 50);
  buf.copy(out, 0, 0, 80); // keep the header
  out.writeUInt32LE(kept.length, 80);
  kept.forEach((t, k) => buf.copy(out, 84 + k * 50, 84 + t * 50, 84 + t * 50 + 50));
  fs.writeFileSync(dstFile, out);

  return { total: n, cut, crumbs: before - kept.length, pieces, kept: kept.length, note: line ? "" : "no trimline found, nothing cut" };
}

module.exports = { makeTrimmedModel };
