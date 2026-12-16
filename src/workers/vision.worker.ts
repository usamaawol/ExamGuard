import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  ObjectDetector,
  type NormalizedLandmark
} from '@mediapipe/tasks-vision'
import {
  PITCH_LIMIT,
  YAW_LIMIT,
  type DetectorWorkerRequest,
  type DetectorWorkerResponse,
  type FaceDetection,
  type HandDetection,
  type ObjectDetection,
  type VisionDiagnostics
} from '../lib/detector'
import { estimateGaze, extractHeadPose } from '../lib/poseAndGaze'

interface VisionWorkerScope {
  postMessage(message: DetectorWorkerResponse): void
  addEventListener(type: 'message', listener: (event: MessageEvent<DetectorWorkerRequest>) => void): void
}

const scope = self as unknown as VisionWorkerScope

let faceLandmarker: FaceLandmarker | null = null
let handLandmarker: HandLandmarker | null = null
let objectDetector: ObjectDetector | null = null
let closed = false

let tickCount = 0
let cachedHands: HandDetection[] = []
let cachedHandsAt = 0
let cachedObjects: ObjectDetection[] = []
let cachedObjectsAt = 0
let rollingMs = 0
let prevFaceCenters: Array<{ id: number; cx: number; cy: number }> = []
let nextFaceId = 0

let diagnostics: VisionDiagnostics = {
  face: { status: 'idle', lastInferenceMs: null, error: null },
  hands: { status: 'idle', lastInferenceMs: null, error: null },
  objects: { status: 'idle', lastInferenceMs: null, error: null }
}

const STALE_CACHE_MS = 1500
const HAND_CONNECTIONS: Array<[number, number]> = HandLandmarker.HAND_CONNECTIONS.map(c => [c.start, c.end])
const FACE_OVAL_INDICES = Array.from(new Set(FaceLandmarker.FACE_LANDMARKS_FACE_OVAL.flatMap(c => [c.start, c.end])))
const EYE_OUTLINE_INDICES = [33, 133, 159, 145, 362, 263, 386, 374]
const FLAGGED_OBJECTS = new Set(['cell phone'])
const ALLOWED_OBJECTS = ['cell phone', 'book', 'laptop']

function computeFaceBox(landmarks: NormalizedLandmark[], width: number, height: number) {
  let minX = width
  let minY = height
  let maxX = 0
  let maxY = 0
  for (const lm of landmarks) {
    const px = lm.x * width
    const py = lm.y * height
    if (px < minX) minX = px
    if (py < minY) minY = py
    if (px > maxX) maxX = px
    if (py > maxY) maxY = py
  }
  const padX = (maxX - minX) * 0.06
  const padY = (maxY - minY) * 0.08
  const left = Math.max(0, minX - padX)
  const top = Math.max(0, minY - padY)
  const right = Math.min(width, maxX + padX)
  const bottom = Math.min(height, maxY + padY)
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    confidence: 1
  }
}

function closeAll() {
  faceLandmarker?.close()
  handLandmarker?.close()
  objectDetector?.close()
  faceLandmarker = null
  handLandmarker = null
  objectDetector = null
}

function cloneDiagnostics(): VisionDiagnostics {
  return {
    face: { ...diagnostics.face },
    hands: { ...diagnostics.hands },
    objects: { ...diagnostics.objects }
  }
}

scope.addEventListener('message', async event => {
  const message = event.data

  if (message.type === 'close') {
    closed = true
    closeAll()
    scope.postMessage({ type: 'closed' })
    return
  }

  if (message.type === 'initialize') {
    closed = false
    tickCount = 0
    cachedHands = []
    cachedObjects = []
    cachedHandsAt = 0
    cachedObjectsAt = 0
    rollingMs = 0
    prevFaceCenters = []
    nextFaceId = 0
    diagnostics = {
      face: { status: 'loading', lastInferenceMs: null, error: null },
      hands: { status: 'loading', lastInferenceMs: null, error: null },
      objects: { status: 'loading', lastInferenceMs: null, error: null }
    }

    try {
      const baseFileset = await FilesetResolver.forVisionTasks(
        new URL('/mediapipe/wasm', self.location.origin).href,
        true
      )
      if (closed) return

      // Module workers cache ES module imports by URL, and MediaPipe clears self.ModuleFactory
      // after each task initializes. Distinct query params on wasmLoaderPath ensure each task
      // re-executes the loader while sharing the cached .wasm binary.
      const filesetForTask = (task: string) => ({
        ...baseFileset,
        wasmLoaderPath: `${baseFileset.wasmLoaderPath}?task=${task}`
      })

      try {
        faceLandmarker = await FaceLandmarker.createFromOptions(filesetForTask('face'), {
          baseOptions: {
            modelAssetPath: new URL('/mediapipe/models/face_landmarker.task', self.location.origin).href,
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          numFaces: 4,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputFacialTransformationMatrixes: true,
          outputFaceBlendshapes: false
        })
        if (closed) { closeAll(); return }
        diagnostics.face = { status: 'ready', lastInferenceMs: null, error: null }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        diagnostics.face = { status: 'error', lastInferenceMs: null, error: msg }
        throw err
      }

      try {
        handLandmarker = await HandLandmarker.createFromOptions(filesetForTask('hands'), {
          baseOptions: {
            modelAssetPath: new URL('/mediapipe/models/hand_landmarker.task', self.location.origin).href,
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.35,
          minHandPresenceConfidence: 0.35,
          minTrackingConfidence: 0.35
        })
        if (closed) { closeAll(); return }
        diagnostics.hands = { status: 'ready', lastInferenceMs: null, error: null }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        diagnostics.hands = { status: 'error', lastInferenceMs: null, error: msg }
      }

      try {
        objectDetector = await ObjectDetector.createFromOptions(filesetForTask('objects'), {
          baseOptions: {
            modelAssetPath: new URL('/mediapipe/models/efficientdet_lite0.tflite', self.location.origin).href,
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          maxResults: 8,
          scoreThreshold: 0.3,
          categoryAllowlist: ALLOWED_OBJECTS
        })
        if (closed) { closeAll(); return }
        diagnostics.objects = { status: 'ready', lastInferenceMs: null, error: null }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        diagnostics.objects = { status: 'error', lastInferenceMs: null, error: msg }
      }

      scope.postMessage({ type: 'ready', diagnostics: cloneDiagnostics() })
    } catch (error) {
      closeAll()
      scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (message.type === 'frame') {
    const { bitmap, timestampMs } = message
    const frameStartMs = performance.now()
    try {
      if (!faceLandmarker || closed) return
      tickCount += 1
      const width = bitmap.width
      const height = bitmap.height

      // 1. Face landmarks, iris/gaze, and head pose (every frame)
      let faces: FaceDetection[] = []
      const faceStart = performance.now()
      try {
        const faceResult = faceLandmarker.detectForVideo(bitmap, timestampMs)
        const usedPrevIds = new Set<number>()
        const maxMatchDist = width * 0.25
        const nextCenters: Array<{ id: number; cx: number; cy: number }> = []

        faces = faceResult.faceLandmarks.map((landmarks, idx) => {
          const box = computeFaceBox(landmarks, width, height)
          const cx = box.x + box.width / 2
          const cy = box.y + box.height / 2

          // Match to nearest previous face center so multi-person IDs/colors stay stable
          let matchedId: number | null = null
          let bestDist = maxMatchDist
          for (const prev of prevFaceCenters) {
            if (usedPrevIds.has(prev.id)) continue
            const dist = Math.hypot(cx - prev.cx, cy - prev.cy)
            if (dist < bestDist) {
              bestDist = dist
              matchedId = prev.id
            }
          }
          const id = matchedId ?? nextFaceId++
          usedPrevIds.add(id)
          nextCenters.push({ id, cx, cy })

          const matrix = faceResult.facialTransformationMatrixes?.[idx]?.data
          const pose = matrix ? extractHeadPose(matrix, YAW_LIMIT, PITCH_LIMIT) : null
          const gaze = estimateGaze(landmarks, width, height)
          const nose = landmarks[1] ?? landmarks[4] ?? { x: 0.5, y: 0.5 }
          return {
            id,
            box,
            noseTip: { x: nose.x * width, y: nose.y * height },
            eyePoints: EYE_OUTLINE_INDICES.map(i => {
              const lm = landmarks[i]
              return { x: (lm?.x ?? 0) * width, y: (lm?.y ?? 0) * height }
            }),
            ovalPoints: FACE_OVAL_INDICES.map(i => {
              const lm = landmarks[i]
              return { x: (lm?.x ?? 0) * width, y: (lm?.y ?? 0) * height }
            }),
            pose,
            gaze
          }
        })
        prevFaceCenters = nextCenters
        diagnostics.face = {
          status: 'ready',
          lastInferenceMs: Math.round(performance.now() - faceStart),
          error: null
        }
      } catch (err) {
        diagnostics.face = {
          status: 'error',
          lastInferenceMs: Math.round(performance.now() - faceStart),
          error: err instanceof Error ? err.message : String(err)
        }
        throw err
      }

      // Adaptive cadence only when rolling latency is genuinely high
      const highLoad = rollingMs > 150
      const handStride = highLoad ? 2 : 1
      const objectStride = highLoad ? 3 : 2

      // 2. Hand tracking (runs on frame 1 and every handStride frames)
      if (handLandmarker && (tickCount === 1 || tickCount % handStride === 0)) {
        const handStart = performance.now()
        try {
          const handResult = handLandmarker.detectForVideo(bitmap, timestampMs)
          cachedHands = handResult.landmarks.map((landmarks, idx) => {
            const cat = handResult.handedness?.[idx]?.[0]
            const rawLabel = cat?.categoryName
            // Selfie preview is mirrored (-scale-x-100), so MediaPipe's unmirrored Left/Right is flipped for the user
            const handedness: HandDetection['handedness'] =
              rawLabel === 'Left' ? 'Right' : rawLabel === 'Right' ? 'Left' : 'Unknown'
            const pts = landmarks.map(lm => ({ x: lm.x * width, y: lm.y * height }))
            return {
              id: idx,
              handedness,
              score: cat?.score ?? 0,
              landmarks: pts,
              connections: HAND_CONNECTIONS,
              wrist: pts[0] ?? { x: 0, y: 0 }
            }
          })
          cachedHandsAt = timestampMs
          diagnostics.hands = {
            status: 'ready',
            lastInferenceMs: Math.round(performance.now() - handStart),
            error: null
          }
        } catch (err) {
          cachedHands = []
          diagnostics.hands = {
            status: 'error',
            lastInferenceMs: Math.round(performance.now() - handStart),
            error: err instanceof Error ? err.message : String(err)
          }
        }
      } else if (handLandmarker && timestampMs - cachedHandsAt > STALE_CACHE_MS) {
        cachedHands = []
      }

      // 3. Object detection (runs on frame 1 and every objectStride frames)
      if (objectDetector && (tickCount === 1 || tickCount % objectStride === 0)) {
        const objStart = performance.now()
        try {
          const objResult = objectDetector.detectForVideo(bitmap, timestampMs)
          cachedObjects = objResult.detections.flatMap(det => {
            const box = det.boundingBox
            const cat = det.categories[0]
            if (!box || !cat) return []
            const label = cat.categoryName.toLowerCase()
            const left = Math.max(0, Math.min(width, box.originX))
            const top = Math.max(0, Math.min(height, box.originY))
            const right = Math.max(left, Math.min(width, box.originX + box.width))
            const bottom = Math.max(top, Math.min(height, box.originY + box.height))
            const w = right - left
            const h = bottom - top
            return [{
              label,
              score: cat.score,
              box: { x: left, y: top, width: w, height: h },
              center: { x: left + w / 2, y: top + h / 2 },
              flagged: FLAGGED_OBJECTS.has(label) && cat.score >= 0.38
            }]
          })
          cachedObjectsAt = timestampMs
          diagnostics.objects = {
            status: 'ready',
            lastInferenceMs: Math.round(performance.now() - objStart),
            error: null
          }
        } catch (err) {
          cachedObjects = []
          diagnostics.objects = {
            status: 'error',
            lastInferenceMs: Math.round(performance.now() - objStart),
            error: err instanceof Error ? err.message : String(err)
          }
        }
      } else if (objectDetector && timestampMs - cachedObjectsAt > STALE_CACHE_MS) {
        cachedObjects = []
      }

      const inferenceMs = Math.round(performance.now() - frameStartMs)
      rollingMs = rollingMs === 0 ? inferenceMs : rollingMs * 0.8 + inferenceMs * 0.2

      scope.postMessage({
        type: 'result',
        frame: {
          faces,
          hands: cachedHands,
          objects: cachedObjects,
          frameWidth: width,
          frameHeight: height,
          timestampMs,
          inferenceMs,
          diagnostics: cloneDiagnostics()
        }
      })
    } catch (error) {
      scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      bitmap.close()
    }
  }
})
