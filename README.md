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
- **Object detection**: `efficientdet_lite0.tflite` supports COCO classes (`cell phone`, `book`, `laptop`) at medium size, but small, heavily angled, or occluded items and loose paper notes have lower recall.
- **CPU/WASM budget**: Running all three models on CPU uses staggered cadences (`FaceLandmarker` every frame, `HandLandmarker` every 1–2 frames, `ObjectDetector` every 2–3 frames) and adaptive downscaling (`640px` → `512px`) to keep the UI responsive.

## Testing

1. **Unit & pipeline tests** (mocked detections, pose/gaze math, React overlay & diagnostics rendering):

   ```bash
   npm run test:unit
   ```

2. **Worker E2E test** (loads the built worker, WASM, and all 3 real MediaPipe models in headless Chromium; requires `npm run build` first and a local `chromium`/`google-chrome` binary):

   ```bash
   npm run build && npm run test:e2e
   ```

3. **Run all automated tests** (after `npm run build`):

   ```bash
   npm test
   ```

> Note: Automated tests verify pipeline logic, overlay rendering, WASM/model loading, and worker inference execution. Real-world detection recall on live camera feeds still requires physical webcam testing in a browser.
