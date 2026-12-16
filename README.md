# ExamGuard

Browser-local visual exam monitoring prototype built with React, TypeScript, Vite, Tailwind CSS, and `@mediapipe/tasks-vision`. All inference runs in-memory in a Web Worker on the user's device—no backend, no database, no audio capture, no video recording, and no cloud uploads.

Flow: `Welcome → Setup → Camera check → Live monitor → Summary` (or `Welcome → See a sample report`).

## Setup & Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Local MediaPipe Models & WASM Assets

All runtime WASM files and ML models are self-hosted under `public/mediapipe/` (Apache License 2.0; see `public/mediapipe/LICENSE` and `public/mediapipe/NOTICE.txt`):

- `public/mediapipe/wasm/vision_wasm_module_internal.js` & `.wasm`
- `public/mediapipe/models/face_landmarker.task` (up to 4 faces, 478 landmarks + iris + transformation matrix)
- `public/mediapipe/models/hand_landmarker.task` (up to 2 hands, 21 landmarks + handedness)
- `public/mediapipe/models/efficientdet_lite0.tflite` (COCO int8 object detector; filtered to `cell phone`, `book`, `laptop`)

## Sample Mode vs. Live Detection

- **Sample data** drives the dashboard from a scripted 240-second loop in `src/data/mock.ts` and is clearly badged.
- **Live detection** runs `src/workers/vision.worker.ts` on `ImageBitmap` frames captured from `getUserMedia` (`video` only) and renders overlays via `src/components/OverlayLayer.tsx` aligned with the mirrored preview.
- Switching between Sample and Live clears the active event timeline so scripted and live results are never mixed.

## Known Detector Limitations

- **Approximate gaze**: Monocular webcam iris-offset estimation is uncalibrated and sensitive to lighting, glasses, and head angle; it is not used to raise misconduct flags.
- **Hand tracking**: Tracks hand landmarks and left/right classification visually; normal hand movement is not treated as misconduct.
- **Object labels**: The app's EfficientDet-Lite0 COCO allowlist is `cell phone`, `book`, and `laptop`. Its COCO label set does not include tablets or loose paper as distinct categories. TensorFlow.js COCO-SSD also uses COCO classes, so swapping to it would not add those labels; those objects require a locally bundled model trained for them. Small, angled, or occluded items also have lower recall.
- **Object confirmation**: Object candidates must be detected in two consecutive object-inference passes before a phone alert is raised. Book and laptop detections are shown as observations, not flagged as misconduct.
- **CPU/WASM budget**: The face model starts first; hand and object models load afterward with model assets fetched in parallel where safe. Inference is serialized in the worker and scheduled by priority: face every submitted frame, hands about every 2 frames, and objects about every 3 frames on a normally loaded device. Cadence backs off when measured frame time rises; hand/object results are retained between passes, object detections have stable IDs, and input is reduced from 640px to 512px only under high latency.
- **Session reuse**: The loaded worker is retained by the session provider when navigating away from the monitor, and disposed when the app session ends or a retry is requested. Model inference remains local and camera tracks stop when leaving Live Monitor.

## Testing

1. **Unit & pipeline tests** (mocked detections, pose/gaze math, React overlay & diagnostics rendering):

   ```bash
   npm run test:unit
   ```

2. **Worker E2E benchmark** (loads the built worker, WASM, and all 3 real MediaPipe models in headless Chromium; measures face-ready and all-model startup, uncapped worker throughput, and per-detector inference latency on blank 640×360 frames; requires `npm run build` first and a local `chromium`/`google-chrome` binary):

   ```bash
   npm run build && npm run test:e2e
   ```

3. **Run all automated tests** (after `npm run build`):

   ```bash
   npm test
   ```

> Note: Automated tests verify tracking logic, pipeline rendering, WASM/model loading, and real-model inference timing on blank frames. They do not measure face/object recall or validate one/two/four-person scenes, hands, phones, tablets, laptops, books, or papers. Those accuracy checks require labeled image fixtures or physical camera testing; benchmark timings are not detection-accuracy claims.
