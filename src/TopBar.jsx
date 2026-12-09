import { useRef, useState } from "react";
import ProgressBar from "./ProgressBar.jsx";
import { VIEW_ICONS } from "./viewIcons.jsx";
import { CleanMeshIcon, GenerateTrimlineIcon, TrimModelIcon } from "./toolIcons.jsx";

// first bar: File opens the upload window, Clean Model shows its tool, Export Output downloads
const TABS = ["File", "Clean Model", "Export"];
const TRIM_OFFSETS = [1, 2, 3, 4, 5]; // the choices of the mm box next to Generate Trimline (mm onto the gum)
const VIEWS = ["Front View", "Back View", "Top View", "Bottom View", "Left View", "Right View"];

const ACTIVE_COLOR = "#4f8cff";
const VIEW_ACTIVE_COLOR = "#6b6b6b";
const HOVER_COLOR = "#505050";
const DONE_COLOR = "#000000"; // second bar: the clicked button

// hover shows a grey box, but never replaces the blue of the active button
const hoverOn = (e) => {
  if (e.currentTarget.dataset.active !== "true") e.currentTarget.style.background = HOVER_COLOR;
};
const hoverOff = (e) => {
  e.currentTarget.style.background =
    e.currentTarget.dataset.active === "true" ? ACTIVE_COLOR : "transparent";
};

// hover for the second bar buttons: grey only when the button has no color of its own
const toolHoverOn = (e) => {
  if (e.currentTarget.dataset.bg === "transparent") e.currentTarget.style.background = HOVER_COLOR;
};
const toolHoverOff = (e) => {
  e.currentTarget.style.background = e.currentTarget.dataset.bg;
};

export default function TopBar({
  upperName,
  lowerName,
  onUpperSelected,
  onLowerSelected,
  onCleanMesh,
  onGenerateTrimline,
  trimOffset, // mm the trimline is moved onto the gum
  onTrimOffsetChange,
  onTrimModel,
  onExport,
  shownStep, // the step whose result is shown: "clean", "trimline", "trimModel" or null
  busy, // the step that is running now (same names), or null
  progress,
  message,
  onViewChange,
}) {
  const [activeTab, setActiveTab] = useState("Clean Model"); // its tool shows from the start
  const [clickedTab, setClickedTab] = useState(null); // the top tab shown in blue: none until one is clicked
  const [showFileDialog, setShowFileDialog] = useState(false);
  const [pendingUpper, setPendingUpper] = useState(null); // picked in the window, not loaded yet
  const [pendingLower, setPendingLower] = useState(null);
  const [activeView, setActiveView] = useState(null);
  const upperInputRef = useRef(null);
  const lowerInputRef = useRef(null);

  // the picked file is only kept in the window until OK is clicked
  const handlePick = (e, setPending) => {
    const file = e.target.files[0];
    if (file) setPending(file);
    e.target.value = "";
  };

  const openFileDialog = () => {
    setPendingUpper(null);
    setPendingLower(null);
    setShowFileDialog(true);
  };

  const cancelFileDialog = () => {
    setPendingUpper(null);
    setPendingLower(null);
    setShowFileDialog(false);
  };

  const confirmFileDialog = () => {
    if (pendingUpper) onUpperSelected(pendingUpper);
    if (pendingLower) onLowerSelected(pendingLower);
    setPendingUpper(null);
    setPendingLower(null);
    setShowFileDialog(false);
  };

  // the buttons of the Clean Model tab, in order
  const tools = [
    { key: "clean", label: "Clean Mesh", icon: <CleanMeshIcon />, onClick: onCleanMesh },
    { key: "trimline", label: "Generate Trimline", icon: <GenerateTrimlineIcon />, onClick: onGenerateTrimline },
    { key: "trimModel", label: "Trim Model", icon: <TrimModelIcon />, onClick: onTrimModel },
  ];
  // black for the running step, or (when nothing runs) the step whose result is shown
  const toolBg = (key) => ((busy ? busy === key : shownStep === key) ? DONE_COLOR : "transparent");
  // the other buttons look disabled while an exe runs
  const toolOpacity = (key) => (busy && busy !== key ? 0.5 : 1);

  return (
    <div>
      {/* ---------- First top bar (dark black) ---------- */}
      <div style={styles.firstBar}>
        {TABS.map((tab) => {
          const isActive = tab === "File" ? showFileDialog : clickedTab === tab;
          return (
            <button
              key={tab}
              disabled={!!busy && tab !== "Clean Model"}
              onClick={() => {
                if (tab === "File") {
                  openFileDialog(); // File only opens the upload window
                  return;
                }
                setClickedTab(tab);
                if (tab === "Export") {
                  onExport(); // downloads the cleaned scans of both jaws
                  return;
                }
                setActiveTab(tab);
              }}
              style={{
                ...styles.tabButton,
                background: isActive ? ACTIVE_COLOR : "#3a3a3a",
                opacity: !!busy && tab !== "Clean Model" ? 0.5 : 1,
              }}
            >
              {tab}
            </button>
          );
        })}

        {/* normal messages (errors etc.) */}
        {message && <span style={styles.message}>{message}</span>}
      </div>

      {/* ---------- Second top bar (dark grey) ---------- */}
      <div style={styles.secondBar}>
        {activeTab === "Clean Model" && (
          <div style={styles.toolRow}>
            {tools.map((t) => {
              const bg = toolBg(t.key);
              return (
                <button
                  key={t.key}
                  data-bg={bg}
                  style={{ ...styles.toolButton, background: bg, opacity: toolOpacity(t.key) }}
                  disabled={!!busy}
                  onClick={t.onClick}
                  onMouseEnter={toolHoverOn}
                  onMouseLeave={toolHoverOff}
                >
                  {t.icon}
                  <span style={styles.toolLabel}>{t.label}</span>
                </button>
              );
            }).flatMap((button, i) =>
              // the mm box sits right after Generate Trimline
              tools[i].key !== "trimline"
                ? [button]
                : [
                    button,
                    <select
                      key="trimOffset"
                      title="Move the trimline this far onto the gum"
                      value={trimOffset}
                      disabled={!!busy}
                      onChange={(e) => onTrimOffsetChange(Number(e.target.value))}
                      style={{ ...styles.offsetBox, opacity: busy ? 0.5 : 1 }}
                    >
                      {TRIM_OFFSETS.map((mm) => (
                        <option key={mm} value={mm}>
                          {mm}mm
                        </option>
                      ))}
                    </select>,
                  ]
            )}
          </div>
        )}

        {/* progress bar: centered inside the second bar */}
        {progress && (
          <div style={styles.progressWrapper}>
            <ProgressBar percent={progress.percent} label={progress.label} />
          </div>
        )}
      </div>

      {/* ---------- Third bar (the six views) ---------- */}
      <div style={styles.thirdBar}>
        {VIEWS.map((v) => {
          const bg = activeView === v ? VIEW_ACTIVE_COLOR : "transparent";
          return (
            <button
              key={v}
              data-bg={bg}
              style={{ ...styles.viewButton, background: bg, color: "#ffffff" }}
              onClick={() => {
                setActiveView(v);
                onViewChange && onViewChange(v);
              }}
              onMouseEnter={toolHoverOn}
              onMouseLeave={toolHoverOff}
            >
              {VIEW_ICONS[v]}
              <span style={styles.viewLabel}>{v}</span>
            </button>
          );
        })}
      </div>

      {/* ---------- Upload window (opened by the File button) ---------- */}
      {showFileDialog && (
        <div style={styles.overlay} onClick={cancelFileDialog}>
          <div style={styles.dialog} onClick={(e) => e.stopPropagation()}>
            <div style={styles.dialogTitle}>Upload Scan Files</div>

            <div style={styles.row}>
              <button
                data-active={!!(pendingUpper || upperName)}
                style={{
                  ...styles.browseButton,
                  background: pendingUpper || upperName ? ACTIVE_COLOR : "transparent",
                }}
                onClick={() => upperInputRef.current.click()}
                onMouseEnter={hoverOn}
                onMouseLeave={hoverOff}
              >
                Browse
              </button>
              <span style={styles.label}>
                Upload Upper Scan <span style={styles.required}>*</span>
              </span>
              <span style={styles.fileName}>{pendingUpper ? pendingUpper.name : upperName}</span>
              <input
                type="file"
                accept=".stl"
                ref={upperInputRef}
                onChange={(e) => handlePick(e, setPendingUpper)}
                style={{ display: "none" }}
              />
            </div>

            <div style={styles.row}>
              <button
                data-active={!!(pendingLower || lowerName)}
                style={{
                  ...styles.browseButton,
                  background: pendingLower || lowerName ? ACTIVE_COLOR : "transparent",
                }}
                onClick={() => lowerInputRef.current.click()}
                onMouseEnter={hoverOn}
                onMouseLeave={hoverOff}
              >
                Browse
              </button>
              <span style={styles.label}>
                Upload Lower Scan <span style={styles.required}>*</span>
              </span>
              <span style={styles.fileName}>{pendingLower ? pendingLower.name : lowerName}</span>
              <input
                type="file"
                accept=".stl"
                ref={lowerInputRef}
                onChange={(e) => handlePick(e, setPendingLower)}
                style={{ display: "none" }}
              />
            </div>

            <div style={styles.dialogButtons}>
              <button style={styles.okButton} onClick={confirmFileDialog}>
                OK
              </button>
              <button style={styles.cancelButton} onClick={cancelFileDialog}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  firstBar: {
    height: 44,
    background: "#0b0b0b",
    display: "flex",
    alignItems: "center",
    padding: "0 12px",
    gap: 16,
  },
  tabButton: {
    padding: "8px 18px",
    color: "white",
    border: "none",
    borderRadius: 4,
    cursor: "pointer",
    fontSize: 15,
  },
  message: {
    marginLeft: 20,
    color: "#ffffff",
    fontSize: 14,
  },
  secondBar: {
    position: "relative", // needed to center the progress bar inside this bar
    height: 66, // room for the icon above each button name
    background: "#3b3b3b",
    padding: "0 16px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: 8,
    boxSizing: "border-box",
  },
  progressWrapper: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "none", // clicks go through to the buttons below
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: 14,
  },
  browseButton: {
    padding: "6px 16px",
    background: "transparent",
    color: "white",
    border: "none",
    borderRadius: 4,
    cursor: "pointer",
    fontSize: 14,
  },
  label: {
    color: "#e0e0e0",
    fontSize: 14,
    minWidth: 150,
  },
  required: {
    color: "#ff4d4d",
    fontWeight: "bold",
  },
  fileName: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "bold",
  },
  toolRow: {
    display: "flex",
    alignItems: "center",
    gap: 1,
  },
    offsetBox: {
    height: 24,
    alignSelf: "flex-end", // sits at the bottom of the bar, level with the button names
    margin: "0 8px 4px 2px",
    padding: "0 4px",
    background: "#3a3a3a",
    color: "white",
    border: "1px solid #666",
    borderRadius: 6,
    fontSize: 14,
    cursor: "pointer",
  },
  toolButton: {
    height: 58, // must be lower than the height of secondBar
    minWidth: 64,
    padding: "2px 10px",
    background: "transparent",
    color: "white",
    border: "none",
    borderRadius: 8,
    cursor: "pointer",
    fontSize: 14,
    display: "flex",
    flexDirection: "column", // icon above the name
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  toolLabel: {
    fontSize: 13,
  },
  thirdBar: {
    minHeight: 56,
    background: "#0b0b0b",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "6px 16px",
    gap: 6,
    boxSizing: "border-box",
  },
  viewButton: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 4,
    padding: "3px 8px",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
    minWidth: 60,
  },
  viewLabel: {
    fontSize: 12,
  },

  // ----- upload window -----
  overlay: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: "rgba(0, 0, 0, 0.5)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
  },
  dialog: {
    background: "#3b3b3b",
    padding: "20px 28px",
    borderRadius: 8,
    display: "flex",
    flexDirection: "column",
    gap: 16,
    minWidth: 300,
  },
  dialogTitle: {
    color: "white",
    fontSize: 16,
    fontWeight: "bold",
  },
  dialogButtons: {
    display: "flex",
    justifyContent: "flex-end",
    gap: 10,
     marginRight: 55, // bigger number = further left
  },
  cancelButton: {
    padding: "6px 18px",
    background: "#5a5a5a",
    color: "white",
    border: "none",
    borderRadius: 4,
    cursor: "pointer",
    fontSize: 14,
  },
  okButton: {
    padding: "6px 24px",
    background: ACTIVE_COLOR,
    color: "white",
    border: "none",
    borderRadius: 4,
    cursor: "pointer",
    fontSize: 14,
  },
};
