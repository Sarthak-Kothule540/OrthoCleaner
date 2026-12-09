// Icons of the Clean Model buttons (chosen by you on 9 Dec)
//   Clean Mesh        : U-shaped jaw with a green tick
//   Generate Trimline : teeth on top, gum below, green trimline with purple points, cut gum below (dashed)
//   Trim Model        : the same without the purple points
// Same colours as the view icons in viewIcons.jsx.

const iconProps = { width: 38, height: 32, viewBox: "0 0 40 34" };

const GUM_LIGHT = "#ff9aa1";
const GUM = "#f2606d";
const GUM_DARK = "#d63f4e";
const SEAM = "#efb3b9";
const GREEN = "#22b14c";
const PURPLE = "#9b30d9";

const Defs = ({ id }) => (
  <defs>
    <linearGradient id={`${id}-gum`} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={GUM_LIGHT} />
      <stop offset="0.45" stopColor={GUM} />
      <stop offset="1" stopColor={GUM_DARK} />
    </linearGradient>
    <radialGradient id={`${id}-tooth`} cx="0.45" cy="0.38" r="0.72">
      <stop offset="0" stopColor="#ffffff" />
      <stop offset="0.55" stopColor="#f7f9fb" />
      <stop offset="1" stopColor="#d3dae3" />
    </radialGradient>
  </defs>
);

const f = (n) => +n.toFixed(2);

// ---------------- Clean Mesh: jaw from above, U shape, green tick ----------------

// points along an arch (opening at the bottom; the whole icon is flipped to a U below)
const archPoints = (n, rx, ry, a0) => {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (a0 + ((1 - 2 * a0) * i) / (n - 1));
    pts.push([20 - rx * Math.cos(a), 29 - ry * Math.sin(a)]);
  }
  return pts;
};
const toPath = (pts) => pts.map((p) => `${f(p[0])} ${f(p[1])}`).join(" L");

const ARCH_GUM = (() => {
  const outer = archPoints(30, 17.6, 25.5, 0.06);
  const inner = archPoints(30, 7, 13.5, 0.06).reverse();
  return `M${toPath(outer)} L${toPath(inner)} Z`;
})();
const ARCH_TEETH = archPoints(10, 12.3, 19.5, 0.12).map((p, i) => {
  const r = [3.0, 2.7, 2.2, 1.9, 1.7][Math.min(i, 9 - i)];
  return { x: f(p[0]), y: f(p[1]), r };
});

export const CleanMeshIcon = () => (
  <svg {...iconProps}>
    <Defs id="tool-clean" />
    <g transform="translate(0 34) scale(1 -1)">
      <path d={ARCH_GUM} fill="url(#tool-clean-gum)" stroke={GUM_DARK} strokeWidth="0.6" strokeLinejoin="round" />
      {ARCH_TEETH.map((t, i) => (
        <ellipse key={i} cx={t.x} cy={t.y} rx={t.r} ry={f(t.r * 0.9)} fill="url(#tool-clean-tooth)" stroke={SEAM} strokeWidth="0.45" />
      ))}
    </g>
    <circle cx="20" cy="9.5" r="5.6" fill={GREEN} stroke="#0e7a30" strokeWidth="0.7" />
    <path d="M17.3 9.7 L19.3 11.7 L22.9 7.6" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ---------------- Trim Model / Generate Trimline: front teeth, gum below ----------------

const TX = [11.75, 17.15, 22.85, 28.25]; // tooth centres
const PX = [14.45, 20, 25.55]; // between the teeth
const TW = [4.8, 5.4, 5.4, 4.8]; // tooth widths

// wavy edge: rises between the teeth, dips at each tooth
const wave = (y) =>
  `M4 ${f(y + 1.4)} Q${TX[0]} ${f(y + 3.4)} ${PX[0]} ${y} Q${TX[1]} ${f(y + 3.2)} ${PX[1]} ${y} ` +
  `Q${TX[2]} ${f(y + 3.2)} ${PX[2]} ${y} Q${TX[3]} ${f(y + 3.4)} 36 ${f(y + 1.4)}`;
const waveBack = (y) =>
  `L36 ${f(y + 1.4)} Q${TX[3]} ${f(y + 3.4)} ${PX[2]} ${y} Q${TX[2]} ${f(y + 3.2)} ${PX[1]} ${y} ` +
  `Q${TX[1]} ${f(y + 3.2)} ${PX[0]} ${y} Q${TX[0]} ${f(y + 3.4)} 4 ${f(y + 1.4)}`;

// one tooth pointing up: biting edge at t, neck at b
const toothUp = (x, w, t, b) => {
  const h = w / 2;
  return (
    `M${f(x - h * 0.7)} ${b} C${f(x - h)} ${b - 4} ${f(x - h)} ${f(t + 3)} ${f(x - h * 0.9)} ${f(t + 1.1)} ` +
    `Q${f(x - h * 0.8)} ${t} ${f(x - h * 0.4)} ${t} L${f(x + h * 0.4)} ${t} ` +
    `Q${f(x + h * 0.8)} ${t} ${f(x + h * 0.9)} ${f(t + 1.1)} C${f(x + h)} ${f(t + 3)} ${f(x + h)} ${b - 4} ${f(x + h * 0.7)} ${b} Z`
  );
};
const TEETH = TX.map((x, i) => toothUp(x, TW[i], i === 1 || i === 2 ? 9.6 : 10.4, 17));

const FrontJaw = ({ id, points }) => (
  <svg {...iconProps}>
    <Defs id={id} />
    {TEETH.map((d, i) => (
      <path key={i} d={d} fill={`url(#${id}-tooth)`} stroke="#a9b3bf" strokeWidth="0.5" />
    ))}
    {/* gum from the teeth down to the trimline */}
    <path d={`${wave(13.2)} ${waveBack(18.4)} Z`} fill={`url(#${id}-gum)`} stroke={GUM_DARK} strokeWidth="0.6" strokeLinejoin="round" />
    {/* green trimline */}
    <path d={wave(18.4)} fill="none" stroke={GREEN} strokeWidth="1.6" strokeLinecap="round" />
    {/* cut-away gum below the line (dashed) and a small arrow */}
    <path
      d={`${wave(23.4)} L36 29.6 Q20 32 4 29.6 Z`}
      fill={GUM_LIGHT}
      opacity="0.45"
      stroke={GUM_DARK}
      strokeWidth="0.55"
      strokeDasharray="1.3 1"
    />
    <path d="M20 25.2 L20 28.8 M18.6 27.4 L20 29 L21.4 27.4" stroke="#e8e8e8" strokeWidth="0.8" fill="none" strokeLinecap="round" />
    {/* purple trimline points (Generate Trimline only) */}
    {points &&
      PX.map((x) => <circle key={x} cx={x} cy="18.4" r="1.4" fill={PURPLE} stroke="#fff" strokeWidth="0.45" />)}
  </svg>
);

// the purple points: on every dip and every rise of the trimline (7 points)
const TRIMLINE_POINTS = [
  [10.5, 21.65],
  [PX[0], 19.6],
  [TX[1] + 0.3, 21.2],
  [PX[1], 19.6],
  [TX[2] - 0.3, 21.2],
  [PX[2], 19.6],
  [29.5, 21.65],
];

// Generate Trimline: nothing is cut yet, so the gum is one piece; the trimline and its
// purple points sit where the cut will be (where the two gum parts of Trim Model join)
export const GenerateTrimlineIcon = () => (
  <svg {...iconProps}>
    <Defs id="tool-trimline" />
    {TEETH.map((d, i) => (
      <path key={i} d={d} fill="url(#tool-trimline-tooth)" stroke="#a9b3bf" strokeWidth="0.5" />
    ))}
    <path d={`${wave(13.2)} L36 27.6 Q20 30.4 4 27.6 Z`} fill="url(#tool-trimline-gum)" stroke={GUM_DARK} strokeWidth="0.6" strokeLinejoin="round" />
    <path d={wave(19.6)} fill="none" stroke={GREEN} strokeWidth="1.6" strokeLinecap="round" />
    {TRIMLINE_POINTS.map(([x, y]) => (
      <circle key={x} cx={x} cy={y} r="1.25" fill={PURPLE} stroke="#fff" strokeWidth="0.4" />
    ))}
  </svg>
);
export const TrimModelIcon = () => <FrontJaw id="tool-trim" />;
