import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

export type GazeDirection = 'center' | 'left' | 'right' | 'up' | 'down'
export type HeadDirection = 'center' | 'left' | 'right' | 'up' | 'down'

export interface HeadPoseEstimate {
  yaw: number
  pitch: number
  roll: number
  direction: HeadDirection
}

export interface Point2D {
  x: number
  y: number
}

export interface GazeEstimate {
  direction: GazeDirection
  /** Normalized horizontal iris offset in raw camera coordinates (+x = user's left / screen-left when mirrored) */
  dx: number
  /** Normalized vertical iris offset in raw camera coordinates (-y = up, +y = down) */
  dy: number
  leftIris: Point2D
  rightIris: Point2D
  leftGazeDot: Point2D
  rightGazeDot: Point2D
}

const RAD_TO_DEG = 180 / Math.PI

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/**
 * Extracts yaw, pitch, and roll (in degrees) from MediaPipe's 4x4 column-major
 * facial transformation matrix.
 * Convention matches ExamGuard gauges:
 * - yaw < 0: user turned left; yaw > 0: user turned right
 * - pitch > 0: user tilted up; pitch < 0: user tilted down
 */
export function extractHeadPose(
  matrixData: ArrayLike<number>,
  yawLimit: number,
  pitchLimit: number
): HeadPoseEstimate {
  if (matrixData.length < 16) {
    return { yaw: 0, pitch: 0, roll: 0, direction: 'center' }
  }

  // Column-major 4x4 rotation submatrix R[row][col] = matrixData[col * 4 + row]
  const r00 = matrixData[0]
  const r10 = matrixData[1]
  const r02 = matrixData[8]
  const r12 = matrixData[9]
  const r22 = matrixData[10]

  const pitchRad = Math.atan2(r12, Math.hypot(r02, r22))
  const yawRad = Math.atan2(-r02, r22)
  const rollRad = Math.atan2(r10, r00)

  const yaw = (Math.round(clamp(yawRad * RAD_TO_DEG, -90, 90) * 10) / 10) || 0
  const pitch = (Math.round(clamp(pitchRad * RAD_TO_DEG, -90, 90) * 10) / 10) || 0
  const roll = (Math.round(clamp(rollRad * RAD_TO_DEG, -90, 90) * 10) / 10) || 0

  let direction: HeadDirection = 'center'
  if (Math.abs(yaw) > yawLimit || Math.abs(pitch) > pitchLimit) {
    if (Math.abs(yaw) >= Math.abs(pitch)) {
      direction = yaw < 0 ? 'left' : 'right'
    } else {
      direction = pitch > 0 ? 'up' : 'down'
    }
  }

  return { yaw, pitch, roll, direction }
}

function eyeIrisOffset(
  outer: NormalizedLandmark,
  inner: NormalizedLandmark,
  top: NormalizedLandmark,
  bottom: NormalizedLandmark,
  iris: NormalizedLandmark
) {
  const minX = Math.min(outer.x, inner.x)
  const maxX = Math.max(outer.x, inner.x)
  const minY = Math.min(top.y, bottom.y)
  const maxY = Math.max(top.y, bottom.y)
  const eyeW = Math.max(1e-4, maxX - minX)
  const eyeH = Math.max(1e-4, maxY - minY)

  // Offset relative to eye box center: [-0.5, +0.5]
  const dx = (iris.x - minX) / eyeW - 0.5
  const dy = (iris.y - minY) / eyeH - 0.5
  return { dx, dy, eyeW, eyeH }
}

/**
 * Estimates approximate gaze direction and iris/gaze dot coordinates from
 * MediaPipe's 478-point face landmarks (including iris centers 468 and 473).
 * Webcam gaze estimation is approximate and uncalibrated.
 */
export function estimateGaze(
  landmarks: NormalizedLandmark[],
  frameWidth: number,
  frameHeight: number
): GazeEstimate | null {
  if (landmarks.length < 478) return null

  const lOuter = landmarks[33]
  const lInner = landmarks[133]
  const lTop = landmarks[159]
  const lBottom = landmarks[145]
  const lIris = landmarks[468]

  const rInner = landmarks[362]
  const rOuter = landmarks[263]
  const rTop = landmarks[386]
  const rBottom = landmarks[374]
  const rIris = landmarks[473]

  if (!lOuter || !lInner || !lTop || !lBottom || !lIris || !rInner || !rOuter || !rTop || !rBottom || !rIris) {
    return null
  }

  const left = eyeIrisOffset(lOuter, lInner, lTop, lBottom, lIris)
  const right = eyeIrisOffset(rOuter, rInner, rTop, rBottom, rIris)

  const dx = clamp((left.dx + right.dx) / 2, -0.5, 0.5)
  const dy = clamp((left.dy + right.dy) / 2, -0.5, 0.5)

  // Thresholds tuned for uncalibrated monocular webcam iris ratio
  const HORIZ_THRESHOLD = 0.08
  const VERT_THRESHOLD = 0.09

  let direction: GazeDirection = 'center'
  if (Math.abs(dx) > HORIZ_THRESHOLD || Math.abs(dy) > VERT_THRESHOLD) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      // In raw camera coordinates, +x is user's left (screen-left when mirrored)
      direction = dx > 0 ? 'left' : 'right'
    } else {
      direction = dy < 0 ? 'up' : 'down'
    }
  }

  const leftIris = { x: lIris.x * frameWidth, y: lIris.y * frameHeight }
  const rightIris = { x: rIris.x * frameWidth, y: rIris.y * frameHeight }

  const scaleX = ((left.eyeW + right.eyeW) / 2) * frameWidth * 1.4
  const scaleY = ((left.eyeH + right.eyeH) / 2) * frameHeight * 1.8

  return {
    direction,
    dx,
    dy,
    leftIris,
    rightIris,
    leftGazeDot: { x: leftIris.x + dx * scaleX, y: leftIris.y + dy * scaleY },
    rightGazeDot: { x: rightIris.x + dx * scaleX, y: rightIris.y + dy * scaleY }
  }
}
