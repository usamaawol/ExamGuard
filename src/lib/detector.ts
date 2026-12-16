import type { GazeEstimate, HeadPoseEstimate, Point2D } from './poseAndGaze'

export interface SampleFrame {
  faceCount: number
  yaw: number
  pitch: number
}

export interface FaceBox {
  x: number
  y: number
  width: number
  height: number
  confidence: number
}

export interface FaceDetection {
  id: number
  box: FaceBox
  noseTip: Point2D
  eyePoints: Point2D[]
  ovalPoints: Point2D[]
  pose: HeadPoseEstimate | null
  gaze: GazeEstimate | null
}

export interface HandDetection {
  id: number
  handedness: 'Left' | 'Right' | 'Unknown'
  score: number
  landmarks: Point2D[]
  connections: Array<[number, number]>
  wrist: Point2D
}

export interface ObjectDetection {
  label: string
  score: number
  box: { x: number; y: number; width: number; height: number }
  center: Point2D
  /** Only prohibited items like mobile phones are flagged for review */
  flagged: boolean
}

export type SubsystemStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface SubsystemState {
  status: SubsystemStatus
  lastInferenceMs: number | null
  error: string | null
}

export interface VisionDiagnostics {
  face: SubsystemState
  hands: SubsystemState
  objects: SubsystemState
}

export interface VisionFrame {
  faces: FaceDetection[]
  hands: HandDetection[]
  objects: ObjectDetection[]
  frameWidth: number
  frameHeight: number
  timestampMs: number
  inferenceMs: number
  diagnostics: VisionDiagnostics
}

export type DetectorWorkerRequest =
  | { type: 'initialize' }
  | { type: 'frame'; bitmap: ImageBitmap; timestampMs: number }
  | { type: 'close' }

export type DetectorWorkerResponse =
  | { type: 'ready'; diagnostics: VisionDiagnostics }
  | { type: 'result'; frame: VisionFrame }
  | { type: 'error'; message: string }
  | { type: 'closed' }

type FrameHandler = (frame: VisionFrame) => void
type ErrorHandler = (error: Error) => void
type ReadyHandler = (diagnostics: VisionDiagnostics) => void

const MAX_INFERENCE_FPS = 10
const DEFAULT_INPUT_WIDTH = 640
const REDUCED_INPUT_WIDTH = 512
const HIGH_LATENCY_MS = 160

export const YAW_LIMIT = 25
export const PITCH_LIMIT = 20

export class MediaPipeVisionDetector {
  private worker: Worker | null = null
  private video: HTMLVideoElement | null = null
  private frameRequest = 0
  private generation = 0
  private running = false
  private inFlight = false
  private lastVideoTime = -1
  private lastTimestampMs = 0
  private lastSubmittedAt = 0
  private rollingInferenceMs = 0
  private onReady: ReadyHandler | null = null
  private onFrame: FrameHandler | null = null
  private onError: ErrorHandler | null = null

  start(video: HTMLVideoElement, onReady: ReadyHandler, onFrame: FrameHandler, onError: ErrorHandler) {
    this.stop()
    const generation = ++this.generation
    this.video = video
    this.onReady = onReady
    this.onFrame = onFrame
    this.onError = onError
    this.lastVideoTime = -1
    this.lastTimestampMs = 0
    this.lastSubmittedAt = 0
    this.rollingInferenceMs = 0

    try {
      const worker = new Worker(new URL('../workers/vision.worker.ts?v=3', import.meta.url), { type: 'module' })
      this.worker = worker
      worker.onmessage = event => this.handleMessage(generation, event.data as DetectorWorkerResponse)
      worker.onerror = event => {
        event.preventDefault()
        this.fail(generation, new Error(event.message || 'The vision detector worker failed.'))
      }
      worker.postMessage({ type: 'initialize' } satisfies DetectorWorkerRequest)
    } catch (error) {
      this.fail(generation, error instanceof Error ? error : new Error(String(error)))
    }
  }

  stop() {
    this.generation += 1
    this.running = false
    this.inFlight = false
    if (this.frameRequest) cancelAnimationFrame(this.frameRequest)
    this.frameRequest = 0
    this.video = null
    this.onReady = null
    this.onFrame = null
    this.onError = null

    const worker = this.worker
    this.worker = null
    if (worker) {
      worker.postMessage({ type: 'close' } satisfies DetectorWorkerRequest)
      worker.onmessage = null
      worker.onerror = null
      window.setTimeout(() => worker.terminate(), 250)
    }
  }

  private handleMessage(generation: number, message: DetectorWorkerResponse) {
    if (generation !== this.generation) return
    if (message.type === 'ready') {
      this.running = true
      this.onReady?.(message.diagnostics)
      this.pollFrame(generation)
    } else if (message.type === 'result') {
      this.inFlight = false
      this.rollingInferenceMs = this.rollingInferenceMs === 0
        ? message.frame.inferenceMs
        : this.rollingInferenceMs * 0.8 + message.frame.inferenceMs * 0.2
      this.onFrame?.(message.frame)
    } else if (message.type === 'error') {
      this.fail(generation, new Error(message.message))
    }
  }

  private pollFrame(generation: number) {
    if (!this.running || generation !== this.generation) return
    const video = this.video
    const worker = this.worker
    const now = performance.now()
    const hasFrame = video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      && video.videoWidth > 0 && video.videoHeight > 0
      && video.currentTime !== this.lastVideoTime
    const intervalMs = 1000 / MAX_INFERENCE_FPS

    if (video && worker && hasFrame && !this.inFlight && now - this.lastSubmittedAt >= intervalMs) {
      this.inFlight = true
      this.lastVideoTime = video.currentTime
      this.lastSubmittedAt = now
      const timestampMs = Math.max(now, this.lastTimestampMs + 1)
      this.lastTimestampMs = timestampMs
      const maxWidth = this.rollingInferenceMs > HIGH_LATENCY_MS ? REDUCED_INPUT_WIDTH : DEFAULT_INPUT_WIDTH
      const width = Math.min(video.videoWidth, maxWidth)
      const height = Math.max(1, Math.round(video.videoHeight * width / video.videoWidth))

      void createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' })
        .then(bitmap => {
          if (!this.running || generation !== this.generation || this.worker !== worker) {
            bitmap.close()
            this.inFlight = false
            return
          }
          worker.postMessage({ type: 'frame', bitmap, timestampMs } satisfies DetectorWorkerRequest, [bitmap])
        })
        .catch(error => this.fail(generation, error instanceof Error ? error : new Error(String(error))))
    }

    this.frameRequest = requestAnimationFrame(() => this.pollFrame(generation))
  }

  private fail(generation: number, error: Error) {
    if (generation !== this.generation) return
    const onError = this.onError
    this.stop()
    onError?.(error)
  }
}
