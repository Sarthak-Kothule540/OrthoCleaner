// Moves the trimline a chosen distance (1 to 5 mm) onto the gum, away from the teeth.
//
// How:
//   1. the scan's triangles touching the trimline are set aside; this cuts the scan into the
//      teeth side and the gum side. The teeth side is the big piece lowest down on the upper
//      jaw (the crowns point down) or highest up on the lower jaw.
//   2. from the trimline, the distance over the scan surface is measured for every point on
//      the gum side (it never crosses into the teeth side)
//   3. the new line is drawn where that distance equals the chosen mm. Because it is a line of
//      equal distance, it never crosses itself, also between the teeth where the line dips.
//   4. it is turned the same way and started at the same place as the exe's line, and
//      written with points about as far apart as the exe's points.
const fs = require("fs");

const WELD = 1e4; // corners closer than 0.0001 mm count as the same point
const LINE_STEP = 0.1; // the trimline is sampled every 0.1 mm
const MIN_PIECE = 0.05;
const MAX_BAND = 1.5; // widest band (mm) tried around the line when it does not lie exactly on the scan // pieces smaller than 5% of the scan are ignored when finding the teeth side

// ---------------- reading ----------------

function readStlTriangles(file) {
  const buf = fs.readFileSync(file);
  if (buf.length >= 84 && 84 + buf.readUInt32LE(80) * 50 === buf.length) {
    const n = buf.readUInt32LE(80);
    const V = new Float32Array(n * 9);
    for (let t = 0; t < n; t++) for (let i = 0; i < 9; i++) V[t * 9 + i] = buf.readFloatLE(84 + t * 50 + 12 + i * 4);
    return V;
  }
  // text STL
  const nums = [];
  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
  const text = buf.toString("utf8");
  let m;
  while ((m = re.exec(text))) nums.push(+m[1], +m[2], +m[3]);
  return Float32Array.from(nums);
}

function readPoints(file) {
  const pts = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const p = line.trim().split(/[,;\s]+/).map(Number);
    if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) pts.push(p.slice(0, 3));
  }
  return pts;
}

function densify(pts) {
  const dense = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length]; // closed line
    const len = dist(a, b);
    if (len > 5) {
      dense.push(a); // a big jump: do not fill it
      continue;
    }
    const steps = Math.max(1, Math.ceil(len / LINE_STEP));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return dense;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// nearest distance from a point to the dense line, searched within `reach` mm (else Infinity)
function makeLineDistance(points, reach) {
  const cell = reach;
  const grid = new Map();
  const key = (i, j, k) => i + "," + j + "," + k;
  for (const p of points) {
    const k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  return (x, y, z) => {
    const i0 = Math.floor(x / cell);
    const j0 = Math.floor(y / cell);
    const k0 = Math.floor(z / cell);
    let best = Infinity;
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++)
        for (let k = k0 - 1; k <= k0 + 1; k++) {
          const c = grid.get(key(i, j, k));
          if (!c) continue;
          for (const p of c) {
            const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2;
            if (d < best) best = d;
          }
        }
    best = Math.sqrt(best);
    return best <= reach ? best : Infinity;
  };
}

// how far the line is from the scan at its worst place (nearest scan corner, mm)
function lineGap(line, P) {
  const cell = 1;
  const grid = new Map();
  const key = (i, j, k) => i + "," + j + "," + k;
  for (let i = 0; i < P.length; i += 3) {
    const k = key(Math.floor(P[i] / cell), Math.floor(P[i + 1] / cell), Math.floor(P[i + 2] / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  let worst = 0;
  for (let s = 0; s < line.length; s += 5) {
    const [x, y, z] = line[s];
    const i0 = Math.floor(x / cell);
    const j0 = Math.floor(y / cell);
    const k0 = Math.floor(z / cell);
    let best = Infinity;
    for (let r = 1; r <= 5 && best > (r - 1) * cell; r++) {
      best = Infinity;
      for (let i = i0 - r; i <= i0 + r; i++)
        for (let j = j0 - r; j <= j0 + r; j++)
          for (let k = k0 - r; k <= k0 + r; k++) {
            const c = grid.get(key(i, j, k));
            if (!c) continue;
            for (const q of c) best = Math.min(best, Math.hypot(P[q] - x, P[q + 1] - y, P[q + 2] - z));
          }
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

// small binary heap for the distance search
class Heap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  push(key, val) {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop() {
    const k = this.k;
    const v = this.v;
    const topV = v[0];
    const lastK = k.pop();
    const lastV = v.pop();
    const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lastK) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return topV;
  }
  get size() {
    return this.k.length;
  }
}

// ---------------- the offset ----------------

// scanFile: the (cleaned) scan, lineFile: the exe's Trimline.csv, mm: distance onto the gum.
// Returns { points: [[x,y,z], ...], closed, note }
function offsetTrimline(scanFile, lineFile, jaw, mm) {
  const orig = readPoints(lineFile);
  if (orig.length < 3) throw new Error(`The ${jaw} trimline has too few points`);
  if (!(mm > 0)) return { points: orig, closed: true, note: "no offset" };

  const V = readStlTriangles(scanFile);
  const n = V.length / 9;
  if (n < 10) throw new Error(`The ${jaw} scan has no triangles`);

  // weld the corners into points
  const ids = new Map();
  const F = new Int32Array(n * 3);
  const P = [];
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < 3; c++) {
      const o = t * 9 + c * 3;
      const key = Math.round(V[o] * WELD) + "," + Math.round(V[o + 1] * WELD) + "," + Math.round(V[o + 2] * WELD);
      let id = ids.get(key);
      if (id === undefined) {
        id = P.length / 3;
        ids.set(key, id);
        P.push(V[o], V[o + 1], V[o + 2]);
      }
      F[t * 3 + c] = id;
    }
  }
  const nP = P.length / 3;
  const pt = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];

  // edges between points, with their lengths
  const nbr = Array.from({ length: nP }, () => []);
  let edgeSum = 0;
  let edgeCount = 0;
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < 3; c++) {
      const a = F[t * 3 + c];
      const b = F[t * 3 + ((c + 1) % 3)];
      if (a === b) continue;
      const l = dist(pt(a), pt(b));
      nbr[a].push(b, l);
      nbr[b].push(a, l);
      edgeSum += l;
      edgeCount++;
    }
  }
  const meanEdge = edgeSum / Math.max(1, edgeCount);

  // 1. set aside triangles touching the line, then find the teeth side.
  //    If the line does not lie exactly on the cleaned scan, a thin band can leave a gap
  //    (teeth and gum stay joined), so a wider band is tried until the two sides separate.
  const line = densify(orig);
  const lineDist = makeLineDistance(line, MAX_BAND);
  const dLine = new Float64Array(nP);
  for (let i = 0; i < nP; i++) dLine[i] = lineDist(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  const gap = lineGap(line, P);

  const parent = new Int32Array(nP);
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const triZ = (t) => (V[t * 9 + 2] + V[t * 9 + 5] + V[t * 9 + 8]) / 3;
  const splitAtLine = (band) => {
    const aside = new Uint8Array(n);
    for (let t = 0; t < n; t++) {
      for (let c = 0; c < 3; c++) if (dLine[F[t * 3 + c]] < band) aside[t] = 1;
    }
    for (let i = 0; i < nP; i++) parent[i] = i;
    for (let t = 0; t < n; t++) {
      if (aside[t]) continue;
      const a = find(F[t * 3]);
      parent[find(F[t * 3 + 1])] = a;
      parent[find(F[t * 3 + 2])] = a;
    }
    const pieces = new Map(); // root -> { count, zSum }
    for (let t = 0; t < n; t++) {
      if (aside[t]) continue;
      const r = find(F[t * 3]);
      if (!pieces.has(r)) pieces.set(r, { count: 0, zSum: 0 });
      const st = pieces.get(r);
      st.count++;
      st.zSum += triZ(t);
    }
    const big = [...pieces].filter(([, st]) => st.count >= MIN_PIECE * n);
    if (big.length < 2) return null; // teeth and gum are still one piece
    let teeth = -1;
    let teethZ = 0;
    for (const [r, st] of big) {
      const z = st.zSum / st.count;
      if (teeth < 0 || (jaw === "upper" ? z < teethZ : z > teethZ)) {
        teeth = r;
        teethZ = z;
      }
    }
    return { band, aside, teeth };
  };
  const firstBand = Math.max(0.25, 0.75 * meanEdge);
  let sep = null;
  for (const band of [firstBand, 0.4, 0.6, 0.9, 1.2, MAX_BAND]) {
    if (band < firstBand) continue;
    sep = splitAtLine(band);
    if (sep) break;
  }
  if (!sep) {
    throw new Error(
      `Could not find the gum side of the ${jaw} trimline: the line does not go all the way round on the cleaned scan ` +
        `(it is up to ${gap.toFixed(2)} mm away from the scan)`
    );
  }
  const { band, aside, teeth } = sep;

  // every point gets a side: 1 = teeth, 2 = gum. The points in the band take the side
  // of the nearest point outside it.
  const side = new Uint8Array(nP);
  for (let t = 0; t < n; t++) {
    if (aside[t]) continue;
    const sd = find(F[t * 3]) === teeth ? 1 : 2;
    for (let c = 0; c < 3; c++) side[F[t * 3 + c]] = sd;
  }
  {
    const near = new Float64Array(nP).fill(Infinity);
    const h = new Heap();
    for (let i = 0; i < nP; i++) {
      if (side[i]) {
        near[i] = 0;
        h.push(0, i);
      }
    }
    while (h.size) {
      const i = h.pop();
      const list = nbr[i];
      for (let e = 0; e < list.length; e += 2) {
        const j = list[e];
        const nd = near[i] + list[e + 1];
        if (nd < near[j]) {
          near[j] = nd;
          side[j] = side[i];
          h.push(nd, j);
        }
      }
    }
  }
  const onTeeth = new Uint8Array(nP);
  for (let i = 0; i < nP; i++) onTeeth[i] = side[i] === 1 ? 1 : 0;

  // 2. distance over the surface from the line, on the gum side only
  const D = new Float64Array(nP).fill(Infinity);
  const heap = new Heap();
  for (let i = 0; i < nP; i++) {
    // every gum-side point close to the line starts with its straight distance to the line
    if (!onTeeth[i] && dLine[i] < Infinity) {
      D[i] = dLine[i];
      heap.push(D[i], i);
    }
  }
  const limit = mm + 2 * meanEdge + 0.5;
  while (heap.size) {
    const i = heap.pop();
    const di = D[i];
    if (di > limit) break;
    const list = nbr[i];
    for (let e = 0; e < list.length; e += 2) {
      const j = list[e];
      if (onTeeth[j]) continue;
      const nd = di + list[e + 1];
      if (nd < D[j]) {
        D[j] = nd;
        heap.push(nd, j);
      }
    }
  }

  // 3. the line where the distance equals mm (one short segment per triangle it crosses)
  const crossPoint = new Map(); // edge "a_b" -> [x, y, z]
  const links = new Map(); // edge -> list of edges joined to it
  const edgeKey = (a, b) => (a < b ? a + "_" + b : b + "_" + a);
  const addLink = (a, b) => {
    if (!links.has(a)) links.set(a, []);
    links.get(a).push(b);
  };
  for (let t = 0; t < n; t++) {
    const tri = [F[t * 3], F[t * 3 + 1], F[t * 3 + 2]];
    if (tri.some((i) => onTeeth[i])) continue;
    const hits = [];
    for (let c = 0; c < 3; c++) {
      const a = tri[c];
      const b = tri[(c + 1) % 3];
      const inA = D[a] < mm;
      const inB = D[b] < mm;
      if (inA === inB) continue;
      const k = edgeKey(a, b);
      if (!crossPoint.has(k)) {
        const da = Math.min(D[a], limit);
        const db = Math.min(D[b], limit);
        const s = Math.min(1, Math.max(0, (mm - da) / (db - da)));
        const A = pt(a);
        const B = pt(b);
        crossPoint.set(k, [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, A[2] + (B[2] - A[2]) * s]);
      }
      hits.push(k);
    }
    if (hits.length === 2) {
      addLink(hits[0], hits[1]);
      addLink(hits[1], hits[0]);
    }
  }

  // chain the segments into lines and keep the longest
  const used = new Set();
  let best = null;
  let bestLen = 0;
  let bestClosed = false;
  for (const start of links.keys()) {
    if (used.has(start)) continue;
    // walk to one end first (for an open chain), then collect the whole chain
    let end = start;
    let prev = null;
    const seen = new Set([start]);
    for (;;) {
      const next = (links.get(end) || []).find((x) => x !== prev && !seen.has(x));
      if (next === undefined) break;
      seen.add(next);
      prev = end;
      end = next;
    }
    const chain = [end];
    used.add(end);
    prev = null;
    let cur = end;
    let closed = false;
    for (;;) {
      const nexts = links.get(cur) || [];
      const next = nexts.find((x) => x !== prev && !used.has(x));
      if (next === undefined) {
        closed = chain.length > 2 && nexts.includes(chain[0]);
        break;
      }
      used.add(next);
      chain.push(next);
      prev = cur;
      cur = next;
    }
    let len = 0;
    for (let i = 1; i < chain.length; i++) len += dist(crossPoint.get(chain[i - 1]), crossPoint.get(chain[i]));
    if (len > bestLen) {
      bestLen = len;
      best = chain.map((k) => crossPoint.get(k));
      bestClosed = closed;
    }
  }
  if (!best || best.length < 10) throw new Error(`Could not move the ${jaw} trimline ${mm} mm onto the gum`);

  // 4. same direction and start as the exe's line, then even spacing
  let origLen = 0;
  for (let i = 1; i < orig.length; i++) origLen += dist(orig[i - 1], orig[i]);
  const spacing = Math.max(0.05, origLen / Math.max(1, orig.length - 1));

  const nearestIndex = (p) => {
    let bi = 0;
    let bd = Infinity;
    for (let i = 0; i < best.length; i++) {
      const d = dist(best[i], p);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    return bi;
  };
  if (bestClosed) {
    const s = nearestIndex(orig[0]);
    best = best.slice(s).concat(best.slice(0, s));
    // compare with a point a little way along the exe's line
    const probe = orig[Math.min(orig.length - 1, Math.round(orig.length * 0.1))];
    const i = nearestIndex(probe);
    if (i > best.length / 2) best = [best[0]].concat(best.slice(1).reverse());
  } else if (dist(best[0], orig[0]) > dist(best[best.length - 1], orig[0])) {
    best.reverse();
  }

  const loop = bestClosed ? best.concat([best[0]]) : best;
  const out = [loop[0]];
  let carry = 0;
  for (let i = 1; i < loop.length; i++) {
    const a = loop[i - 1];
    const b = loop[i];
    const l = dist(a, b);
    let s = spacing - carry;
    while (s <= l) {
      const t = s / l;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      s += spacing;
    }
    carry = l - (s - spacing);
  }
  if (bestClosed) {
    // the exe's file ends where it starts: do the same
    if (dist(out[out.length - 1], out[0]) < spacing * 0.5) out.pop();
    out.push(out[0].slice());
  }

  return {
    points: out,
    closed: bestClosed,
    note:
      `(line up to ${gap.toFixed(2)} mm from the scan, band ${band.toFixed(2)} mm)` +
      (bestClosed ? "" : " (the line reached the edge of the scan, so it is not closed)"),
  };
}

function pointsToCsv(points) {
  return points.map((p) => p.map((v) => v.toFixed(6)).join(",")).join("\n") + "\n";
}

module.exports = { offsetTrimline, pointsToCsv };
