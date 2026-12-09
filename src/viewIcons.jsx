// The six view-button icons (copied from the Segmentation app TopBar.jsx)

// =====================================================================
// View icons: pink jaw with real tooth shapes
// incisors = flat biting edge, canines = one sharp point,
// premolars = small point / two cusps, molars = wide with bumpy cusps.
// (the size of all six icons is set by jawProps)
// =====================================================================
const jawProps = { width: 38, height: 32, viewBox: "0 0 40 34" };
const flipX = "translate(40 0) scale(-1 1)";
const flipY = "translate(0 34) scale(1 -1)";

const GUM_LIGHT = "#ff9aa1";
const GUM = "#f2606d";
const GUM_DARK = "#d63f4e";
const SEAM = "#efb3b9"; // thin line around each tooth
const GROOVE = "#c9d1db"; // grooves on the biting surface

const Defs = ({ id }) => (
  <defs>
    <linearGradient id={`${id}-gum`} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={GUM_LIGHT} />
      <stop offset="0.45" stopColor={GUM} />
      <stop offset="1" stopColor={GUM_DARK} />
    </linearGradient>
    {/* round, shiny tooth: white in the middle, a little grey at the edges */}
    <radialGradient id={`${id}-tooth`} cx="0.45" cy="0.38" r="0.72">
      <stop offset="0" stopColor="#ffffff" />
      <stop offset="0.55" stopColor="#f7f9fb" />
      <stop offset="1" stopColor="#d3dae3" />
    </radialGradient>
  </defs>
);

const f = (n) => +n.toFixed(2);

// ---------------------------------------------------------------------
// one tooth seen from the front, hanging from the gum (top) down to its
// biting edge (tip). w = widest width. The neck at the gum is narrower.
// ---------------------------------------------------------------------
const frontTooth = (type, cx, top, tip, w) => {
  const h = tip - top;
  const n = w * 0.33; // half width at the neck
  const m = w * 0.5; // half width at the widest point
  const side = (s) =>
    // from the neck down to the widest point (s = -1 left, +1 right)
    `C${f(cx + s * (n + w * 0.04))} ${f(top + h * 0.3)} ${f(cx + s * m)} ${f(top + h * 0.45)} ${f(cx + s * m)} ${f(top + h * 0.68)}`;
  let edge;
  if (type === "central" || type === "lateral") {
    // flat biting edge, small round corners (lateral rounder)
    const r = type === "central" ? 0.14 : 0.26;
    edge =
      `C${f(cx + m)} ${f(tip - h * 0.06)} ${f(cx + m - w * r * 0.4)} ${f(tip)} ${f(cx + m - w * r)} ${f(tip)} ` +
      `Q${f(cx)} ${f(tip + h * 0.04)} ${f(cx - m + w * r)} ${f(tip)} ` +
      `C${f(cx - m + w * r * 0.4)} ${f(tip)} ${f(cx - m)} ${f(tip - h * 0.06)} ${f(cx - m)} ${f(top + h * 0.68)}`;
  } else if (type === "canine" || type === "premolar") {
    // one point in the middle (canine sharper and longer)
    const k = type === "canine" ? 0.22 : 0.3;
    edge =
      `C${f(cx + m)} ${f(tip - h * 0.16)} ${f(cx + w * k)} ${f(tip - h * 0.04)} ${f(cx)} ${f(tip)} ` +
      `C${f(cx - w * k)} ${f(tip - h * 0.04)} ${f(cx - m)} ${f(tip - h * 0.16)} ${f(cx - m)} ${f(top + h * 0.68)}`;
  } else {
    // molar: wide, two rounded cusps with a dip between them
    edge =
      `C${f(cx + m)} ${f(tip)} ${f(cx + w * 0.12)} ${f(tip + h * 0.02)} ${f(cx)} ${f(tip - h * 0.1)} ` +
      `C${f(cx - w * 0.12)} ${f(tip + h * 0.02)} ${f(cx - m)} ${f(tip)} ${f(cx - m)} ${f(top + h * 0.68)}`;
  }
  return (
    `M${f(cx - n)} ${f(top)} H${f(cx + n)} ${side(1)} ${edge} ` +
    `C${f(cx - m)} ${f(top + h * 0.45)} ${f(cx - n - w * 0.04)} ${f(top + h * 0.3)} ${f(cx - n)} ${f(top)} Z`
  );
};

// teeth from the middle outwards, mirrored to both sides
// list item: type, w (width), len (how far down the tip goes), gum (gum line shift)
const mirrorRow = (half, gap, scale = 1, cx = 20) => {
  const out = [];
  let x = cx + gap / 2;
  for (const t of half) {
    const w = t.w * scale;
    const c = x + w / 2;
    out.push({ ...t, w, cx: c }, { ...t, w, cx: 2 * cx - c });
    x += w + gap;
  }
  return out;
};

// small points of gum between the teeth
const Papillae = ({ edges, line, size = 1.7 }) => {
  const sorted = [...edges].sort((a, b) => a[0] - b[0]);
  const out = [];
  for (let i = 1; i < sorted.length; i++) {
    const x = (sorted[i - 1][1] + sorted[i][0]) / 2;
    const y = line(x) - 0.3;
    const hw = size * 0.62;
    out.push(
      <path key={i} d={`M${f(x - hw)} ${f(y)} Q${f(x)} ${f(y + size * 0.15)} ${f(x)} ${f(y + size)} Q${f(x)} ${f(y + size * 0.15)} ${f(x + hw)} ${f(y)} Z`} fill={GUM} />
    );
  }
  return out;
};

const sq = (x) => (x - 20) * (x - 20);

// ---------- Front / Back ----------
const Mouth = ({ id, upper, lower, upperGum, lowerGum, upperTip, lowerTip }) => {
  const tooth = { fill: `url(#${id}-tooth)`, stroke: SEAM, strokeWidth: 0.35, strokeLinejoin: "round" };
  const uTop = (t) => upperGum(t.cx) + (t.gum || 0);
  const lTop = (t) => lowerGum(t.cx) - (t.gum || 0);
  return (
    <svg {...jawProps}>
      <Defs id={id} />
      <path
        d="M3.4 8 Q3.2 4.2 7 4.6 Q13.4 7.2 20 7.4 Q26.6 7.2 33 4.6 Q36.8 4.2 36.6 8 V20.4 Q36.6 31.6 20 31.6 Q3.4 31.6 3.4 20.4 Z"
        fill={`url(#${id}-gum)`}
      />
      {/* lower teeth sit behind the upper teeth */}
      <g transform={flipY}>
        {lower.map((t, i) => (
          <path key={i} d={frontTooth(t.type, t.cx, 34 - lTop(t), 34 - (lowerTip(t.cx) - (t.len || 0)), t.w)} {...tooth} />
        ))}
        <Papillae edges={lower.map((t) => [t.cx - t.w / 2, t.cx + t.w / 2])} line={(x) => 34 - lowerGum(x)} size={1.3} />
      </g>
      {upper.map((t, i) => (
        <path key={i} d={frontTooth(t.type, t.cx, uTop(t), upperTip(t.cx) + (t.len || 0), t.w)} {...tooth} />
      ))}
      <Papillae edges={upper.map((t) => [t.cx - t.w / 2, t.cx + t.w / 2])} line={upperGum} />
      <path d="M6.6 6.4 Q13.4 9 20 9.2 Q26.6 9 33.4 6.4" fill="none" stroke="#ffc6ca" strokeOpacity="0.8" strokeWidth="0.8" strokeLinecap="round" />
    </svg>
  );
};

// front: big flat front teeth, pointed canines, small premolars at the sides
const FRONT_UPPER = mirrorRow(
  [
    { type: "central", w: 5.0 },
    { type: "lateral", w: 3.9, len: -0.8, gum: 0.5 },
    { type: "canine", w: 3.8, len: 0.1, gum: -0.6 },
    { type: "premolar", w: 3.1, len: -0.6 },
  ],
  0.12,
  0.95
);
const FRONT_LOWER = mirrorRow(
  [
    { type: "central", w: 3.2 },
    { type: "lateral", w: 3.4 },
    { type: "canine", w: 3.9, len: 0.3, gum: -0.4 },
    { type: "premolar", w: 3.3, len: -0.3 },
  ],
  0.12,
  0.95
);
const FrontIcon = () => (
  <Mouth
    id="vf"
    upper={FRONT_UPPER}
    lower={FRONT_LOWER}
    upperGum={(x) => 10.6 - 0.006 * sq(x)}
    upperTip={(x) => 20.2 - 0.012 * sq(x)}
    lowerGum={(x) => 25.6 - 0.004 * sq(x)}
    lowerTip={(x) => 18.6 - 0.012 * sq(x)}
  />
);

// back: the molars are near (big) at the sides, the front teeth far away (small)
const BACK_ROW = mirrorRow(
  [
    { type: "lateral", w: 2.0, len: -0.3 },
    { type: "lateral", w: 2.0, len: -0.3 },
    { type: "canine", w: 2.4 },
    { type: "premolar", w: 2.9 },
    { type: "premolar", w: 3.2 },
    { type: "molar", w: 4.9 },
  ],
  0.12,
  0.84
);
const BackIcon = () => (
  <Mouth
    id="vb"
    upper={BACK_ROW}
    lower={BACK_ROW}
    upperGum={(x) => 13.6 - 0.013 * sq(x)}
    upperTip={() => 17.6}
    lowerGum={(x) => 21.6 + 0.011 * sq(x)}
    lowerTip={() => 16.6}
  />
);

// ---------- Left / Right: the bite from the side, front of the mouth on the right ----------
const sideTooth = (type, x, w, top, tip) => {
  const h = tip - top;
  const L = x, R = x + w, c = x + w / 2;
  const nk = w * 0.14; // narrower at the neck
  const start = `M${f(L + nk)} ${f(top)} H${f(R - nk)} C${f(R - nk * 0.4)} ${f(top + h * 0.25)} ${f(R)} ${f(top + h * 0.4)} ${f(R)} ${f(top + h * 0.62)} `;
  const back = `C${f(L)} ${f(top + h * 0.4)} ${f(L + nk * 0.4)} ${f(top + h * 0.25)} ${f(L + nk)} ${f(top)} Z`;
  let edge;
  if (type === "molar") {
    // two round cusps
    edge =
      `C${f(R)} ${f(tip + h * 0.02)} ${f(c + w * 0.08)} ${f(tip + h * 0.04)} ${f(c)} ${f(tip - h * 0.2)} ` +
      `C${f(c - w * 0.08)} ${f(tip + h * 0.04)} ${f(L)} ${f(tip + h * 0.02)} ${f(L)} ${f(top + h * 0.62)} `;
  } else if (type === "premolar" || type === "canine") {
    const k = type === "canine" ? 0.18 : 0.26;
    edge =
      `C${f(R)} ${f(tip - h * 0.18)} ${f(c + w * k)} ${f(tip - h * 0.03)} ${f(c)} ${f(tip)} ` +
      `C${f(c - w * k)} ${f(tip - h * 0.03)} ${f(L)} ${f(tip - h * 0.18)} ${f(L)} ${f(top + h * 0.62)} `;
  } else {
    // incisor seen from the side: thin chisel, edge towards the front
    edge =
      `C${f(R)} ${f(tip - h * 0.12)} ${f(R - w * 0.15)} ${f(tip)} ${f(R - w * 0.35)} ${f(tip)} ` +
      `C${f(L + w * 0.2)} ${f(tip - h * 0.1)} ${f(L)} ${f(tip - h * 0.3)} ${f(L)} ${f(top + h * 0.62)} `;
  }
  return start + edge + back;
};

const SIDE_TEETH = [
  { type: "molar", w: 6.2, len: -0.6 },
  { type: "molar", w: 6.2, len: -0.4 },
  { type: "premolar", w: 4.0 },
  { type: "premolar", w: 4.0 },
  { type: "canine", w: 4.2, len: 0.8 },
  { type: "lateral", w: 3.3 },
  { type: "central", w: 3.7, len: 0.3 },
];
const placeSide = (x0, gap, scale) => {
  let x = x0;
  return SIDE_TEETH.map((t) => {
    const it = { ...t, w: t.w * scale, x };
    x += t.w * scale + gap;
    return it;
  });
};
const SIDE_UPPER = placeSide(4.6, 0.12, 0.98);
const SIDE_LOWER = placeSide(3.0, 0.12, 0.98); // lower teeth sit half a tooth further back

const SideIcon = ({ id, flip }) => {
  const tooth = { fill: `url(#${id}-tooth)`, stroke: SEAM, strokeWidth: 0.35, strokeLinejoin: "round" };
  const gumLine = (x) => 11.2 - (x - 4) * 0.07; // teeth get taller towards the front
  return (
    <svg {...jawProps}>
      <Defs id={id} />
      <g transform={flip ? flipX : undefined}>
        <path
          d="M4.4 8.6 L35.6 4.4 Q37.6 4.2 37.6 6.4 V27.6 Q37.6 29.8 35.6 29.6 L4.4 25.4 Q2.4 25.2 2.4 23.2 V10.8 Q2.4 8.8 4.4 8.6 Z"
          fill={`url(#${id}-gum)`}
        />
        <g transform={flipY}>
          {SIDE_LOWER.map((t, i) => {
            const cx = t.x + t.w / 2;
            return <path key={i} d={sideTooth(t.type, t.x, t.w, gumLine(cx) + 0.6, 16.4 + (t.len || 0))} {...tooth} />;
          })}
          <Papillae edges={SIDE_LOWER.map((t) => [t.x, t.x + t.w])} line={(x) => gumLine(x) + 0.6} size={1.4} />
        </g>
        {SIDE_UPPER.map((t, i) => {
          const cx = t.x + t.w / 2;
          return <path key={i} d={sideTooth(t.type, t.x, t.w, gumLine(cx), 18.4 + (t.len || 0))} {...tooth} />;
        })}
        <Papillae edges={SIDE_UPPER.map((t) => [t.x, t.x + t.w])} line={gumLine} />
        <path d="M5 9.8 L35 5.8" stroke="#ffc6ca" strokeOpacity="0.75" strokeWidth="0.8" strokeLinecap="round" />
      </g>
    </svg>
  );
};

// ---------- Top / Bottom: the arch from above, front teeth at the bottom ----------
// biting surface of each tooth type, drawn around (0, 0); w along the arch, d across it
const occlusal = (type, w, d) => {
  const a = w / 2, b = d / 2;
  if (type === "incisor") {
    // thin, slightly curved edge
    return `M${-a} ${-b * 0.6} Q0 ${-b * 1.3} ${a} ${-b * 0.6} Q${a * 1.05} ${b} 0 ${b} Q${-a * 1.05} ${b} ${-a} ${-b * 0.6} Z`;
  }
  if (type === "canine") {
    // round with a point towards the outside
    return `M0 ${-b * 1.1} C${a * 0.9} ${-b * 0.8} ${a} ${b * 0.2} ${a * 0.7} ${b * 0.7} Q0 ${b * 1.2} ${-a * 0.7} ${b * 0.7} C${-a} ${b * 0.2} ${-a * 0.9} ${-b * 0.8} 0 ${-b * 1.1} Z`;
  }
  if (type === "premolar") {
    // oval with two cusps (outer and inner)
    return `M${-a} 0 C${-a} ${-b * 1.1} ${a} ${-b * 1.1} ${a} 0 C${a} ${b * 1.1} ${-a} ${b * 1.1} ${-a} 0 Z`;
  }
  // molar: rounded square with four bumps
  const bump = 0.18;
  return (
    `M${-a} ${-b * 0.2} Q${-a} ${-b} ${-a * 0.2} ${-b} Q0 ${-b * (1 - bump)} ${a * 0.2} ${-b} Q${a} ${-b} ${a} ${-b * 0.2} ` +
    `Q${a * (1 - bump)} 0 ${a} ${b * 0.2} Q${a} ${b} ${a * 0.2} ${b} Q0 ${b * (1 - bump)} ${-a * 0.2} ${b} Q${-a} ${b} ${-a} ${b * 0.2} ` +
    `Q${-a * (1 - bump)} 0 ${-a} ${-b * 0.2} Z`
  );
};
const grooves = (type, w, d) => {
  if (type === "premolar") return `M${-w * 0.28} 0 H${w * 0.28}`;
  if (type === "molar") return `M${-w * 0.3} 0 H${w * 0.3} M0 ${-d * 0.3} V${d * 0.3}`;
  return null;
};

const ARCH_TEETH = (() => {
  const CX = 20, TOP = 4.4, RX = 12.4, RY = 22.6;
  const at = (a) => ({ x: CX + RX * Math.sin(a), y: TOP + RY * Math.cos(a) });
  const N = 300, pts = [];
  let len = 0;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * (Math.PI / 2), p = at(a);
    if (i) len += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    pts.push({ ...p, a, len });
  }
  const byLen = (s) => pts.find((p) => p.len >= s) || pts[N];
  const T = [
    ["incisor", 3.6, 3.6],
    ["incisor", 3.1, 3.6],
    ["canine", 3.3, 4.6],
    ["premolar", 3.4, 5.6],
    ["premolar", 3.4, 5.6],
    ["molar", 4.6, 6.4],
    ["molar", 4.4, 6.2],
  ];
  const out = [];
  let s = 0.25;
  for (const [type, w, d] of T) {
    const p = byLen(s + w / 2);
    const ang = (Math.atan2(-RY * Math.sin(p.a), RX * Math.cos(p.a)) * 180) / Math.PI;
    // turn the tooth so its width runs along the curve
    const t = ang + 90;
    out.push({ type, x: p.x, y: p.y, w, d, ang: t }, { type, x: 2 * CX - p.x, y: p.y, w, d, ang: -t });
    s += w + 0.3;
  }
  return out;
})();

const ArchIcon = ({ id, lower }) => (
  <svg {...jawProps}>
    <Defs id={id} />
    <g transform={lower ? flipY : undefined}>
      <path d="M7.6 4.4 A12.4 22.6 0 0 0 32.4 4.4" fill="none" stroke={GUM} strokeWidth="8.4" strokeLinecap="round" />
      {ARCH_TEETH.map((t, i) => (
        <g key={i} transform={`translate(${f(t.x)} ${f(t.y)}) rotate(${f(t.ang)})`}>
          <path d={occlusal(t.type, t.w, t.d)} fill={`url(#${id}-tooth)`} stroke={SEAM} strokeWidth="0.35" />
          {grooves(t.type, t.w, t.d) && (
            <path d={grooves(t.type, t.w, t.d)} stroke={GROOVE} strokeWidth="0.5" strokeLinecap="round" fill="none" />
          )}
        </g>
      ))}
    </g>
  </svg>
);

export const VIEW_ICONS = {
  "Front View": <FrontIcon />,
  "Back View": <BackIcon />,
  "Top View": <ArchIcon id="vt" />, // front teeth at the bottom
  "Bottom View": <ArchIcon id="vbo" lower />, // front teeth at the top
  "Left View": <SideIcon id="vl" flip />, // front of the mouth on the left
  "Right View": <SideIcon id="vr" />, // front of the mouth on the right
};
