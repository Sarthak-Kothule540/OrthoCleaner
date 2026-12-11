// =====================================================================
// OrthoCleaner backend
//   File               upload the Upper / Lower scans
//   Clean Mesh         GeometryKernel.exe CleanModel
//   Generate Trimline  AutomaticTeethSegmenter.exe (each jaw), then GeometryKernel.exe GenerateTrimline
//   Trim Model         GeometryKernel.exe TrimModel
// Every result is also saved in D:\OrthoCleanerData\upper and D:\OrthoCleanerData\lower.
// Run it with:  npm run server   (from the OrthoCleaner folder)
// =====================================================================
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const { makeTrimmedModel } = require("./stlPieces");
const { offsetTrimline, pointsToCsv } = require("./trimlineOffset");

const app = express();

// =====================================================================
// CONFIG: all paths are here, in one place (the same exes as the Segmentation app)
// =====================================================================
// folder names of the jaws (inside D:\Temp\uploads\ and D:\OrthoCleanerData\)
const JAW_FOLDERS = {
  upper: "Upper",
  lower: "Lower",
};

// 5175, so it can run next to the Segmentation app backend (5174)
const PORT = Number(process.env.PORT) || 5175;

// GeometryKernel.exe: CleanModel, GenerateTrimline and TrimModel
const GEOMETRY_KERNEL_EXE = process.env.CLEAN_EXE || "C:/Release/GeometryKernel.exe";

// teeth segmenter (runs before Generate Trimline, once for each jaw)
const SEGMENTER_EXE = process.env.SEGMENTER_EXE || "C:/AutomaticTeethSegmenter/AutomaticTeethSegmenter.exe";

// third argument of GenerateTrimline: a string, the exe converts it to a double
const TRIMLINE_ARG = process.env.TRIMLINE_ARG || "4";

// first argument of GeometryKernel.exe: which job it should do
const COMMANDS = {
  clean: "CleanModel",
  trimline: "GenerateTrimline",
  trimModel: "TrimModel",
};

// working folder of the exes (the uploaded scans are saved here)
const UPLOAD_DIR = process.env.UPLOAD_DIR || "D:\\Temp\\uploads";

// second argument of GeometryKernel.exe: the common folder for both jaws
const EXE_WORK_DIR = process.env.EXE_WORK_DIR || "D:/Temp/uploads/";

// file names of the uploaded scans
const JAW_FILES = {
  upper: "Upper.stl",
  lower: "Lower.stl",
};

const JAWS = ["upper", "lower"];

// where every result is saved: D:\OrthoCleanerData\upper\... and D:\OrthoCleanerData\lower\...
const DATA_DIR = process.env.DATA_DIR || "D:\\OrthoCleanerData";

// file names inside D:\OrthoCleanerData\<jaw>\ (an older file with the same name is replaced)
const DATA_FILES = {
  upper: { scan: "Upper.stl", clean: "Upperclean.stl" },
  lower: { scan: "Lower.stl", clean: "Lowerclean.stl" },
};
const TRIMLINE_NAME = "Trimline.csv";
const TRIM_MODEL_NAME = "TrimModel.stl";
const SEGMENTATION_FOLDER = "Segmentation"; // OLD sub-folder of the segmenter files: removed when found

// the exes' result files
const TRIMLINE_FILE = /^trimline\.csv$/i;
const TRIM_MODEL_FILE = /^trimmodel\.stl$/i;

// when an edited trimline is saved, the exe's original Trimline.csv is copied once into this sub-folder
const BACKUP_DIR_NAME = "Original";

// the distances (mm) the trimline can be moved onto the gum (the box next to Generate Trimline)
const TRIM_OFFSETS = [1, 2, 3, 4, 5];
// false = the box is shown, but the exe's own trimline is used unchanged (until the new exe comes).
// Set to true to move the line onto the gum again.
const APPLY_TRIM_OFFSET = true;

// =====================================================================

app.use(cors());
app.use(express.json({ limit: "20mb" })); // needed to receive the edited trimline

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
// for (const jaw of JAWS) fs.mkdirSync(path.join(DATA_DIR, jaw), { recursive: true });
for (const jaw of JAWS) fs.mkdirSync(path.join(DATA_DIR, JAW_FOLDERS[jaw]), { recursive: true });

// lets the browser download files from the working folder and the data folder
app.use("/files", express.static(UPLOAD_DIR));
app.use("/data", express.static(DATA_DIR));

// The exe paths of one jaw.
// The jaw folder ENDS WITH A BACKSLASH (D:\Temp\uploads\upper\),
// because GeometryKernel.exe adds "Output\" to it without a separator.
function jawPaths(jaw) {
  // const jawDir = path.join(UPLOAD_DIR, jaw) + path.sep; // D:\Temp\uploads\upper\
  const jawDir = path.join(UPLOAD_DIR, JAW_FOLDERS[jaw]) + path.sep; // D:\Temp\uploads\Upper\
  const name = path.parse(JAW_FILES[jaw]).name; // Upper
  return {
    jawDir,
    inputFile: path.join(jawDir, JAW_FILES[jaw]), // D:\Temp\uploads\upper\Upper.stl
    originalFile: path.join(jawDir, `${name}_original.stl`), // the uploaded scan, before cleaning
    outputDir: path.join(jawDir, "Output"), // D:\Temp\uploads\upper\Output
    cleanName: `${name}_clean.stl`, // Upper_clean.stl (written by CleanModel)
  };
}

// The saved files of one jaw in D:\OrthoCleanerData\<jaw>\
function dataPaths(jaw) {
  // const dir = path.join(DATA_DIR, jaw);
  const dir = path.join(DATA_DIR, JAW_FOLDERS[jaw]); // D:\OrthoCleanerData\Upper
  return {
    dir,
    scan: path.join(dir, DATA_FILES[jaw].scan), // D:\OrthoCleanerData\upper\Upper.stl
    clean: path.join(dir, DATA_FILES[jaw].clean), // D:\OrthoCleanerData\upper\Upperclean.stl
    trimline: path.join(dir, TRIMLINE_NAME), // D:\OrthoCleanerData\upper\Trimline.csv
    trimModel: path.join(dir, TRIM_MODEL_NAME), // D:\OrthoCleanerData\upper\TrimModel.stl
    segDir: path.join(dir, SEGMENTATION_FOLDER), // D:\OrthoCleanerData\upper\Segmentation\
  };
}

// path of a file in the data folder as the browser asks for it: /data/upper/Upperclean.stl
function dataUrl(full) {
  return "/data/" + path.relative(DATA_DIR, full).split(path.sep).join("/");
}

// ---------------- Helpers: find files ----------------

// a file in a folder, whatever the upper/lower case of its name
function findFile(dir, fileName) {
  if (!fs.existsSync(dir)) return null;
  const hit = fs.readdirSync(dir).find((f) => f.toLowerCase() === fileName.toLowerCase());
  return hit ? path.join(dir, hit) : null;
}

// size and time of every file in a folder and its sub-folders (to see what an exe wrote)
function snapshotFiles(dir, result = {}) {
  if (!fs.existsSync(dir)) return result;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) snapshotFiles(full, result);
    else {
      const st = fs.statSync(full);
      result[full] = `${st.size}-${st.mtimeMs}`;
    }
  }
  return result;
}

// the newest file with this name in the folder and its sub-folders ("Original" backups are skipped).
// With "before", only files created or changed since that snapshot count.
function findNewestFile(dir, pattern, before = null) {
  let best = null;
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== BACKUP_DIR_NAME) walk(full);
      } else if (pattern.test(entry.name)) {
        const st = fs.statSync(full);
        if (before && before[full] === `${st.size}-${st.mtimeMs}`) continue; // not touched by this run
        if (!best || st.mtimeMs > best.time) best = { full, time: st.mtimeMs };
      }
    }
  };
  walk(dir);
  return best ? best.full : null;
}

// the newest .stl directly in a folder that was created or changed since "before"
function findNewStl(dir, before) {
  const now = snapshotFiles(dir);
  let best = null;
  for (const full of Object.keys(now)) {
    if (!full.toLowerCase().endsWith(".stl") || path.dirname(full) !== path.normalize(dir)) continue;
    if (before[full] === now[full]) continue;
    const time = fs.statSync(full).mtimeMs;
    if (!best || time > best.time) best = { full, time };
  }
  return best ? best.full : null;
}

// Copies every file the exe created or changed in this run (in D:\Temp\uploads\<jaw>\, not the
// "Original" backups) into D:\OrthoCleanerData\<jaw>\, e.g. Trimline.csv, Trimline.vtk, 11.csv ...
// Names in "skip" are left out. Returns the copied file names.
function copyRunFiles(jaw, before, skip = []) {
  const { jawDir } = jawPaths(jaw);
  const { dir } = dataPaths(jaw);
  const after = snapshotFiles(jawDir);
  const copied = [];
  for (const full of Object.keys(after)) {
    if (before[full] === after[full]) continue; // not touched by this run
    if (full.split(path.sep).includes(BACKUP_DIR_NAME)) continue;
    const name = path.basename(full);
    if (skip.some((n) => n.toLowerCase() === name.toLowerCase())) continue;
    fs.copyFileSync(full, path.join(dir, name));
    copied.push(name);
  }
  return copied;
}

// removes the trimline-step files (csv / vtk) of an earlier run from D:\OrthoCleanerData\<jaw>\
// (the segmenter's own files are kept)
function removeOldLineFiles(jaw) {
  const { dir } = dataPaths(jaw);
  if (!fs.existsSync(dir)) return;
  const segFiles = readSegmenterList(jaw).map((n) => n.toLowerCase());
  for (const name of fs.readdirSync(dir)) {
    if (segFiles.includes(name.toLowerCase())) continue;
    if (/\.(csv|vtk)$/i.test(name)) fs.rmSync(path.join(dir, name), { force: true });
  }
}

// ---------------- Segmenter files, saved straight into D:\OrthoCleanerData\<jaw>\ ----------------
// The names of the saved segmenter files are listed in D:\Temp\uploads\<jaw>\segmenter-files.json,
// so the next run (or a new upload) removes exactly those files and nothing else.
const SEG_LIST_NAME = "segmenter-files.json";

function readSegmenterList(jaw) {
  try {
    return JSON.parse(fs.readFileSync(path.join(jawPaths(jaw).jawDir, SEG_LIST_NAME), "utf8"));
  } catch {
    return [];
  }
}

function removeSegmenterFiles(jaw) {
  const data = dataPaths(jaw);
  for (const name of readSegmenterList(jaw)) fs.rmSync(path.join(data.dir, name), { force: true });
  fs.rmSync(path.join(jawPaths(jaw).jawDir, SEG_LIST_NAME), { force: true });
  fs.rmSync(data.segDir, { recursive: true, force: true }); // the old Segmentation folder is no longer used
}

// copies every file in the segmenter's Output folder into D:\OrthoCleanerData\<jaw>\.
// A file named like one of our own files (Upper.stl, Upperclean.stl, Trimline.csv, TrimModel.stl)
// is saved as Seg_<name>, so it never replaces them.
function saveSegmenterFiles(jaw) {
  removeSegmenterFiles(jaw);
  const data = dataPaths(jaw);
  fs.mkdirSync(data.dir, { recursive: true });
  const own = [DATA_FILES[jaw].scan, DATA_FILES[jaw].clean, TRIMLINE_NAME, TRIM_MODEL_NAME].map((n) => n.toLowerCase());
  const saved = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      let name = entry.name;
      if (own.includes(name.toLowerCase()) || saved.some((n) => n.toLowerCase() === name.toLowerCase())) name = "Seg_" + name;
      fs.copyFileSync(full, path.join(data.dir, name));
      saved.push(name);
    }
  };
  walk(jawPaths(jaw).outputDir);
  fs.writeFileSync(path.join(jawPaths(jaw).jawDir, SEG_LIST_NAME), JSON.stringify(saved));
  return saved;
}

// ---------------- Upload ----------------
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== ".stl") {
      return cb(new Error("Only .stl files are allowed"));
    }
    cb(null, true);
  },
});

app.post("/api/upload", upload.single("file"), (req, res) => {
  const type = req.body.type; // "upper" or "lower"

  if (!req.file) return res.status(400).json({ message: "No file received" });
  if (!JAWS.includes(type)) return res.status(400).json({ message: "Invalid file type" });
  if (job.running) return res.status(409).json({ message: "Please wait until the running step is finished" });

  // the exes read the scan from D:\Temp\uploads\<jaw>\
  const { jawDir, inputFile, originalFile, outputDir } = jawPaths(type);
  fs.mkdirSync(jawDir, { recursive: true });
  fs.writeFileSync(inputFile, req.file.buffer);

  // a new scan: the old results no longer match it
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.rmSync(originalFile, { force: true });
  for (const old of [findNewestFile(jawDir, TRIMLINE_FILE), findNewestFile(jawDir, TRIM_MODEL_FILE)]) {
    if (old) fs.rmSync(old, { force: true });
  }
  const data = dataPaths(type);
  for (const old of [data.clean, data.trimline, data.trimModel]) fs.rmSync(old, { force: true });
  removeSegmenterFiles(type);
  removeOldLineFiles(type);

  // keep a copy of the uploaded scan: D:\OrthoCleanerData\upper\Upper.stl
  fs.mkdirSync(data.dir, { recursive: true });
  fs.writeFileSync(data.scan, req.file.buffer);

  res.json({ message: `${JAW_FILES[type]} uploaded successfully` });
});

// ---------------- Helper: run any exe ----------------
function runExe(exePath, args, tag) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(exePath)) {
      return reject(new Error(`Exe not found: ${exePath}`));
    }

    // shows the exact command in the backend terminal
    console.log(`[${tag}] RUN:`, exePath, JSON.stringify(args));

    const child = spawn(exePath, args, { cwd: path.dirname(exePath) });

    let log = "";
    child.stdout.on("data", (d) => {
      log += d;
      console.log(`[${tag}] ${d}`);
    });
    child.stderr.on("data", (d) => {
      log += d;
      console.error(`[${tag}] ${d}`);
    });

    child.on("error", (err) => reject(new Error("Could not start exe: " + err.message)));
    child.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`${tag} failed (exit code ${code}). ${log.slice(-300)}`));
      }
      resolve(log);
    });
  });
}

// GeometryKernel.exe <command> D:/Temp/uploads/  (ONE call for both jaws).
// The exe can print "FAILED ..." or return an error code even when it worked,
// so the error is only returned here; success is decided by the result files.
// async function runGeometryKernel(command) {
//   console.time(`[${command}] EXE execution time`);
//   try {
//     await runExe(GEOMETRY_KERNEL_EXE, [command, EXE_WORK_DIR], command);
//     return null;
//   } catch (err) {
//     if (/^Exe not found/.test(err.message)) throw err; // nothing could run
//     return err;
//   } finally {
//     console.timeEnd(`[${command}] EXE execution time`);
//   }
// }

async function runGeometryKernel(command, extraArgs = []) {
  console.time(`[${command}] EXE execution time`);
  try {
    await runExe(GEOMETRY_KERNEL_EXE, [command, EXE_WORK_DIR, ...extraArgs], command);
    return null;
  } catch (err) {
    if (/^Exe not found/.test(err.message)) throw err; // nothing could run
    return err;
  } finally {
    console.timeEnd(`[${command}] EXE execution time`);
  }
}

// AutomaticTeethSegmenter.exe <Upper.stl> --jaw upper   (the same as the Segmentation app)
// Creates <jaw folder>\Output with Gum.stl and the tooth STL files
async function runSegmenterExe(jaw) {
  const { inputFile, outputDir } = jawPaths(jaw);
  if (!fs.existsSync(inputFile)) throw new Error(`${jaw} scan is not uploaded`);

  fs.rmSync(outputDir, { recursive: true, force: true });
  console.time(`${jaw} Segmenter EXE time`);
  await runExe(SEGMENTER_EXE, [inputFile, "--jaw", jaw], `${jaw} segmenter`);
  console.timeEnd(`${jaw} Segmenter EXE time`);

  if (!fs.existsSync(outputDir)) throw new Error(`Output folder not found for ${jaw} jaw`);
}

// ---------------- One step at a time, with progress ----------------
// the browser reads this status 4 times a second to fill the progress bar
let job = { running: false, done: false, percent: 0, label: "", error: null, files: null };

function startJob(res, name, work) {
  if (job.running) {
    return res.status(409).json({ message: "Please wait, another step is still running" });
  }
  job = { running: true, done: false, percent: 0, label: "Starting...", error: null, files: null };
  (async () => {
    try {
      job.files = await work();
      job.percent = 100;
      job.label = `${name} completed`;
      job.done = true;
    } catch (err) {
      job.error = err.message;
      job.done = true;
    } finally {
      job.running = false;
    }
  })();
  res.json({ started: true });
}

app.get("/api/job/status", (req, res) => res.json(job));

function checkUploaded() {
  for (const jaw of JAWS) {
    if (!fs.existsSync(jawPaths(jaw).inputFile)) throw new Error(`${jaw} scan is not uploaded`);
  }
}

// ---------------- Clean Mesh ----------------
async function runClean() {
  checkUploaded();

  // prepare each jaw
  const before = {};
  for (const jaw of JAWS) {
    const { jawDir, inputFile, originalFile, outputDir, cleanName } = jawPaths(jaw);

    // always clean the scan as it was uploaded (Upper_original.stl keeps it once Upper.stl is replaced)
    if (fs.existsSync(originalFile)) fs.copyFileSync(originalFile, inputFile);
    else fs.copyFileSync(inputFile, originalFile);

    for (const old of [findFile(outputDir, cleanName), findFile(jawDir, cleanName)]) {
      if (old) fs.rmSync(old, { force: true });
    }
    fs.mkdirSync(outputDir, { recursive: true }); // the exe writes into Output
    before[jaw] = snapshotFiles(outputDir);
  }

  job.label = "Cleaning upper and lower jaw...";
  const failure = await runGeometryKernel(COMMANDS.clean);

  const files = {};
  for (const jaw of JAWS) {
    const { jawDir, inputFile, outputDir, cleanName } = jawPaths(jaw);
    const found = findFile(outputDir, cleanName) || findFile(jawDir, cleanName) || findNewStl(outputDir, before[jaw]);
    if (!found || fs.statSync(found).size === 0) {
      throw failure || new Error(`CleanModel did not create a cleaned scan for ${jaw} jaw`);
    }
    console.log(`[CleanModel] ${jaw}: cleaned scan is ${found}`);

    // save it: D:\OrthoCleanerData\upper\Upperclean.stl
    const data = dataPaths(jaw);
    fs.mkdirSync(data.dir, { recursive: true });
    fs.copyFileSync(found, data.clean);

    // from now on the exes (segmenter, trimline) work on the cleaned scan,
    // as in the Segmentation app (the segmenter deletes the Output folder)
    fs.copyFileSync(found, inputFile);

    // old trimline / trim model results belong to the old scan
    for (const old of [data.trimline, data.trimModel]) fs.rmSync(old, { force: true });
    removeSegmenterFiles(jaw);
    removeOldLineFiles(jaw);

    files[jaw] = dataUrl(data.clean);
  }
  if (failure) console.warn("[CleanModel] the exe reported a failure, but the cleaned scans exist, so it is accepted.");
  return files; // { upper: "/data/upper/Upperclean.stl", lower: ... }
}

app.post("/api/clean-model", (req, res) => startJob(res, "Clean Mesh", runClean));

// ---------------- Generate Trimline: segmenter for each jaw, then GenerateTrimline once ----------------
// Moves the trimline of one jaw `mm` onto the gum. Always starts from the exe's own line
// (kept in Original\Trimline.csv), so choosing another mm never adds up.
// The moved line goes into the exe's Trimline.csv (Trim Model uses it) and the data folder.
function applyTrimOffset(jaw, mm) {
  const found = findNewestFile(jawPaths(jaw).jawDir, TRIMLINE_FILE);
  if (!found) throw new Error(`No trimline for ${jaw} jaw. Please run Generate Trimline first.`);
  const backupDir = path.join(path.dirname(found), BACKUP_DIR_NAME);
  const backupPath = path.join(backupDir, path.basename(found));
  if (!fs.existsSync(backupPath)) {
    fs.mkdirSync(backupDir, { recursive: true });
    fs.copyFileSync(found, backupPath);
  }
  if (!APPLY_TRIM_OFFSET) {
    // the line is left as it is (the exe's own line, plus any points you dragged)
    console.log(`[Trimline] ${jaw}: line not moved (moving onto the gum is switched off)`);
    return dataUrl(dataPaths(jaw).trimline);
  }
  const started = Date.now();
  const result = offsetTrimline(jawPaths(jaw).inputFile, backupPath, jaw, mm);
  const csv = pointsToCsv(result.points);
  fs.writeFileSync(found, csv);
  const data = dataPaths(jaw);
  fs.writeFileSync(data.trimline, csv);
  fs.rmSync(data.trimModel, { force: true }); // the trim model was made from the old line
  console.log(`[Trimline] ${jaw}: moved ${mm} mm onto the gum (${result.points.length} points, ${Date.now() - started} ms) ${result.note}`);
  return dataUrl(data.trimline);
}

function readOffset(req) {
  const mm = Number((req.body || {}).offsetMm);
  return TRIM_OFFSETS.includes(mm) ? mm : TRIM_OFFSETS[0];
}

// async function runTrimline(mm) {
//   checkUploaded();
  

//   const totalSteps = JAWS.length + 1;
//   let finished = 0;

//   // ----- AutomaticTeethSegmenter.exe, each jaw -----
//   for (const jaw of JAWS) {
//     job.label = `Segmenting ${jaw} jaw...`;
//     job.percent = Math.round((finished / totalSteps) * 100);
//     await runSegmenterExe(jaw);
//     finished++;

//     // save the segmenter files straight into D:\OrthoCleanerData\upper\ (no sub-folder)
//     const saved = saveSegmenterFiles(jaw);
//     console.log(`[${jaw} segmenter] saved in ${dataPaths(jaw).dir}: ${saved.join(", ")}`);
//   }


// after
async function runTrimline(mm, skipSegmenter = false) {
  checkUploaded();

  const totalSteps = JAWS.length + 1;
  let finished = 0;

  // when only the distance changed, the segmenter files already exist
  const canSkip = skipSegmenter && JAWS.every((jaw) => fs.existsSync(jawPaths(jaw).outputDir));

  // ----- AutomaticTeethSegmenter.exe, each jaw -----
  if (canSkip) {
    finished = JAWS.length;
  } else {
    for (const jaw of JAWS) {
      job.label = `Segmenting ${jaw} jaw...`;
      job.percent = Math.round((finished / totalSteps) * 100);
      await runSegmenterExe(jaw);
      finished++;

      const saved = saveSegmenterFiles(jaw);
      console.log(`[${jaw} segmenter] saved in ${dataPaths(jaw).dir}: ${saved.join(", ")}`);
    }
  }

  // ----- GeometryKernel.exe GenerateTrimline, ONE call for both jaws -----
  job.label = "Generating trimline...";
  job.percent = Math.round((finished / totalSteps) * 100);
  const before = {};
  for (const jaw of JAWS) before[jaw] = snapshotFiles(jawPaths(jaw).jawDir);
  // const failure = await runGeometryKernel(COMMANDS.trimline);
  // const failure = await runGeometryKernel(COMMANDS.trimline, [TRIMLINE_ARG]);
  const failure = await runGeometryKernel(COMMANDS.trimline, [String(mm)]);

  const files = {};
  for (const jaw of JAWS) {
    const found = findNewestFile(jawPaths(jaw).jawDir, TRIMLINE_FILE, before[jaw]);
    if (!found) throw failure || new Error(`GenerateTrimline did not create Trimline.csv for ${jaw} jaw`);
    console.log(`[GenerateTrimline] ${jaw}: trimline is ${found}`);

    // a new trimline: an old backup of an earlier one is no longer the original
    fs.rmSync(path.join(path.dirname(found), BACKUP_DIR_NAME), { recursive: true, force: true });

    // save it: D:\OrthoCleanerData\upper\Trimline.csv, plus every other file this exe wrote
    // (Trimline.vtk, the tooth csv files 11.csv, 12.csv ...). An old trim model no longer matches.
    const data = dataPaths(jaw);
    removeOldLineFiles(jaw);
    const copied = copyRunFiles(jaw, before[jaw]);
    fs.copyFileSync(found, data.trimline);
    fs.rmSync(data.trimModel, { force: true });
    console.log(`[GenerateTrimline] ${jaw}: saved in ${data.dir}: ${copied.join(", ")}`);
    files[jaw] = dataUrl(data.trimline);
  }
  if (failure) console.warn("[GenerateTrimline] the exe reported a failure, but Trimline.csv exists, so it is accepted.");

  // move each line the chosen mm onto the gum
  // job.label = `Moving trimline ${mm} mm onto the gum...`;
  // for (const jaw of JAWS) files[jaw] = applyTrimOffset(jaw, mm);
  return files; // { upper: "/data/upper/Trimline.csv", lower: ... }
}

app.post("/api/generate-trimline", (req, res) => {
  const mm = readOffset(req);
  startJob(res, "Generate Trimline", () => runTrimline(mm));
});

// another mm chosen after the trimline was made: move the exe's line again
// app.post("/api/trimline-offset", (req, res) => {
//   const mm = readOffset(req);
//   startJob(res, "Trimline offset", async () => {
//     checkUploaded();
//     job.label = `Moving trimline ${mm} mm onto the gum...`;
//     const files = {};
//     for (const jaw of JAWS) files[jaw] = applyTrimOffset(jaw, mm);
//     return files;
//   });
// });


app.post("/api/trimline-offset", (req, res) => {
  const mm = readOffset(req);
  startJob(res, "Generate Trimline", () => runTrimline(mm, true));
});

// ---------------- Trim Model ----------------
async function runTrimModel() {
  checkUploaded();
  for (const jaw of JAWS) {
    if (!findNewestFile(jawPaths(jaw).jawDir, TRIMLINE_FILE)) throw new Error("Please run Generate Trimline first");
  }

  job.label = "Trimming model...";
  const before = {};
  for (const jaw of JAWS) before[jaw] = snapshotFiles(jawPaths(jaw).jawDir);
  const failure = await runGeometryKernel(COMMANDS.trimModel);

  const files = {};
  for (const jaw of JAWS) {
    const found = findNewestFile(jawPaths(jaw).jawDir, TRIM_MODEL_FILE, before[jaw]);
    if (!found) throw failure || new Error(`TrimModel did not create TrimModel.stl for ${jaw} jaw`);
    console.log(`[TrimModel] ${jaw}: trimmed model is ${found}`);

    // save it: D:\OrthoCleanerData\upper\TrimModel.stl
    // The exe's file still holds the gum strip that was cut off (joined to the model in places),
    // so it is removed (stlPieces.js) before saving and showing. The exe's own file is not changed.
    const data = dataPaths(jaw);
    const trimlineFile = findNewestFile(jawPaths(jaw).jawDir, TRIMLINE_FILE);
    const info = makeTrimmedModel(found, trimlineFile, jaw, data.trimModel);
    copyRunFiles(jaw, before[jaw], [TRIM_MODEL_NAME]); // any other file the exe wrote
    console.log(
      `[TrimModel] ${jaw}: ${info.total} triangles in the exe's file; cut-away strip removed ` +
        `(${info.removed} triangles), ${info.kept} kept ${info.note}`
    );
    files[jaw] = dataUrl(data.trimModel);
  }
  if (failure) console.warn("[TrimModel] the exe reported a failure, but TrimModel.stl exists, so it is accepted.");
  return files; // { upper: "/data/upper/TrimModel.stl", lower: ... }
}

app.post("/api/trim-model", (req, res) => startJob(res, "Trim Model", runTrimModel));

// ---------------- Save an edited trimline ----------------
// Overwrites the exe's Trimline.csv (so Trim Model uses the edited line; the exe's original
// is kept once in an "Original" folder next to it) and D:\OrthoCleanerData\<jaw>\Trimline.csv
app.post("/api/save-trimline", (req, res) => {
  const { jaw, csv } = req.body || {};
  if (!JAWS.includes(jaw)) return res.status(400).json({ message: "Invalid jaw" });
  if (typeof csv !== "string" || !csv.trim()) return res.status(400).json({ message: "Empty csv" });

  const filePath = findNewestFile(jawPaths(jaw).jawDir, TRIMLINE_FILE);
  if (!filePath) return res.status(400).json({ message: `No trimline for ${jaw} jaw. Please run Generate Trimline first.` });

  // keep the exe's original file once, before the first overwrite
  const backupDir = path.join(path.dirname(filePath), BACKUP_DIR_NAME);
  const backupPath = path.join(backupDir, path.basename(filePath));
  if (!fs.existsSync(backupPath)) {
    fs.mkdirSync(backupDir, { recursive: true });
    fs.copyFileSync(filePath, backupPath);
  }

  fs.writeFileSync(filePath, csv);
  const data = dataPaths(jaw);
  fs.writeFileSync(data.trimline, csv);
  fs.rmSync(data.trimModel, { force: true }); // the trim model was made from the old line

  res.json({ message: `Saved the ${jaw} trimline` });
});

// ---------------- Export Output ----------------

// which jaws already have a cleaned scan in the data folder
app.get("/api/cleaned", (req, res) => {
  const files = {};
  for (const jaw of JAWS) {
    const { clean } = dataPaths(jaw);
    files[jaw] = fs.existsSync(clean) ? dataUrl(clean) : null;
  }
  res.json(files);
});

// downloads the cleaned scan of one jaw: /api/export/upper -> Upperclean.stl
app.get("/api/export/:jaw", (req, res) => {
  const jaw = req.params.jaw;
  if (!JAWS.includes(jaw)) return res.status(400).json({ message: "Invalid jaw" });

  const { clean } = dataPaths(jaw);
  if (!fs.existsSync(clean)) {
    return res.status(404).json({ message: `No cleaned scan for ${jaw} jaw. Please run Clean Mesh first.` });
  }
  res.download(clean, DATA_FILES[jaw].clean);
});

// ---------------- Errors ----------------
app.use((err, req, res, next) => {
  res.status(400).json({ message: err.message });
});

app.listen(PORT, () => console.log(`OrthoCleaner backend running on http://localhost:${PORT}  (version 9 Dec c: segmenter files in jaw folder, mm box shown)`));
