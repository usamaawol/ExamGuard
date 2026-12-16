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
  type ObjectCategory,
  type ObjectDetection,
  type VisionDiagnostics,
  type VisionFrame
} from '../lib/detector'
import { estimateGaze, extractHeadPose } from '../lib/poseAndGaze'
import { FaceTracker, ObjectTracker } from '../lib/tracking'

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
let lastHandInferenceTick = 0
let lastObjectInferenceTick = 0
let lastHandInferenceAtMs = 0
let lastObjectInferenceAtMs = 0
let cachedHands: HandDetection[] = []
let cachedHandsAt = 0
let cachedObjects: ObjectDetection[] = []
let cachedObjectsAt = 0
let rollingMs = 0
let lastFrameTimestampMs = 0
let rollingFps = 0
let initializationStartedAt = 0

let diagnostics: VisionDiagnostics = {
  face: { status: 'idle', lastInferenceMs: null, error: null },
  hands: { status: 'idle', lastInferenceMs: null, error: null },
  objects: { status: 'idle', lastInferenceMs: null, error: null },
  initializationMs: 0,
  loadingStage: 'Idle'
}

const ASSET_CACHE_NAME = 'examguard-vision-assets-v1'
const FACE_TRACK_TTL_MS = 1800
const OBJECT_TRACK_TTL_MS = 2000
const HAND_CACHE_TTL_MS = 900
const OBJECT_CACHE_TTL_MS = 1400
const OBJECT_MIN_SCORE = 0.30
const OBJECT_CONFIRM_HITS = 2
const HAND_CONNECTIONS: Array<[number, number]> = HandLandmarker.HAND_CONNECTIONS.map(c => [c.start, c.end])
const FACE_OVAL_INDICES = Array.from(new Set(FaceLandmarker.FACE_LANDMARKS_FACE_OVAL.flatMap(c => [c.start, c.end])))
const EYE_OUTLINE_INDICES = [33, 133, 159, 145, 362, 263, 386, 374]

interface ObjectRule {
  threshold: number
  category: ObjectCategory
  flagged: boolean
}

// Inspected directly from efficientdet_lite0.tflite embedded COCO labels.txt.
// Note: COCO does not include dedicated 'tablet' or 'paper/notes' classes.
const OBJECT_RULES: Record<string, ObjectRule> = {
  'cell phone': { threshold: 0.30, category: 'prohibited', flagged: true },
  laptop: { threshold: 0.35, category: 'device', flagged: false },
  tv: { threshold: 0.40, category: 'device', flagged: false },
  book: { threshold: 0.35, category: 'material', flagged: false },
  keyboard: { threshold: 0.42, category: 'peripheral', flagged: false },
  mouse: { threshold: 0.45, category: 'peripheral', flagged: false },
  remote: { threshold: 0.42, category: 'peripheral', flagged: false }
}
const ALLOWED_OBJECTS = Object.keys(OBJECT_RULES)
const faceTracker = new FaceTracker(FACE_TRACK_TTL_MS)
const objectTracker = new ObjectTracker(OBJECT_TRACK_TTL_MS, OBJECT_CONFIRM_HITS)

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
    objects: { ...diagnostics.objects },
    initializationMs: Math.round(performance.now() - initializationStartedAt),
    loadingStage: diagnostics.loadingStage
  }
}

async function loadModelAsset(path: string): Promise<Uint8Array> {
  const url = new URL(path, self.location.origin).href
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(ASSET_CACHE_NAME)
      const cached = await cache.match(url)
      if (cached && cached.ok) {
        return new Uint8Array(await cached.arrayBuffer())
      }
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Could not load local model asset (${response.status}): ${path}`)
      await cache.put(url, response.clone())
      return new Uint8Array(await response.arrayBuffer())
    } catch {
      // Fall through to direct fetch if Cache API is blocked or fails
    }
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load local model asset (${response.status}): ${path}`)
  return new Uint8Array(await response.arrayBuffer())
}

function loadModelAssetResult(path: string) {
  return loadModelAsset(path).then(
    value => ({ value, error: null }),
    error => ({ value: null, error: error instanceof Error ? error : new Error(String(error)) })
  )
}

function updateObjectTracks(detections: Array<Omit<ObjectDetection, 'id' | 'confirmed' | 'flagged'>>, timestampMs: number): ObjectDetection[] {
  return objectTracker.update(detections, timestampMs).map(detection => {
    const rule = OBJECT_RULES[detection.label]
    return {
      ...detection,
      category: rule?.category,
      flagged: Boolean(rule?.flagged)
        && detection.score >= (rule?.threshold ?? OBJECT_MIN_SCORE)
        && detection.confirmed
    }
  })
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
    const enabled = {
      face: message.enabled?.face ?? true,
      hands: message.enabled?.hands ?? true,
      objects: message.enabled?.objects ?? true
    }
    closed = false
    tickCount = 0
    lastHandInferenceTick = 0
    lastObjectInferenceTick = 0
    lastHandInferenceAtMs = 0
    lastObjectInferenceAtMs = 0
    cachedHands = []
    cachedObjects = []
    cachedHandsAt = 0
    cachedObjectsAt = 0
    rollingMs = 0
    faceTracker.reset()
    objectTracker.reset()
    lastFrameTimestampMs = 0
    rollingFps = 0
    initializationStartedAt = performance.now()
    diagnostics = {
      face: { status: 'loading', lastInferenceMs: null, error: null },
      hands: { status: 'loading', lastInferenceMs: null, error: null },
      objects: { status: 'loading', lastInferenceMs: null, error: null },
      initializationMs: 0,
      loadingStage: 'Loading local WASM runtime and cached models…'
    }
    scope.postMessage({ type: 'diagnostics', diagnostics: cloneDiagnostics() })

    const faceModelBufferPromise = loadModelAssetResult('/mediapipe/models/face_landmarker.task')
    const handModelBufferPromise = loadModelAssetResult('/mediapipe/models/hand_landmarker.task')
    const objectModelBufferPromise = loadModelAssetResult('/mediapipe/models/efficientdet_lite0.tflite')
    let baseFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
    try {
      baseFileset = await FilesetResolver.forVisionTasks(
        new URL('/mediapipe/wasm', self.location.origin).href,
        true
      )
      if (closed) return
    } catch (error) {
      closeAll()
      scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      return
    }

    const filesetForTask = (task: string) => ({
      ...baseFileset,
      wasmLoaderPath: `${baseFileset.wasmLoaderPath}?task=${task}`
    })

    diagnostics.loadingStage = 'Initializing face detector (1/3)…'
    scope.postMessage({ type: 'diagnostics', diagnostics: cloneDiagnostics() })

    let faceModelBuffer: Uint8Array | null = null
    const faceModelResult = await faceModelBufferPromise
    if (faceModelResult.error) {
      diagnostics.face = {
        status: 'error',
        lastInferenceMs: null,
        error: faceModelResult.error.message
      }
    } else {
      faceModelBuffer = faceModelResult.value
    }
    if (closed) { closeAll(); return }

    if (enabled.face && faceModelBuffer) {
      try {
        faceLandmarker = await FaceLandmarker.createFromOptions(filesetForTask('face'), {
          baseOptions: {
            modelAssetBuffer: faceModelBuffer,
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
        diagnostics.face = {
          status: 'error',
          lastInferenceMs: null,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    } else if (!enabled.face) {
      diagnostics.face = { status: 'idle', lastInferenceMs: null, error: null }
    }

    diagnostics.loadingStage = 'Initializing hand detector (2/3)…'
    scope.postMessage({ type: 'ready', diagnostics: cloneDiagnostics() })

    if (enabled.hands) {
      try {
        const { value: handModelBuffer, error } = await handModelBufferPromise
        if (error || !handModelBuffer) throw error ?? new Error('The local hand model was empty.')
        if (closed) { closeAll(); return }
        handLandmarker = await HandLandmarker.createFromOptions(filesetForTask('hands'), {
          baseOptions: {
            modelAssetBuffer: handModelBuffer,
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.25,
          minHandPresenceConfidence: 0.25,
          minTrackingConfidence: 0.25
        })
        if (closed) { closeAll(); return }
        diagnostics.hands = { status: 'ready', lastInferenceMs: null, error: null }
      } catch (err) {
        diagnostics.hands = {
          status: 'error',
          lastInferenceMs: null,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    } else {
      diagnostics.hands = { status: 'idle', lastInferenceMs: null, error: null }
    }
    diagnostics.loadingStage = 'Initializing object detector (3/3)…'
    scope.postMessage({ type: 'diagnostics', diagnostics: cloneDiagnostics() })

    if (enabled.objects) {
      try {
        const { value: objectModelBuffer, error } = await objectModelBufferPromise
        if (error || !objectModelBuffer) throw error ?? new Error('The local object model was empty.')
        if (closed) { closeAll(); return }
        objectDetector = await ObjectDetector.createFromOptions(filesetForTask('objects'), {
          baseOptions: {
            modelAssetBuffer: objectModelBuffer,
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          maxResults: 8,
          scoreThreshold: OBJECT_MIN_SCORE,
          categoryAllowlist: ALLOWED_OBJECTS
        })
        if (closed) { closeAll(); return }
        diagnostics.objects = { status: 'ready', lastInferenceMs: null, error: null }
      } catch (err) {
        diagnostics.objects = {
          status: 'error',
          lastInferenceMs: null,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    } else {
      diagnostics.objects = { status: 'idle', lastInferenceMs: null, error: null }
    }
    diagnostics.loadingStage = 'All detectors ready'
    scope.postMessage({ type: 'diagnostics', diagnostics: cloneDiagnostics() })
    return
  }

  if (message.type === 'frame') {
    const { bitmap, timestampMs, generation } = message
    const frameStartMs = performance.now()
    try {
      if (closed) return
      tickCount += 1
      const width = bitmap.width
      const height = bitmap.height
      let faces: FaceDetection[] = []
      let personChanges: VisionFrame['personChanges'] = []

      if (faceLandmarker) {
        const faceStart = performance.now()
        try {
          const faceResult = faceLandmarker.detectForVideo(bitmap, timestampMs)
          const boxes = faceResult.faceLandmarks.map(landmarks => computeFaceBox(landmarks, width, height))
          const tracked = faceTracker.update(boxes, timestampMs, width)
          personChanges = tracked.changes

          faces = faceResult.faceLandmarks.map((landmarks, idx) => {
            const box = boxes[idx]!
            const matrix = faceResult.facialTransformationMatrixes?.[idx]?.data
            const pose = matrix ? extractHeadPose(matrix, YAW_LIMIT, PITCH_LIMIT) : null
            const gaze = estimateGaze(landmarks, width, height)
            const nose = landmarks[1] ?? landmarks[4] ?? { x: 0.5, y: 0.5 }
            return {
              id: tracked.ids[idx]!,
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
          diagnostics.face = {
            status: 'ready',
            lastInferenceMs: Math.round(performance.now() - faceStart),
            lastInferenceAtMs: timestampMs,
            error: null
          }
        } catch (err) {
          diagnostics.face = {
            status: 'error',
            lastInferenceMs: Math.round(performance.now() - faceStart),
            lastInferenceAtMs: timestampMs,
            error: err instanceof Error ? err.message : String(err)
          }
        }
      }

      const highLoad = rollingMs > 75
      const criticalLoad = rollingMs > 125
      const hasUnconfirmedObject = cachedObjects.some(o => !o.confirmed)
      const hasTrackedObject = cachedObjects.length > 0

      // Adaptive tick + time intervals:
      // - Face runs every frame.
      // - Hands run every 2-4 ticks (>= 100-220ms).
      // - Objects run every 3-7 ticks (>= 220-500ms), accelerating when confirming a new detection.
      const handStride = criticalLoad ? 4 : highLoad ? 3 : 2
      const handIntervalMs = criticalLoad ? 220 : highLoad ? 150 : cachedHands.length > 0 ? 90 : 120
      const objectStride = criticalLoad ? 7 : highLoad ? 5 : hasUnconfirmedObject ? 2 : hasTrackedObject ? 3 : 4
      const objectIntervalMs = criticalLoad ? 500 : highLoad ? 360 : hasUnconfirmedObject ? 150 : hasTrackedObject ? 220 : 280

      const objectDue = Boolean(
        objectDetector
        && (lastObjectInferenceAtMs === 0
          || (tickCount - lastObjectInferenceTick >= objectStride && timestampMs - lastObjectInferenceAtMs >= objectIntervalMs))
      )
      const handDue = Boolean(
        handLandmarker
        && !objectDue
        && (lastHandInferenceAtMs === 0
          || (tickCount - lastHandInferenceTick >= handStride && timestampMs - lastHandInferenceAtMs >= handIntervalMs))
      )

      if (objectDue && objectDetector) {
        lastObjectInferenceTick = tickCount
        lastObjectInferenceAtMs = timestampMs
        const objStart = performance.now()
        try {
          const objResult = objectDetector.detectForVideo(bitmap, timestampMs)
          const frameArea = width * height
          const detections = objResult.detections.flatMap(det => {
            const box = det.boundingBox
            const cat = det.categories[0]
            if (!box || !cat) return []
            const label = cat.categoryName.toLowerCase()
            const rule = OBJECT_RULES[label]
            if (!rule || cat.score < rule.threshold) return []
            const left = Math.max(0, Math.min(width, box.originX))
            const top = Math.max(0, Math.min(height, box.originY))
            const right = Math.max(left, Math.min(width, box.originX + box.width))
            const bottom = Math.max(top, Math.min(height, box.originY + box.height))
            const w = right - left
            const h = bottom - top
            // Reject tiny noise boxes and near-full-frame background false positives
            if (w < 14 || h < 14 || w * h > frameArea * 0.88) return []
            return [{
              label,
              score: cat.score,
              box: { x: left, y: top, width: w, height: h },
              center: { x: left + w / 2, y: top + h / 2 }
            }]
          })
          cachedObjects = updateObjectTracks(detections, timestampMs)
          cachedObjectsAt = timestampMs
          diagnostics.objects = {
            status: 'ready',
            lastInferenceMs: Math.round(performance.now() - objStart),
            lastInferenceAtMs: timestampMs,
            error: null
          }
        } catch (err) {
          cachedObjects = []
          diagnostics.objects = {
            status: 'error',
            lastInferenceMs: Math.round(performance.now() - objStart),
            lastInferenceAtMs: timestampMs,
            error: err instanceof Error ? err.message : String(err)
          }
        }
      } else if (objectDetector && timestampMs - cachedObjectsAt > OBJECT_CACHE_TTL_MS) {
        cachedObjects = []
      } else if (cachedObjects.some(obj => obj.isNew)) {
        // Clear one-shot isNew flag without allocating when no object is new
        cachedObjects = cachedObjects.map(obj => (obj.isNew ? { ...obj, isNew: false } : obj))
      }

      if (handDue && handLandmarker) {
        lastHandInferenceTick = tickCount
        lastHandInferenceAtMs = timestampMs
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
            lastInferenceAtMs: timestampMs,
            error: null
          }
        } catch (err) {
          cachedHands = []
          diagnostics.hands = {
            status: 'error',
            lastInferenceMs: Math.round(performance.now() - handStart),
            lastInferenceAtMs: timestampMs,
            error: err instanceof Error ? err.message : String(err)
          }
        }
      } else if (handLandmarker && timestampMs - cachedHandsAt > HAND_CACHE_TTL_MS) {
        cachedHands = []
      }
      if (tickCount > 1 && timestampMs > lastFrameTimestampMs) {
        const currentFps = 1000 / (timestampMs - lastFrameTimestampMs)
        rollingFps = rollingFps === 0 ? currentFps : rollingFps * 0.8 + currentFps * 0.2
      }
      lastFrameTimestampMs = timestampMs

      const inferenceMs = Math.round(performance.now() - frameStartMs)
      rollingMs = rollingMs === 0 ? inferenceMs : rollingMs * 0.8 + inferenceMs * 0.2

      scope.postMessage({
        type: 'result',
        generation,
        frame: {
          faces,
          hands: cachedHands,
          objects: cachedObjects,
          personChanges,
          frameWidth: width,
          frameHeight: height,
          timestampMs,
          fps: Math.round(rollingFps * 10) / 10,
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
