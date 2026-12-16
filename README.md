<p align="center">
  <img src="public/logo.jpg" alt="ExamGuard logo" width="220" />
</p>

# ExamGuard

Frontend-only, browser-local visual exam monitoring MVP built with React, TypeScript, Vite, Tailwind CSS, and MediaPipe Tasks Vision. The current version has **no backend server and no database**: all camera processing, AI inference, session state, monitoring events, and report exports happen strictly on the client side in the user's browser—with no audio capture and no video recording or upload.

- **Live Demo:** https://examguard-beryl.vercel.app/
- **Repository:** https://github.com/usamaawol/ExamGuard

---

## Table of Contents

1. [Overview](#overview)
2. [Key Features](#key-features)
3. [How It Works](#how-it-works)
4. [Privacy and Security](#privacy-and-security)
5. [Technology Stack](#technology-stack)
6. [Architecture](#architecture)
7. [Detection Capabilities and Limitations](#detection-capabilities-and-limitations)
8. [Installation and Local Development](#installation-and-local-development)
9. [Testing and Verification](#testing-and-verification)
10. [Deployment](#deployment)
11. [Known Limitations and Future Improvements](#known-limitations-and-future-improvements)
12. [Future Development: Backend Integration](#future-development-backend-integration)
13. [Responsible Use](#responsible-use)
14. [License and Third-Party Notices](#license-and-third-party-notices)
15. [Author](#author)

---

## Overview

ExamGuard is an MVP/prototype for transparent, browser-based online exam monitoring. Conventional proctoring tools often rely on opaque cloud video streaming, background desktop agents, or automated misconduct verdicts. ExamGuard explores a privacy-first alternative:

- **Problem addressed:** Providing visible, explainable, on-device visual signals during an online exam without streaming or storing student video.
- **Intended users and use cases:** Students, educators, and researchers evaluating browser-local proctoring workflows, UX transparency, and client-side computer vision performance.
- **Project status:** **Frontend-only MVP / Prototype.** There is currently **no backend server, no database, no user authentication, and no centralized session storage**. Session details, monitoring events, and summary reports are managed entirely on the client side in the active browser tab, and reports are only exported locally when the user clicks **Download log** or **Print** (never automatically submitted to an institution). Core UI flows, Web Worker inference scheduling, tracking, and reporting are implemented and verified by automated unit/E2E benchmarks; real-world multi-person and object recall across diverse lighting and hardware conditions requires physical camera validation.

---

## Key Features

- **Student Session Setup** (`src/pages/Setup.tsx`): Collects required **Full name** and optional **Student ID** in tab-local React state.
- **Camera Permission & Framing Check** (`src/pages/CameraCheck.tsx`): Requests explicit video-only camera access (`getUserMedia`), handles permission/device errors (`denied`, `busy`, `unavailable`, `disconnected`), provides a framing guide, and pre-warms the MediaPipe worker once camera access is granted.
- **Live Face Detection & Counting**: Detects up to **4 simultaneous faces**, tracks stable `Person 1`–`Person 4` IDs across frames, and emits `entered` / `left` view notifications.
- **Multiple-Face Observations**: Flags `multiple-faces` when more than one face is visible and `face-absent` when no face is detected.
- **Approximate Head-Pose Estimation** (`src/lib/poseAndGaze.ts`): Extracts yaw, pitch, and roll from MediaPipe's 4×4 facial transformation matrix and flags sustained head turns (`|yaw| > 25°` or `|pitch| > 20°` for ≥ 1.5 s when a single face is present).
- **Approximate Gaze Estimation** (`src/lib/poseAndGaze.ts`): Estimates uncalibrated iris offset direction (`center`, `left`, `right`, `up`, `down`) from 478-point face landmarks; displayed visually and never used to raise misconduct flags.
- **Hand Landmark Tracking**: Tracks up to **2 hands** with 21 landmarks, skeleton connections, and mirrored `Left` / `Right` handedness labels (informational only; not flagged).
- **Supported Object Detection**: Runs local EfficientDet-Lite0 inference on an exam-relevant COCO allowlist (`cell phone`, `laptop`, `tv`, `book`, `keyboard`, `mouse`, `remote`) with per-class confidence thresholds, box-size sanity filtering, and 2-hit temporal confirmation. Only confirmed `cell phone` detections raise an `object-detected` alert.
- **Live Monitoring Overlays** (`src/components/OverlayLayer.tsx`): Draws face boxes, person IDs, eye/oval landmarks, iris/gaze dots, head-pose arrows, hand skeletons, and object bounding boxes aligned with the mirrored (`-scale-x-100`) video preview.
- **Event Timeline & Diagnostics** (`src/components/Timeline.tsx`, `src/components/Indicators.tsx`): Records timestamped flag start times and durations, plus live FPS, overall inference latency, per-detector latencies, and model readiness/loading progress.
- **Session Summary, JSON Export & Print** (`src/pages/Summary.tsx`): Summarizes session provenance, event counts, filterable timeline, a whole-session strip, browser `window.print()` support, and client-side JSON report download.
- **Sample Mode** (`src/data/mock.ts`): Drives the monitor or summary from a scripted 240-second loop (`sample-run` / `sample-report`) clearly badged as **Sample data** and strictly isolated from **Live detection** (switching modes clears the timeline).

---

## How It Works

1. **Welcome (`#/welcome`)**: Explains core principles and offers **Set up your exam** or **See a sample report**.
2. **Setup (`#/setup`)**: Student enters **Full name** (required) and **Student ID** (optional) and reviews session statements.
3. **Camera Check (`#/camera`)**: Student grants video-only camera permission (`1280×720` ideal, no audio) and confirms framing. Once granted, `MediaPipeVisionDetector.preload()` begins initializing the Web Worker and caching local model assets.
4. **Live Monitor (`#/monitor`)**:
   - `MediaPipeVisionDetector` captures frames via `requestVideoFrameCallback` (with `requestAnimationFrame` fallback), downscales them to `512px` width (`416px` under load) using `createImageBitmap(..., { resizeQuality: 'low' })`, and transfers the `ImageBitmap` to `src/workers/vision.worker.ts` only when no previous frame is in flight.
   - Inside the Web Worker, **FaceLandmarker** runs on every submitted frame; **HandLandmarker** and **ObjectDetector** run on adaptive tick + time intervals without executing simultaneously on the same tick.
   - `OverlayLayer` updates at detector FPS, while side-panel diagnostics throttle to ~4 Hz (or immediately on count changes) to keep the UI responsive.
   - **Sample data** mode can be toggled at any time to preview scripted alerts without running AI detection on camera frames.
5. **Summary (`#/summary`)**: Ending the exam stops the camera and worker, records exact provenance (`live-detector`, `detector-waiting`, `detector-error`, `sample-run`, or `sample-report`), and presents the client-side summary, filterable timeline, local JSON export, and print view. Reports are not uploaded or submitted to any server.

---

## Privacy and Security

- **Explicit camera consent**: Camera access is only requested when the user clicks **Turn on camera** on the Camera Check page (`src/lib/useCamera.ts`).
- **Video-only, in-memory processing**: `getUserMedia` requests `{ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }`. Frames are converted to `ImageBitmap`, transferred to the local Web Worker, processed in memory, and immediately closed (`bitmap.close()`).
- **No recording, storage, or upload of video**: Camera video is never recorded (`MediaRecorder` is not used), never saved to disk or `localStorage`, and never uploaded to any server. All camera tracks are stopped on unmount, navigation away from monitoring, reset, or exam end.
- **Browser caching & external requests**:
  - Static model files (`/mediapipe/models/*`) are cached locally in the browser's Cache API (`examguard-vision-assets-v1`) to speed up subsequent initializations.
  - `index.html` loads `Bricolage Grotesque` and `Figtree` fonts from `https://fonts.googleapis.com` / `https://fonts.gstatic.com`.
  - Candidate details and session events remain in React state for the current tab only and are exported only if the user clicks **Download log** (generating a local JSON file).
- **Scope of guarantees**: ExamGuard is a client-side prototype; it does not prevent screen capture, OS-level tampering, or external device usage outside camera view, and it does not perform biometric identity verification.

---

## Technology Stack

| Technology | Version / Role | Purpose in ExamGuard |
|---|---|---|
| **React** | `^18.3.1` | Component UI, route views, and session state (`src/lib/session.tsx`) |
| **TypeScript** | `^5.6.3` | Strict static typing across UI, worker messages, and tracking |
| **Vite** | `^5.4.10` | Fast dev server, ES module worker bundling, and production builds |
| **Tailwind CSS** | `^3.4.14` | Utility-first responsive styling, custom palette, and print styles |
| **@mediapipe/tasks-vision** | `0.10.35` | Browser-local `FaceLandmarker`, `HandLandmarker`, and `ObjectDetector` |
| **lucide-react** | `^0.456.0` | UI icons |
| **Web Workers & `ImageBitmap`** | Browser API | Off-main-thread inference and zero-copy bitmap transfer |
| **Cache API** | Browser API | Local caching of self-hosted `.task` and `.tflite` model buffers |

---

## Architecture

### Directory Structure

```text
examguard/
├── index.html                      # Entry HTML, favicon, and font links
├── package.json                    # Scripts and dependencies
├── tailwind.config.js              # Theme colors, fonts, animations
├── tsconfig.json                   # TypeScript configuration
├── vite.config.ts                  # Vite React plugin configuration
├── public/
│   ├── logo.jpg                    # ExamGuard header logo & favicon
│   └── mediapipe/
│       ├── LICENSE                 # Apache License 2.0
│       ├── NOTICE.txt              # Third-party model/WASM notices & SHA-256 hashes
│       ├── models/
│       │   ├── blaze_face_short_range.tflite
│       │   ├── efficientdet_lite0.tflite
│       │   ├── face_landmarker.task
│       │   └── hand_landmarker.task
│       └── wasm/
│           ├── vision_wasm_module_internal.js
│           └── vision_wasm_module_internal.wasm
├── src/
│   ├── App.tsx                     # Hash-based route guards & lazy page loading
│   ├── main.tsx                    # React root mount
│   ├── index.css                   # Tailwind directives & print rules
│   ├── types.ts                    # Candidate, EventKind, SessionSummary types
│   ├── components/
│   │   ├── Indicators.tsx          # FaceStatus, HeadPose, VisualTrackingCard, DiagnosticsPanel
│   │   ├── OverlayLayer.tsx        # Mirrored SVG overlays for faces, hands, and objects
│   │   ├── Shell.tsx               # Page layout, header logo, privacy footer
│   │   ├── Timeline.tsx            # Event timeline & SessionStrip
│   │   ├── Viewfinder.tsx          # Video element, framing guide, overlay host
│   │   ├── eventMeta.tsx           # Event labels, severities, icons
│   │   └── ui.tsx                  # Button, Badge, Logo, Field, Steps
│   ├── data/
│   │   └── mock.ts                 # Scripted 240s sampleFrame & sampleSummary
│   ├── lib/
│   │   ├── detector.ts             # MediaPipeVisionDetector (capture, resize, worker bridge)
│   │   ├── format.ts               # mmss & duration formatters
│   │   ├── poseAndGaze.ts          # Head pose matrix math & iris gaze estimation
│   │   ├── session.tsx             # SessionProvider context & route navigation
│   │   ├── tracking.ts             # FaceTracker & ObjectTracker (IoU + distance matching)
│   │   └── useCamera.ts            # getUserMedia lifecycle & error mapping
│   ├── pages/
│   │   ├── Welcome.tsx             # Landing page
│   │   ├── Setup.tsx               # Candidate name (required) & student ID (optional)
│   │   ├── CameraCheck.tsx         # Camera permission, framing check, worker preload
│   │   ├── Monitor.tsx             # Live & Sample monitoring dashboard
│   │   └── Summary.tsx             # Session report, timeline filter, JSON export, print
│   └── workers/
│       └── vision.worker.ts        # Model caching, initialization, adaptive inference loop
└── tests/
    ├── pipeline.test.tsx           # Unit & React SSR tests
    └── worker.e2e.mjs              # Headless Chromium real-model worker benchmark
```

### Data Flow

```mermaid
flowchart TD
    Cam["getUserMedia (Video Only, 1280x720)"] --> Video["HTMLVideoElement (Viewfinder)"]
    Video -->|"rVFC / rAF + createImageBitmap (512/416px)"| Det["MediaPipeVisionDetector (Main Thread)"]
    Det -->|"Transferable ImageBitmap"| Worker["vision.worker.ts (Web Worker)"]
    Cache["Browser Cache API (examguard-vision-assets-v1)"] -->|"Cached .task / .tflite"| Worker
    Worker --> Face["FaceLandmarker (Every Frame)"]
    Worker --> Hand["HandLandmarker (Adaptive Interval)"]
    Worker --> Obj["ObjectDetector (Adaptive Interval)"]
    Face --> FT["FaceTracker + poseAndGaze.ts"]
    Obj --> OT["ObjectTracker (2-hit confirmation)"]
    FT --> Res["VisionFrame Result"]
    Hand --> Res
    OT --> Res
    Res -->|"Full FPS"| Overlay["OverlayLayer (Mirrored SVG)"]
    Res -->|"Throttled ~4 Hz + Event Changes"| Monitor["Monitor.tsx (Timeline, Alerts, DiagnosticsPanel)"]
    Monitor -->|"End Exam"| Summary["Summary.tsx (Report, JSON Export, Print)"]
```

---

## Detection Capabilities and Limitations

### Implemented Detector Capabilities

| Subsystem | Model | Configuration & Scope |
|---|---|---|
| **Face** | `face_landmarker.task` | Up to 4 faces (`numFaces: 4`), 478 landmarks, transformation matrix, CPU delegate |
| **Hands** | `hand_landmarker.task` | Up to 2 hands (`numHands: 2`), 21 landmarks, mirrored Left/Right classification |
| **Objects** | `efficientdet_lite0.tflite` | COCO int8 allowlist: `cell phone` (0.30, flagged), `laptop` (0.35), `tv` (0.40), `book` (0.35), `keyboard` (0.42), `mouse` (0.45), `remote` (0.42) |

### Important Limitations

- **Unsupported object classes**: `efficientdet_lite0.tflite` uses standard COCO labels and does **not** include dedicated classes for **tablets** or **printed papers / loose notes**. Tablets may occasionally be misclassified as `cell phone`, `book`, or `tv`, while loose sheets of paper are not natively detected.
- **Approximate gaze & head pose**: Monocular webcam iris-offset gaze estimation is uncalibrated and sensitive to lighting, glasses, and head angle. Head-pose thresholds (`±25°` yaw, `±20°` pitch) can trigger on ordinary posture shifts.
- **No identity verification**: Face detection counts faces and assigns session-local tracking IDs (`Person 1`–`Person 4`); it does **not** perform facial recognition or verify who is sitting the exam.
- **Observations, not proof**: Detected events and objects are observations for human review—never proof of academic misconduct.
- **Tested vs. unverified accuracy**: Automated tests verify tracking logic, math, rendering, model loading, and inference latency on synthetic frames. Real-world detection recall/precision across multi-person scenes, lighting conditions, and physical objects requires live-camera evaluation.

---

## Installation and Local Development

### Prerequisites

- **Node.js** (v18+ recommended) and **npm**
- A modern browser with Web Worker, `ImageBitmap`, and `getUserMedia` support (e.g., Chromium/Chrome)
- For `npm run test:e2e`: a local `chromium`, `chromium-browser`, or `google-chrome` binary in `PATH`

### Commands

```bash
# 1. Clone the repository
git clone https://github.com/usamaawol/ExamGuard.git
cd ExamGuard

# 2. Install dependencies
npm install

# 3. Start the development server
npm run dev

# 4. Type-check and build for production
npm run build

# 5. Preview the production build locally
npm run preview
```

### Self-Hosted Model and WASM Assets

All required MediaPipe runtime and model files are already committed under `public/mediapipe/` (`wasm/` and `models/`). No external model CDN requests are made at runtime.

---

## Testing and Verification

| Command | Script | What It Verifies |
|---|---|---|
| `npm run build` | `tsc --noEmit && vite build` | TypeScript compilation and Vite production bundle |
| `npm run test:unit` | `esbuild ... && node ...` | Pose/gaze math, `OverlayLayer` & `DiagnosticsPanel` SSR output, `FaceTracker` & `ObjectTracker` stability, worker initialization gating |
| `npm run test:e2e` | `node tests/worker.e2e.mjs` | Loads built `dist/` worker, WASM, and all 3 real MediaPipe models in headless Chromium; measures startup time, throughput FPS, and per-detector latency on synthetic `640×360` frames |
| `npm test` | `npm run test:unit && npm run test:e2e` | Runs unit tests followed by the worker E2E benchmark (requires `npm run build` first) |

> **Note:** `worker.e2e.mjs` benchmarks real MediaPipe WASM/model execution on synthetic blank canvas frames. It verifies runtime health and latency, not real-world face/hand/object detection accuracy.

---

## Deployment

ExamGuard builds to a static single-page application in `dist/` (including `public/mediapipe/` assets). It can be deployed directly on **Vercel** using the default Vite framework preset:

- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Live Demo:** https://examguard-beryl.vercel.app/

---

## Known Limitations and Future Improvements

- **Frontend-only architecture:** The current MVP has no backend, database, authentication, or centralized session management; all state lives in the browser tab and resets on refresh.
- **COCO object coverage:** Adding tablet or loose-paper detection would require bundling a custom-trained lightweight model rather than standard COCO EfficientDet-Lite0.
- **CPU-only inference budget:** Running `FaceLandmarker` (up to 4 faces), `HandLandmarker`, and `ObjectDetector` simultaneously on CPU-only laptops trades object scan frequency (`~5 Hz`) to keep face tracking responsive.
- **Future client-side improvements:** Physical multi-person accuracy benchmarking, optional offline-bundled fonts (removing the Google Fonts link), and configurable detector sensitivity presets.

---

## Future Development: Backend Integration

> **Note:** All items in this section are **planned future enhancements**, not implemented features. The current MVP is strictly frontend-only.

A future version of ExamGuard is planned to introduce optional backend integration for institutional deployments, including:

- **Secure user authentication and authorization** for students, invigilators, and administrators.
- **Institution, administrator, and invigilator dashboards** for reviewing flagged sessions and provenance metadata.
- **Centralized exam and session management** (configuring exam windows, candidate rosters, and session lifecycles).
- **Secure storage of session reports** so summary logs can be persisted and audited rather than downloaded manually as local JSON files.
- **Role-based access control (RBAC)** to restrict report access to authorized reviewers.
- **Institutional reporting and analytics** across courses and exam sessions.
- **Privacy, security, and data-retention controls** (encryption in transit/at rest, explicit retention schedules, and audit logging) aligned with the project's local-first, no-raw-video-recording principles.

---

## Responsible Use

ExamGuard is designed around transparency, explicit consent, and human-in-the-loop review:

- Always inform students clearly before enabling camera monitoring and explain that video is processed locally without recording.
- Treat all flags (`face-absent`, `multiple-faces`, `head-turn`, `object-detected`) strictly as review prompts, never as automated proof of misconduct.
- Account for accessibility, lighting, camera placement, and ordinary environmental factors (e.g., someone walking behind a doorway or looking down at scratch paper) before drawing any conclusions.

---

## License and Third-Party Notices

- **Project license:** No root `LICENSE` file is currently included in this repository.
- **Third-party MediaPipe assets:** Bundled `@mediapipe/tasks-vision` WASM files and TFLite/Task models under `public/mediapipe/` are licensed under the **Apache License 2.0**. See [`public/mediapipe/LICENSE`](public/mediapipe/LICENSE) and [`public/mediapipe/NOTICE.txt`](public/mediapipe/NOTICE.txt) for exact model sources and SHA-256 checksums.

---

## Author

**Usama Awol**
- GitHub: https://github.com/usamaawol
- Portfolio: https://usamaawol.pro.et
