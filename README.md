# OrthoCleaner

A small app that only cleans scans. You upload the Upper and Lower jaw scans, press **Clean Mesh**, and download the cleaned STL files.

## Files to copy

Copy the whole `OrthoCleaner` folder to your PC, for example to `D:\OrthoCleaner`. It holds:

```
OrthoCleaner\
  package.json
  vite.config.mjs
  index.html
  server\server.js          the backend (port 5175)
  src\main.jsx
  src\index.css
  src\App.jsx
  src\TopBar.jsx            File / Clean Model / Export Output, plus the Clean Mesh button
  src\Viewer.jsx            3D view
  src\VisibilityButtons.jsx Upper Jaw / Lower Jaw show-hide buttons
  src\ProgressBar.jsx
  src\viewIcons.jsx         the six view icons
  src\stlUtils.js
```

`preview.png` and this README are only for you to read. The app does not need them.

## Setup (once)

Open a terminal (Command Prompt or PowerShell) in the folder:

```
cd D:\OrthoCleaner
npm install
```

## Run it (two terminals)

Terminal 1, the backend:

```
cd D:\OrthoCleaner
npm run server
```

You should see `OrthoCleaner backend running on http://localhost:5175`.

Terminal 2, the page:

```
cd D:\OrthoCleaner
npm run dev
```

Open the address it prints (normally http://localhost:5176).

The Segmentation app keeps using ports 5174 and 5173, so both apps can be open at the same time.

## How to use it

1. **File**: pick the Upper scan and the Lower scan, then press OK. Both show in the 3D view.
2. **Clean Model**, then **Clean Mesh**: this runs
   `C:/Release/GeometryKernel.exe CleanModel D:/Temp/uploads/`
   once, for both jaws, with the progress bar. When it finishes, the cleaned scans replace the originals in the 3D view.
3. **Export Output**: downloads `Upper_clean.stl` and `Lower_clean.stl`. Chrome may ask once whether this site may download several files. Press Allow.

The segmenter does **not** run after cleaning.

## Where the files are

- Uploaded scans: `D:\Temp\uploads\upper\Upper.stl` and `D:\Temp\uploads\lower\Lower.stl`
- Cleaned scans (written by the exe): `D:\Temp\uploads\upper\Output\Upper_clean.stl` and `D:\Temp\uploads\lower\Output\Lower_clean.stl`

These are the same folders the Segmentation app uses, because GeometryKernel.exe reads from `D:/Temp/uploads/`. So uploading in one app replaces the scans of the other. Work on one patient at a time.

GeometryKernel.exe sometimes prints `FAILED - exit code 0 but output not found` even when it worked. OrthoCleaner ignores that message and checks whether the cleaned files exist, the same way the Segmentation app's `cleanModel.js` does.

All paths are at the top of `server\server.js` if you ever need to change them.
