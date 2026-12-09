// Trimline helpers (copied from the Segmentation app latUtils.js)
import * as THREE from "three";

// number of editable points on the trimline of one jaw
export const TRIMLINE_HANDLES = 64;

// CSV text: one point per line as "x,y,z"  ->  list of 3D points
export function parseCsvPoints(text) {
  const points = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/[,;\s]+/).map(Number);
    // lines that are not 3 numbers (empty lines, a header) are skipped
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      points.push(new THREE.Vector3(parts[0], parts[1], parts[2]));
    }
  }
  return points;
}

// Trimline.csv points -> { points (the editable points), total, closed } or null
export function makeTrimlineData(allPoints, handles = TRIMLINE_HANDLES) {
  if (!allPoints || allPoints.length < 4) return null;

  // closed if the line ends where it starts
  const closed = allPoints[0].distanceTo(allPoints[allPoints.length - 1]) < 0.5;
  const pts = closed ? allPoints.slice(0, -1) : allPoints; // the last point repeats the first

  const n = pts.length;
  const count = Math.min(handles, n);
  const points = [];
  for (let i = 0; i < count; i++) {
    const index = closed ? Math.floor((i * n) / count) : Math.round((i * (n - 1)) / (count - 1));
    points.push(pts[index].clone());
  }

  return { points, total: allPoints.length, closed };
}

// edited trimline -> CSV text, with the same number of points as the original file
export function trimlineToCsv(trimline) {
  const curve = new THREE.CatmullRomCurve3(trimline.points, trimline.closed, "centripetal");
  const pts = curve.getPoints(Math.max(trimline.total - 1, 1));
  return pts.map((p) => `${p.x},${p.y},${p.z}`).join("\n") + "\n";
}

// loads Trimline.csv from the backend -> editable trimline
export async function loadTrimline(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Trimline could not be loaded (status ${res.status})`);
  return makeTrimlineData(parseCsvPoints(await res.text()));
}

// sends the edited trimline of one jaw to the backend, which overwrites Trimline.csv
export async function saveTrimline(backendUrl, jaw, trimline) {
  const res = await fetch(`${backendUrl}/api/save-trimline`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jaw, csv: trimlineToCsv(trimline) }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.message);
  return result;
}
