import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import { TrackballControls } from "@react-three/drei";

// ---- Colors and camera (same as the Segmentation app) ----
const JAW_COLOR = "#F7E0C5"; // scan colour
const TRIM_MODEL_COLOR = "#F7E0C5"; // Trim Model result
const TRIMLINE_COLOR = "green"; // trimline (Generate Trimline)
const TRIMLINE_RADIUS = 0.15; // thickness of the trimline (mm)
const TRIMLINE_HANDLE_COLOR = "#800080"; // editable points of the trimline
const TRIMLINE_HANDLE_RADIUS = 0.35; // size of those points (mm)
const FRONT_DIRECTION = -1; // -1 = camera on the -Y side
const CAMERA_UP = [0, 0, 1]; // Z is up in the scans
const FIT_MARGIN = 1.1; // smaller = closer

const noRaycast = () => null; // makes an object "invisible" for mouse picking
const meshRaycast = THREE.Mesh.prototype.raycast; // normal picking

// ---------------- One jaw scan ----------------
// while a trimline point is dragged, the point follows the mouse over this surface
function Jaw({ geo, dragging, onMoveDrag }) {
  if (!geo) return null;
  const moveHandler = dragging
    ? (e) => {
        e.stopPropagation();
        onMoveDrag(e.point);
      }
    : undefined;
  return (
    <mesh geometry={geo} onPointerMove={moveHandler}>
      <meshStandardMaterial
        color={JAW_COLOR}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={25}
        polygonOffsetUnits={25}
      />
    </mesh>
  );
}

// ---------------- Trim Model result ----------------
function TrimModelMesh({ geo }) {
  if (!geo) return null;
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial color={TRIM_MODEL_COLOR} side={THREE.DoubleSide} />
    </mesh>
  );
}

// ---------------- Editable trimline: green line with purple points you can drag ----------------
function EditableTrimline({ jaw, trimline, dragging, onStartTrimDrag }) {
  const controls = useThree((state) => state.controls);

  // smooth line through the editable points, drawn as a thin tube
  const geometry = useMemo(() => {
    if (!trimline || trimline.points.length < 3) return null;
    const curve = new THREE.CatmullRomCurve3(trimline.points, trimline.closed, "centripetal");
    return new THREE.TubeGeometry(curve, 400, TRIMLINE_RADIUS, 6, trimline.closed);
  }, [trimline]);

  if (!trimline || !geometry) return null;

  return (
    <>
      <mesh geometry={geometry} renderOrder={12} raycast={noRaycast}>
        <meshBasicMaterial color={TRIMLINE_COLOR} />
      </mesh>

      {trimline.points.map((p, i) => (
        <mesh
          key={i}
          position={p}
          renderOrder={13}
          // while dragging, the points must not block the mouse
          raycast={dragging ? noRaycast : meshRaycast}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (controls) controls.enabled = false; // stop rotating the model
            onStartTrimDrag(jaw, i);
          }}
          onPointerOver={() => (document.body.style.cursor = "pointer")}
          onPointerOut={() => (document.body.style.cursor = "default")}
        >
          <sphereGeometry args={[TRIMLINE_HANDLE_RADIUS, 12, 12]} />
          <meshBasicMaterial color={TRIMLINE_HANDLE_COLOR} />
        </mesh>
      ))}
    </>
  );
}

// stops the model from turning while a point is dragged, and ends the drag when the mouse is released
function DragController({ dragging, onEndDrag }) {
  const controls = useThree((state) => state.controls);

  useEffect(() => {
    if (controls) controls.enabled = !dragging;
    if (!dragging) return;

    const up = () => onEndDrag();
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [dragging, controls, onEndDrag]);

  return null;
}

// ---------------- Fits the camera to the model (front view) when a scan changes ----------------
function FrontView({ targetRef, fitKey }) {
  const { camera, controls, size } = useThree();

  useEffect(() => {
    const group = targetRef.current;
    if (!group) return;

    const box = new THREE.Box3().setFromObject(group);
    if (box.isEmpty()) return;

    const center = box.getCenter(new THREE.Vector3());
    const boxSize = box.getSize(new THREE.Vector3());

    const fov = (camera.fov * Math.PI) / 180;
    const aspect = size.width / size.height;
    const distForHeight = boxSize.z / 2 / Math.tan(fov / 2);
    const distForWidth = boxSize.x / 2 / (Math.tan(fov / 2) * aspect);
    const distance = Math.max(distForHeight, distForWidth) * FIT_MARGIN + boxSize.y / 2;

    camera.up.set(...CAMERA_UP);
    camera.position.set(center.x, center.y + FRONT_DIRECTION * distance, center.z);
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    camera.lookAt(center);

    if (controls) {
      controls.target.copy(center);
      controls.update();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, controls]);

  return null;
}

// ---------------- Front / Back / Top / Bottom / Left / Right view buttons ----------------
const VIEW_SETTINGS = {
  "Front View": { dir: [0, -1, 0], up: [0, 0, 1], w: "x", h: "z", d: "y" }, // straight from the front
  "Back View": { dir: [0, 1, -0.12], up: [0, 0, 1], w: "x", h: "z", d: "y", shiftX: 0.05, shiftZ: 0.05 },
  "Top View": { dir: [0, 0, 1], up: [0, 1, 0], w: "x", h: "y", d: "z", shiftY: -0.04 },
  "Bottom View": { dir: [0, 0, -1], up: [0.001, -1, 0], w: "x", h: "y", d: "z", shiftX: 0.1, shiftY: -0.07 },
  "Left View": { dir: [-1, -0.2, -0.001], up: [0, -0.05, 1], w: "y", h: "z", d: "x", shiftZ: -0.05 },
  "Right View": { dir: [1, -0.2, -0.001], up: [0, -0.15, 1], w: "y", h: "z", d: "x" },
};

// the Left and Right buttons use each other's camera
const VIEW_SWAP = {
  "Left View": "Right View",
  "Right View": "Left View",
};

function ViewController({ targetRef, viewRequest }) {
  const { camera, controls, size } = useThree();

  useEffect(() => {
    if (!viewRequest) return;
    const cfg = VIEW_SETTINGS[VIEW_SWAP[viewRequest.name] || viewRequest.name];
    const group = targetRef.current;
    if (!cfg || !group) return;

    const box = new THREE.Box3().setFromObject(group);
    if (box.isEmpty()) return;

    const center = box.getCenter(new THREE.Vector3());
    const s = box.getSize(new THREE.Vector3());

    const fov = (camera.fov * Math.PI) / 180;
    const aspect = size.width / size.height;
    const distForHeight = s[cfg.h] / 2 / Math.tan(fov / 2);
    const distForWidth = s[cfg.w] / 2 / (Math.tan(fov / 2) * aspect);
    const distance = Math.max(distForHeight, distForWidth) * FIT_MARGIN + s[cfg.d] / 2;

    const target = center.clone();
    target.x += s.x * (cfg.shiftX || 0);
    target.y += s.y * (cfg.shiftY || 0);
    target.z += s.z * (cfg.shiftZ || 0);

    camera.up.set(...cfg.up);
    camera.position.set(
      target.x + cfg.dir[0] * distance,
      target.y + cfg.dir[1] * distance,
      target.z + cfg.dir[2] * distance
    );
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    camera.lookAt(target);

    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewRequest]);

  return null;
}

// A light that always shines from the camera towards the model
function Headlight() {
  const { camera, controls } = useThree();
  const light = useRef();

  useFrame(() => {
    if (!light.current) return;
    const up = camera.up.clone().normalize();
    const right = new THREE.Vector3().crossVectors(camera.getWorldDirection(new THREE.Vector3()), up).normalize();
    const dist = controls ? camera.position.distanceTo(controls.target) : 100;

    light.current.position
      .copy(camera.position)
      .addScaledVector(up, dist * 0.5)
      .addScaledVector(right, -dist * 0.3);

    if (controls) light.current.target.position.copy(controls.target);
    light.current.target.updateMatrixWorld();
  });

  return <directionalLight ref={light} intensity={1.3} />;
}

export default function Viewer({
  upperGeo,
  lowerGeo,
  showUpper,
  showLower,
  viewRequest,
  trimlines = { upper: null, lower: null }, // Generate Trimline: editable trimline of each jaw
  trimModels = { upper: null, lower: null }, // Trim Model: trimmed model geometry of each jaw
  dragging = false,
  onStartTrimDrag,
  onMoveDrag,
  onEndDrag,
}) {
  const modelRef = useRef();
  const fitKey = [upperGeo?.uuid, lowerGeo?.uuid].join("-");

  return (
    <Canvas camera={{ position: [0, -150, 0], up: CAMERA_UP, fov: 45, near: 0.1, far: 5000 }}>
      <ambientLight intensity={0.5} />
      <Headlight />
      <hemisphereLight args={["#ffeedd", "#888888", 0.2]} />

      {/* the scans (the camera fits to this group) */}
      <group ref={modelRef}>
        <group visible={showUpper}>
          {/* the scan is hidden while its trimmed model is shown */}
          <group visible={!trimModels.upper}>
            <Jaw geo={upperGeo} dragging={dragging && showUpper} onMoveDrag={onMoveDrag} />
          </group>
          <TrimModelMesh geo={trimModels.upper} />
          <EditableTrimline jaw="upper" trimline={trimlines.upper} dragging={dragging} onStartTrimDrag={onStartTrimDrag} />
        </group>
        <group visible={showLower}>
          <group visible={!trimModels.lower}>
            <Jaw geo={lowerGeo} dragging={dragging && showLower} onMoveDrag={onMoveDrag} />
          </group>
          <TrimModelMesh geo={trimModels.lower} />
          <EditableTrimline jaw="lower" trimline={trimlines.lower} dragging={dragging} onStartTrimDrag={onStartTrimDrag} />
        </group>
      </group>

      <FrontView targetRef={modelRef} fitKey={fitKey} />
      <ViewController targetRef={modelRef} viewRequest={viewRequest} />
      <DragController dragging={dragging} onEndDrag={onEndDrag} />

      <TrackballControls makeDefault rotateSpeed={6} zoomSpeed={1.5} panSpeed={1.2} staticMoving />
    </Canvas>
  );
}
