import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { OverlayLayer } from '../src/components/OverlayLayer'
import { DiagnosticsPanel, VisualTrackingCard } from '../src/components/Indicators'
import { extractHeadPose, estimateGaze } from '../src/lib/poseAndGaze'
import type { FaceDetection, HandDetection, ObjectDetection, VisionDiagnostics, VisionFrame } from '../src/lib/detector'

const readyDiag: VisionDiagnostics = {
  face: { status: 'ready', lastInferenceMs: 18, error: null },
  hands: { status: 'ready', lastInferenceMs: 42, error: null },
  objects: { status: 'ready', lastInferenceMs: 88, error: null }
}

function makeHand(id: number, handedness: 'Left' | 'Right'): HandDetection {
  const landmarks = Array.from({ length: 21 }, (_, i) => ({ x: 100 + id * 200 + i * 3, y: 120 + i * 4 }))
  const connections: Array<[number, number]> = Array.from({ length: 20 }, (_, i) => [i, i + 1])
  return { id, handedness, score: 0.92, landmarks, connections, wrist: landmarks[0]! }
}

function makeFace(id: number, cx: number, cy: number): FaceDetection {
  return {
    id,
    box: { x: cx - 40, y: cy - 50, width: 80, height: 100, confidence: 0.99 },
    noseTip: { x: cx, y: cy },
    eyePoints: [{ x: cx - 15, y: cy - 15 }, { x: cx + 15, y: cy - 15 }],
    ovalPoints: [{ x: cx, y: cy - 50 }, { x: cx, y: cy + 50 }],
    pose: { yaw: id === 0 ? 0 : 28, pitch: 0, roll: 2, direction: id === 0 ? 'center' : 'right' },
    gaze: {
      direction: id === 0 ? 'center' : 'left',
      dx: id === 0 ? 0 : 0.15,
      dy: 0,
      leftIris: { x: cx - 15, y: cy - 15 },
      rightIris: { x: cx + 15, y: cy - 15 },
      leftGazeDot: { x: cx - 15, y: cy - 15 },
      rightGazeDot: { x: cx + 12, y: cy - 15 }
    }
  }
}

function makeFrame(overrides: Partial<VisionFrame>): VisionFrame {
  return {
    faces: [],
    hands: [],
    objects: [],
    frameWidth: 640,
    frameHeight: 360,
    timestampMs: 1000,
    inferenceMs: 50,
    diagnostics: readyDiag,
    ...overrides
  }
}

// 1. Pose & Gaze math tests
{
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const p0 = extractHeadPose(id, 25, 20)
  assert.equal(p0.direction, 'center')
  assert.equal(p0.yaw, 0)

  const rad = (30 * Math.PI) / 180
  const yawRight = [Math.cos(rad), 0, Math.sin(rad), 0, 0, 1, 0, 0, -Math.sin(rad), 0, Math.cos(rad), 0, 0, 0, 0, 1]
  const pR = extractHeadPose(yawRight, 25, 20)
  assert.equal(pR.direction, 'right')
  assert.ok(Math.abs(pR.yaw - 30) < 0.2)

  const lms = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
  lms[33] = { x: 0.3, y: 0.4, z: 0, visibility: 1 }
  lms[133] = { x: 0.4, y: 0.4, z: 0, visibility: 1 }
  lms[159] = { x: 0.35, y: 0.38, z: 0, visibility: 1 }
  lms[145] = { x: 0.35, y: 0.42, z: 0, visibility: 1 }
  lms[468] = { x: 0.39, y: 0.4, z: 0, visibility: 1 }
  lms[362] = { x: 0.6, y: 0.4, z: 0, visibility: 1 }
  lms[263] = { x: 0.7, y: 0.4, z: 0, visibility: 1 }
  lms[386] = { x: 0.65, y: 0.38, z: 0, visibility: 1 }
  lms[374] = { x: 0.65, y: 0.42, z: 0, visibility: 1 }
  lms[473] = { x: 0.69, y: 0.4, z: 0, visibility: 1 }
  const gaze = estimateGaze(lms, 640, 360)
  assert.ok(gaze)
  assert.equal(gaze.direction, 'left')
}

// 2. Hand detection overlay & card tests (0, 1, 2 hands, 21 landmarks, mirrored alignment)
{
  const zeroHtml = renderToStaticMarkup(<OverlayLayer frame={makeFrame({ hands: [] })} />)
  assert.ok(!zeroHtml.includes('hand'))

  const oneHandFrame = makeFrame({ hands: [makeHand(0, 'Left')] })
  const oneHtml = renderToStaticMarkup(<OverlayLayer frame={oneHandFrame} />)
  assert.ok(oneHtml.includes('Left hand'))
  assert.equal((oneHtml.match(/<circle /g) ?? []).length, 21)
  assert.equal((oneHtml.match(/<line /g) ?? []).length, 20)
  assert.ok(oneHtml.includes('transform="translate(640 0) scale(-1 1)"'))

  const twoHandsFrame = makeFrame({ hands: [makeHand(0, 'Left'), makeHand(1, 'Right')] })
  const twoHtml = renderToStaticMarkup(<OverlayLayer frame={twoHandsFrame} />)
  assert.ok(twoHtml.includes('Left hand'))
  assert.ok(twoHtml.includes('Right hand'))
  assert.equal((twoHtml.match(/<circle /g) ?? []).length, 42)
  assert.equal((twoHtml.match(/<line /g) ?? []).length, 40)

  const cardHtml = renderToStaticMarkup(<VisualTrackingCard frame={twoHandsFrame} />)
  assert.ok(cardHtml.includes('2 hands: Left, Right'))
}

// 3. Object detection tests (cell phone, book, laptop, multiple objects, scores)
{
  const objects: ObjectDetection[] = [
    { label: 'cell phone', score: 0.78, box: { x: 50, y: 60, width: 40, height: 80 }, center: { x: 70, y: 100 }, flagged: true },
    { label: 'book', score: 0.54, box: { x: 200, y: 150, width: 90, height: 60 }, center: { x: 245, y: 180 }, flagged: false },
    { label: 'laptop', score: 0.85, box: { x: 350, y: 180, width: 140, height: 90 }, center: { x: 420, y: 225 }, flagged: false }
  ]
  const objFrame = makeFrame({ objects })
  const svgHtml = renderToStaticMarkup(<OverlayLayer frame={objFrame} />)
  assert.ok(svgHtml.includes('cell phone 78%'))
  assert.ok(svgHtml.includes('book 54%'))
  assert.ok(svgHtml.includes('laptop 85%'))

  const cardHtml = renderToStaticMarkup(<VisualTrackingCard frame={objFrame} />)
  assert.ok(cardHtml.includes('cell phone (78%), book (54%), laptop (85%)'))
}

// 4. Multiple-face detection tests (0, 1, 2, 4 faces, no faces[0] candidate assumption)
{
  const twoFaces = makeFrame({ faces: [makeFace(0, 200, 150), makeFace(1, 450, 150)] })
  const twoSvg = renderToStaticMarkup(<OverlayLayer frame={twoFaces} />)
  assert.ok(twoSvg.includes('Person 1'))
  assert.ok(twoSvg.includes('Person 2'))

  const twoCard = renderToStaticMarkup(<VisualTrackingCard frame={twoFaces} />)
  assert.ok(twoCard.includes('P1 center, P2 left'))

  const fourFaces = makeFrame({
    faces: [makeFace(0, 100, 100), makeFace(1, 250, 100), makeFace(2, 400, 100), makeFace(3, 550, 100)]
  })
  const fourSvg = renderToStaticMarkup(<OverlayLayer frame={fourFaces} />)
  assert.ok(fourSvg.includes('Person 4'))
}

// 5. Diagnostics error preservation test
{
  const errDiag: VisionDiagnostics = {
    face: { status: 'ready', lastInferenceMs: 14, error: null },
    hands: { status: 'error', lastInferenceMs: null, error: 'Simulated hand model load failure' },
    objects: { status: 'error', lastInferenceMs: 9, error: 'Simulated object runtime failure' }
  }
  const diagHtml = renderToStaticMarkup(
    <DiagnosticsPanel diagnostics={errDiag} faceCount={1} handCount={0} objectCount={0} />
  )
  assert.ok(diagHtml.includes('Ready'))
  assert.ok(diagHtml.includes('Error'))
  assert.ok(diagHtml.includes('14 ms'))
  assert.ok(diagHtml.includes('Simulated hand model load failure'))
  assert.ok(diagHtml.includes('Simulated object runtime failure'))
}

console.log('ALL_PIPELINE_UNIT_TESTS_PASSED')
