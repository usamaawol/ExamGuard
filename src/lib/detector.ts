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

export type ObjectCategory = 'prohibited' | 'device' | 'material' | 'peripheral'

export interface ObjectDetection {
  id: number
  label: string
  score: number
  box: { x: number; y: number; width: number; height: number }
  center: Point2D
  confirmed: boolean
  /** Only prohibited items like mobile phones are flagged for review */
  flagged: boolean
  isNew?: boolean
  firstSeenMs?: number
  durationMs?: number
  category?: ObjectCategory
}

export type SubsystemStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface PersonChange {
  type: 'entered' | 'left'
  id: number
}

export interface SubsystemState {
  status: SubsystemStatus
  lastInferenceMs: number | null
  lastInferenceAtMs?: number | null
  error: string | null
}

export interface VisionDiagnostics {
  face: SubsystemState
  hands: SubsystemState
  objects: SubsystemState
  initializationMs: number
  loadingStage?: string
}

export interface VisionFrame {
  faces: FaceDetection[]
  hands: HandDetection[]
  objects: ObjectDetection[]
  personChanges: PersonChange[]
  frameWidth: number
  frameHeight: number
  timestampMs: number
  fps: number
  inferenceMs: number
  diagnostics: VisionDiagnostics
}

export type DetectorWorkerRequest =
  | { type: 'initialize'; enabled?: { face?: boolean; hands?: boolean; objects?: boolean } }
  | { type: 'frame'; bitmap: ImageBitmap; timestampMs: number; generation: number }
  | { type: 'close' }

export type DetectorWorkerResponse =
  | { type: 'ready'; diagnostics: VisionDiagnostics }
  | { type: 'diagnostics'; diagnostics: VisionDiagnostics }
  | { type: 'result'; generation: number; frame: VisionFrame }
  | { type: 'error'; message: string }
  | { type: 'closed' }

type FrameHandler = (frame: VisionFrame) => void
type ErrorHandler = (error: Error) => void
type ReadyHandler = (diagnostics: VisionDiagnostics) => void

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number
  cancelVideoFrameCallback?: (id: number) => void
}

const MAX_INFERENCE_FPS = 24
const DEFAULT_INPUT_WIDTH = 512
const REDUCED_INPUT_WIDTH = 416

export const YAW_LIMIT = 25
export const PITCH_LIMIT = 20

export class MediaPipeVisionDetector {
  private worker: Worker | null = null
  private video: HTMLVideoElement | null = null
  private frameRequest = 0
  private frameRequestKind: 'raf' | 'rvfc' | null = null
  private generation = 0
  private running = false
  private inFlight = false
  private lastVideoTime = -1
  private lastTimestampMs = 0
  private lastSubmittedAt = 0
  private rollingInferenceMs = 0
  private lastResultAt = 0
  private rollingFps = 0
  private workerReady = false
  private initializing = false
  private workerDiagnostics: VisionDiagnostics | null = null
  private onReady: ReadyHandler | null = null
  private onFrame: FrameHandler | null = null
  private onError: ErrorHandler | null = null

  private ensureWorker() {
    if (this.worker) return this.worker
    const worker = new Worker(new URL('../workers/vision.worker.ts?v=6', import.meta.url), { type: 'module' })
    this.worker = worker
    worker.onmessage = event => this.handleMessage(event.data as DetectorWorkerResponse)
    worker.onerror = event => {
      event.preventDefault()
      this.fail(this.generation, new Error(event.message || 'The vision detector worker failed.'))
    }
    return worker
  }

  /** Pre-warms WASM and model assets without starting frame capture. */
  preload(onProgress?: ReadyHandler, onError?: ErrorHandler) {
    if (onProgress) this.onReady = onProgress
    if (onError) this.onError = onError
    try {
      const worker = this.ensureWorker()
      if (this.workerDiagnostics) {
        this.onReady?.(this.workerDiagnostics)
      }
      if (!this.workerReady && !this.initializing) {
        this.initializing = true
        worker.postMessage({ type: 'initialize' } satisfies DetectorWorkerRequest)
      }
    } catch (error) {
      this.fail(this.generation, error instanceof Error ? error : new Error(String(error)))
    }
  }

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
    this.lastResultAt = 0
    this.rollingFps = 0

    try {
      const worker = this.ensureWorker()

      if (this.workerDiagnostics) {
        this.onReady?.(this.workerDiagnostics)
      }

      if (this.workerReady && !this.initializing) {
        this.running = true
        this.pollFrame(generation)
      } else if (!this.initializing) {
        this.initializing = true
        worker.postMessage({ type: 'initialize' } satisfies DetectorWorkerRequest)
      }
    } catch (error) {
      this.fail(generation, error instanceof Error ? error : new Error(String(error)))
    }
  }

  stop() {
    this.generation += 1
    this.running = false
    this.inFlight = false
    this.cancelScheduledFrame()
    this.video = null
    this.onReady = null
    this.onFrame = null
    this.onError = null
  }

  private cancelScheduledFrame() {
    if (!this.frameRequest) return
    const video = this.video as VideoWithFrameCallback | null
    if (this.frameRequestKind === 'rvfc' && video?.cancelVideoFrameCallback) {
      video.cancelVideoFrameCallback(this.frameRequest)
    } else {
      cancelAnimationFrame(this.frameRequest)
    }
    this.frameRequest = 0
    this.frameRequestKind = null
  }

  dispose() {
    this.stop()
    const worker = this.worker
    this.worker = null
    this.workerReady = false
    this.initializing = false
    this.workerDiagnostics = null
    if (worker) {
      worker.postMessage({ type: 'close' } satisfies DetectorWorkerRequest)
      worker.terminate()
    }
  }

  private handleMessage(message: DetectorWorkerResponse) {
    if (message.type === 'ready') {
      this.workerReady = true
      this.workerDiagnostics = message.diagnostics
      this.initializing = Object.values(message.diagnostics).some(
        state => typeof state === 'object' && state.status === 'loading'
      )
      this.onReady?.(message.diagnostics)
      this.startFramePollingWhenReady()
    } else if (message.type === 'diagnostics') {
      this.workerDiagnostics = message.diagnostics
      this.initializing = Object.values(message.diagnostics).some(
        state => typeof state === 'object' && state.status === 'loading'
      )
      this.onReady?.(message.diagnostics)
      this.startFramePollingWhenReady()
    } else if (message.type === 'result') {
      if (message.generation !== this.generation || !this.running) return
      this.inFlight = false
      this.rollingInferenceMs = this.rollingInferenceMs === 0
        ? message.frame.inferenceMs
        : this.rollingInferenceMs * 0.8 + message.frame.inferenceMs * 0.2
      const receivedAt = performance.now()
      if (this.lastResultAt > 0) {
        const instantaneousFps = 1000 / (receivedAt - this.lastResultAt)
        this.rollingFps = this.rollingFps === 0
          ? instantaneousFps
          : this.rollingFps * 0.8 + instantaneousFps * 0.2
      }
      this.lastResultAt = receivedAt
      message.frame.fps = this.rollingFps
      this.onFrame?.(message.frame)
    } else if (message.type === 'error') {
      this.fail(this.generation, new Error(message.message))
    }
  }

  private startFramePollingWhenReady() {
    if (this.initializing || !this.workerReady || !this.video || !this.onFrame || this.running) return
    this.running = true
    this.pollFrame(this.generation)
  }

  private pollFrame(generation: number) {
    if (!this.running || generation !== this.generation) return
    const video = this.video as VideoWithFrameCallback | null
    const worker = this.worker
    const now = performance.now()
    const hasFrame = video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      && video.videoWidth > 0 && video.videoHeight > 0
      && video.currentTime !== this.lastVideoTime

    // Adaptive interval: up to 24 FPS when fast, scaling down smoothly under CPU load
    const targetFps = this.rollingInferenceMs > 120
      ? 10
      : this.rollingInferenceMs > 70
        ? 15
        : MAX_INFERENCE_FPS
    const intervalMs = 1000 / targetFps

    if (video && worker && hasFrame && !this.inFlight && now - this.lastSubmittedAt >= intervalMs) {
      this.inFlight = true
      this.lastVideoTime = video.currentTime
      this.lastSubmittedAt = now
      const timestampMs = Math.max(now, this.lastTimestampMs + 1)
      this.lastTimestampMs = timestampMs
      const maxWidth = this.rollingInferenceMs > 110 ? REDUCED_INPUT_WIDTH : DEFAULT_INPUT_WIDTH
      const width = Math.min(video.videoWidth, maxWidth)
      const height = Math.max(1, Math.round(video.videoHeight * width / video.videoWidth))

      void createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' })
        .then(bitmap => {
          if (!this.running || generation !== this.generation || this.worker !== worker) {
            bitmap.close()
            this.inFlight = false
            return
          }
          worker.postMessage({ type: 'frame', bitmap, timestampMs, generation } satisfies DetectorWorkerRequest, [bitmap])
        })
        .catch(error => this.fail(generation, error instanceof Error ? error : new Error(String(error))))
    }

    if (video?.requestVideoFrameCallback) {
      this.frameRequestKind = 'rvfc'
      this.frameRequest = video.requestVideoFrameCallback(() => this.pollFrame(generation))
    } else {
      this.frameRequestKind = 'raf'
      this.frameRequest = requestAnimationFrame(() => this.pollFrame(generation))
    }
  }

  private fail(generation: number, error: Error) {
    if (generation !== this.generation) return
    const onError = this.onError
    this.stop()
    this.worker?.terminate()
    this.worker = null
    this.workerReady = false
    this.initializing = false
    this.workerDiagnostics = null
    onError?.(error)
  }
}
