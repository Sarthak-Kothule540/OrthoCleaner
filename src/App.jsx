import { useCallback, useRef, useState } from "react";
import TopBar from "./TopBar.jsx";
import Viewer from "./Viewer.jsx";
import VisibilityButtons from "./VisibilityButtons.jsx";
import { parseStl } from "./stlUtils.js";
import { loadTrimline, saveTrimline } from "./trimline.js";

// the OrthoCleaner backend (server/server.js)
const BACKEND_URL = "http://localhost:5175";
const JAWS = ["upper", "lower"];
const NO_RESULTS = { clean: null, trimline: null, trimModel: null };
const NO_JAWS = { upper: null, lower: null };

export default function App() {
  const [upper, setUpper] = useState({ name: "", geo: null });
  const [lower, setLower] = useState({ name: "", geo: null });
  const [showUpper, setShowUpper] = useState(true);
  const [showLower, setShowLower] = useState(true);
  // results of the three steps, each { upper, lower } or null:
  // clean = cleaned scan geometry, trimline = editable trimline, trimModel = trimmed model geometry
  const [results, setResults] = useState(NO_RESULTS);
  const [shownStep, setShownStep] = useState(null); // whose result is shown: "clean", "trimline", "trimModel" or null
  const [busy, setBusy] = useState(null); // the step that is running, or null
  const [trimOffset, setTrimOffset] = useState(1); // mm the trimline is moved onto the gum (box next to Generate Trimline)
  const [progress, setProgress] = useState(null); // { percent, label } or null
  const [message, setMessage] = useState("");
  const [viewRequest, setViewRequest] = useState(null);

  // ---------------- File: show the scan and send it to the backend ----------------
  const handleFile = async (type, file) => {
    const geo = parseStl(await file.arrayBuffer());
    if (type === "upper") {
      setUpper({ name: file.name, geo });
      setShowUpper(true);
    } else {
      setLower({ name: file.name, geo });
      setShowLower(true);
    }
    // a new scan: the old results no longer match it
    setResults(NO_RESULTS);
    trimlinesRef.current = NO_JAWS;
    setShownStep(null);
    setMessage("");
    setProgress(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("type", type);
      const res = await fetch(`${BACKEND_URL}/api/upload`, { method: "POST", body: formData });
      const result = await res.json();
      if (!res.ok) setMessage(result.message);
    } catch (err) {
      setMessage("File loaded in viewer, but backend upload failed. Is the OrthoCleaner server running?");
    }
  };

  // asks the backend for the progress 4 times a second until the job is done.
  // The exe gives no progress of its own, so the bar climbs 1% at a time by itself
  // (never past 99) and only reaches 100% when the job is really done.
  const waitForJob = (statusUrl) =>
    new Promise((resolve, reject) => {
      let shown = 0;
      let target = 0;
      let label = "Starting...";
      let stopped = false;
      let lastStep = Date.now();

      const timer = setInterval(() => {
        if (stopped) return;
        const now = Date.now();
        const waitMs = 500 + shown * 40; // slower near the end
        if (shown < target) {
          shown++;
          lastStep = now;
        } else if (shown < 99 && now - lastStep >= waitMs) {
          shown++;
          lastStep = now;
        } else {
          return;
        }
        setProgress({ percent: shown, label });
      }, 25);

      (async () => {
        while (!stopped) {
          await new Promise((r) => setTimeout(r, 250));
          try {
            const res = await fetch(statusUrl);
            const job = await res.json();
            if (job.error) throw new Error(job.error);
            target = Math.max(target, job.percent || 0);
            if (job.label) label = job.label;
            if (job.done) {
              stopped = true;
              clearInterval(timer);
              setProgress({ percent: 100, label });
              resolve(job);
              return;
            }
          } catch (err) {
            stopped = true;
            clearInterval(timer);
            reject(err);
            return;
          }
        }
      })();
    });

  // runs one step on the backend with the progress bar; returns the job (with job.files) or null
  const runStep = async (step, url, body) => {
    setBusy(step);
    setMessage("");
    setProgress({ percent: 0, label: "Starting..." });
    try {
      const res = await fetch(`${BACKEND_URL}${url}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
      });
      const started = await res.json();
      if (!res.ok) throw new Error(started.message);
      return await waitForJob(`${BACKEND_URL}/api/job/status`);
    } catch (err) {
      setProgress(null);
      setMessage(err.message);
      return null;
    }
  };

  // loads one result file of each jaw (both at the same time)
  const loadBoth = (job, load) => {
    const stamp = Date.now();
    return Promise.all(JAWS.map((jaw) => load(`${BACKEND_URL}${job.files[jaw]}?t=${stamp}`, jaw)));
  };

  const loadStl = async (url, jaw) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Could not load the ${jaw} result (status ${r.status})`);
    return parseStl(await r.arrayBuffer());
  };

  // when a step was already done, its button only shows its result again
  const showIfDone = (step) => {
    if (!results[step]) return false;
    setMessage("");
    setShownStep(step);
    return true;
  };

  // ---------------- Clean Mesh button ----------------
  const handleCleanMesh = async () => {
    if (busy || showIfDone("clean")) return;
    if (!upper.geo || !lower.geo) {
      setProgress(null);
      setMessage("Please upload both Upper and Lower scan models first");
      return;
    }

    const job = await runStep("clean", "/api/clean-model");
    try {
      if (!job) return;
      // show the cleaned scans of both jaws
      const [u, l] = await loadBoth(job, loadStl);
      setResults({ clean: { upper: u, lower: l }, trimline: null, trimModel: null });
      trimlinesRef.current = NO_JAWS;
      setShownStep("clean");
      setShowUpper(true);
      setShowLower(true);
      setTimeout(() => setProgress(null), 2000);
    } catch (err) {
      setProgress(null);
      setMessage(err.message);
    } finally {
      setBusy(null);
    }
  };

  // ---------------- Generate Trimline button (segmenter, then trimline exe) ----------------
  const handleGenerateTrimline = async () => {
    if (busy || showIfDone("trimline")) return;
    if(!upper.geo || !lower.geo){
      setMessage("Please upload both Upper and Lower scan models first");
      return;
    }

    const job = await runStep("trimline", "/api/generate-trimline", { offsetMm: trimOffset });
    await showNewTrimline(job);
  };

  // loads the trimlines a job made and shows them
  const showNewTrimline = async (job) => {
    try {
      if (!job) return;
      const [u, l] = await loadBoth(job, loadTrimline);
      if (!u || !l) throw new Error("The trimline file has too few points");
      trimlinesRef.current = { upper: u, lower: l };
      setResults((prev) => ({ ...prev, trimline: trimlinesRef.current, trimModel: null }));
      setShownStep("trimline");
      setTimeout(() => setProgress(null), 2000);
    } catch (err) {
      setProgress(null);
      setMessage(err.message);
    } finally {
      setBusy(null);
    }
  };

  // ---------------- the mm box next to Generate Trimline ----------------
  // before the trimline exists it is only remembered; after, the line is moved again at once
  const handleTrimOffsetChange = async (mm) => {
    if (busy) return;
    setTrimOffset(mm);
    if (!results.trimline) return;
    const job = await runStep("trimline", "/api/trimline-offset", { offsetMm: mm });
    await showNewTrimline(job);
  };

  // ---------------- Trim Model button ----------------
  const handleTrimModel = async () => {
    if (busy || showIfDone("trimModel")) return;
    if (!results.trimline) {
      setMessage("Please run Generate Trimline first");
      return;
    }

    const job = await runStep("trimModel", "/api/trim-model");
    try {
      if (!job) return;
      const [u, l] = await loadBoth(job, loadStl);
      setResults((prev) => ({ ...prev, trimModel: { upper: u, lower: l } }));
      setShownStep("trimModel");
      setTimeout(() => setProgress(null), 2000);
    } catch (err) {
      setProgress(null);
      setMessage(err.message);
    } finally {
      setBusy(null);
    }
  };

  // ---------------- Editing the trimline: drag a purple point over the model ----------------
  const trimlinesRef = useRef(NO_JAWS); // the newest points, also between two screen updates
  const dragRef = useRef(null); // { jaw, index, moved }
  const [dragging, setDragging] = useState(false);

  const startTrimDrag = (jaw, index) => {
    dragRef.current = { jaw, index, moved: false };
    setDragging(true);
  };

  // moves the dragged point to the surface point under the mouse
  const moveDrag = (point) => {
    const d = dragRef.current;
    const trimline = d && trimlinesRef.current[d.jaw];
    if (!trimline) return;
    d.moved = true;
    const points = trimline.points.map((p, i) => (i === d.index ? point.clone() : p));
    trimlinesRef.current = { ...trimlinesRef.current, [d.jaw]: { ...trimline, points } };
    setResults((prev) => ({ ...prev, trimline: trimlinesRef.current }));
  };

  // when the mouse button is released: save the edited trimline (Trimline.csv)
  const endDrag = useCallback(async () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!d || !d.moved) return; // nothing was changed

    // the old trimmed model was made from the old line
    setResults((prev) => ({ ...prev, trimModel: null }));
    try {
      await saveTrimline(BACKEND_URL, d.jaw, trimlinesRef.current[d.jaw]);
    } catch (err) {
      setMessage(`Could not save the trimline: ${err.message}`);
    }
  }, []);

  // ---------------- Export Output: save Upperclean.stl and Lowerclean.stl ----------------
  // Chrome / Edge open a "choose folder" window, and both files are saved into the folder you pick.
  // Other browsers (no folder window) download the files to the Downloads folder instead.
  const EXPORT_NAMES = { upper: "Upperclean.stl", lower: "Lowerclean.stl" };

  const handleExport = async () => {
    setMessage("");
    try {
      const res = await fetch(`${BACKEND_URL}/api/cleaned`);
      const files = await res.json();
      const ready = JAWS.filter((jaw) => files[jaw]);
      if (ready.length === 0) {
        setMessage("No cleaned files yet. Please run Clean Mesh first.");
        return;
      }

      // 1. ask where to save (before downloading, so the window opens at once)
      let folder = null;
      if (window.showDirectoryPicker) {
        try {
          folder = await window.showDirectoryPicker({ id: "orthocleaner-export", mode: "readwrite" });
        } catch (err) {
          if (err.name === "AbortError") return; // the window was closed: nothing is saved
          throw err;
        }
      }

      // 2. get each cleaned file from the backend and save it
      for (const jaw of ready) {
        const r = await fetch(`${BACKEND_URL}/api/export/${jaw}`);
        if (!r.ok) throw new Error((await r.json()).message);
        const blob = await r.blob();

        if (folder) {
          // write into the chosen folder (a file with the same name is replaced)
          const handle = await folder.getFileHandle(EXPORT_NAMES[jaw], { create: true });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
        } else {
          // no folder window in this browser: normal download
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = EXPORT_NAMES[jaw];
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        }
      }

      // no "saved" text in the top bar; only a missing jaw is reported
      const missing = JAWS.filter((jaw) => !files[jaw]);
      if (missing.length) setMessage(`No cleaned file for the ${missing.join(" ")} jaw.`);
    } catch (err) {
      setMessage(err.message || "Export failed. Is the OrthoCleaner server running?");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <TopBar
        upperName={upper.name}
        lowerName={lower.name}
        onUpperSelected={(file) => handleFile("upper", file)}
        onLowerSelected={(file) => handleFile("lower", file)}
        onCleanMesh={handleCleanMesh}
        onGenerateTrimline={handleGenerateTrimline}
        trimOffset={trimOffset}
        onTrimOffsetChange={handleTrimOffsetChange}
        onTrimModel={handleTrimModel}
        onExport={handleExport}
        shownStep={shownStep}
        busy={busy}
        progress={progress}
        message={message}
        onViewChange={(name) => setViewRequest({ name, id: Date.now() })}
      />

      {/* position: relative lets the buttons float over the top-right of the 3D area */}
      <div style={{ flex: 1, position: "relative", minHeight: 0 }}>
        <Viewer
          upperGeo={shownStep && results.clean ? results.clean.upper : upper.geo}
          lowerGeo={shownStep && results.clean ? results.clean.lower : lower.geo}
          showUpper={showUpper}
          showLower={showLower}
          viewRequest={viewRequest}
          trimlines={shownStep === "trimline" && results.trimline ? results.trimline : NO_JAWS}
          trimModels={shownStep === "trimModel" && results.trimModel ? results.trimModel : NO_JAWS}
          dragging={dragging}
          onStartTrimDrag={startTrimDrag}
          onMoveDrag={moveDrag}
          onEndDrag={endDrag}
        />
        <VisibilityButtons
          showUpper={showUpper}
          showLower={showLower}
          hasUpper={!!upper.geo}
          hasLower={!!lower.geo}
          onToggleUpper={() => setShowUpper((v) => !v)}
          onToggleLower={() => setShowLower((v) => !v)}
        />
      </div>
    </div>
  );
}
