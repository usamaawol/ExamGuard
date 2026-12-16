import type { FaceDetection, ObjectDetection, PersonChange } from './detector'

interface FaceTrack {
  id: number
  cx: number
  cy: number
  width: number
  height: number
  vx: number
  vy: number
  lastSeenMs: number
}

interface ObjectTrack {
  id: number
  label: string
  cx: number
  cy: number
  width: number
  height: number
  firstSeenMs: number
  lastSeenMs: number
  lastSequence: number
  hits: number
  wasConfirmed: boolean
}

export type ObjectCandidate = Omit<ObjectDetection, 'id' | 'confirmed' | 'flagged'>

function boxIou(
  ax: number, ay: number, aw: number, ah: number,
  bx: number, by: number, bw: number, bh: number
): number {
  const x1 = Math.max(ax, bx)
  const y1 = Math.max(ay, by)
  const x2 = Math.min(ax + aw, bx + bw)
  const y2 = Math.min(ay + ah, by + bh)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  if (inter <= 0) return 0
  const union = aw * ah + bw * bh - inter
  return union > 0 ? inter / union : 0
}

export class FaceTracker {
  private tracks: FaceTrack[] = []
  private nextId = 0

  constructor(private readonly ttlMs = 1600) {}

  reset() {
    this.tracks = []
    this.nextId = 0
  }

  update(boxes: FaceDetection['box'][], timestampMs: number, frameWidth: number) {
    const active = this.tracks.filter(track => timestampMs - track.lastSeenMs <= this.ttlMs)
    const expired = this.tracks.filter(track => timestampMs - track.lastSeenMs > this.ttlMs)
    const pairs = boxes.flatMap((box, boxIndex) => {
      const cx = box.x + box.width / 2
      const cy = box.y + box.height / 2
      return active.map(track => {
        const elapsedSec = Math.max(0, (timestampMs - track.lastSeenMs) / 1000)
        const predictedX = track.cx + track.vx * Math.min(elapsedSec, 0.5)
        const predictedY = track.cy + track.vy * Math.min(elapsedSec, 0.5)
        const distance = Math.hypot(cx - predictedX, cy - predictedY)
        const gate = Math.max(frameWidth * 0.16, Math.max(box.width, track.width) * 1.8)
        const iou = boxIou(
          box.x, box.y, box.width, box.height,
          predictedX - track.width / 2, predictedY - track.height / 2, track.width, track.height
        )
        const sizeRatio = Math.min(box.width, track.width) / Math.max(1, Math.max(box.width, track.width))
        // Lower cost is better: combine normalized distance, IoU overlap, and size consistency
        const cost = (distance / gate) - iou * 0.65 + (1 - sizeRatio) * 0.25
        return { boxIndex, track, distance, gate, iou, cost }
      }).filter(pair => pair.distance <= pair.gate || pair.iou >= 0.15)
    }).sort((a, b) => a.cost - b.cost)

    const assignedBoxes = new Set<number>()
    const assignedTrackIds = new Set<number>()
    const ids = new Array<number>(boxes.length)
    const nextTracks = active.slice()
    for (const pair of pairs) {
      if (assignedBoxes.has(pair.boxIndex) || assignedTrackIds.has(pair.track.id)) continue
      const box = boxes[pair.boxIndex]!
      const track = pair.track
      const elapsedSec = Math.max(0.001, (timestampMs - track.lastSeenMs) / 1000)
      const cx = box.x + box.width / 2
      const cy = box.y + box.height / 2
      track.vx = track.vx * 0.65 + ((cx - track.cx) / elapsedSec) * 0.35
      track.vy = track.vy * 0.65 + ((cy - track.cy) / elapsedSec) * 0.35
      track.cx = cx
      track.cy = cy
      track.width = box.width
      track.height = box.height
      track.lastSeenMs = timestampMs
      ids[pair.boxIndex] = track.id
      assignedBoxes.add(pair.boxIndex)
      assignedTrackIds.add(track.id)
    }

    const changes: PersonChange[] = expired.map(track => ({ type: 'left', id: track.id }))
    boxes.forEach((box, index) => {
      if (assignedBoxes.has(index)) return
      const id = this.nextId++
      ids[index] = id
      nextTracks.push({
        id,
        cx: box.x + box.width / 2,
        cy: box.y + box.height / 2,
        width: box.width,
        height: box.height,
        vx: 0,
        vy: 0,
        lastSeenMs: timestampMs
      })
      changes.push({ type: 'entered', id })
    })
    this.tracks = nextTracks
    return { ids, changes }
  }
}

export class ObjectTracker {
  private tracks: ObjectTrack[] = []
  private nextId = 0
  private sequence = 0

  constructor(
    private readonly ttlMs = 1800,
    private readonly confirmationHits = 2
  ) {}

  reset() {
    this.tracks = []
    this.nextId = 0
    this.sequence = 0
  }

  update(detections: ObjectCandidate[], timestampMs: number): Array<Omit<ObjectDetection, 'flagged'>> {
    this.sequence += 1
    const active = this.tracks.filter(track => timestampMs - track.lastSeenMs <= this.ttlMs)
    const pairs = detections.flatMap((detection, detectionIndex) => active
      .filter(track => track.label === detection.label)
      .map(track => {
        const distance = Math.hypot(detection.center.x - track.cx, detection.center.y - track.cy)
        const gate = Math.max(56, Math.hypot(track.width, track.height) * 1.5)
        const iou = boxIou(
          detection.box.x, detection.box.y, detection.box.width, detection.box.height,
          track.cx - track.width / 2, track.cy - track.height / 2, track.width, track.height
        )
        const cost = (distance / gate) - iou * 0.7
        return { detectionIndex, track, distance, gate, iou, cost }
      })
      .filter(pair => pair.distance <= pair.gate || pair.iou >= 0.15)
    ).sort((a, b) => a.cost - b.cost)

    const assignedDetections = new Set<number>()
    const assignedTrackIds = new Set<number>()
    const nextTracks = active.map(track => ({ ...track, hits: 0 }))
    const tracksById = new Map(nextTracks.map(track => [track.id, track]))
    const output = new Array<Omit<ObjectDetection, 'flagged'>>(detections.length)

    for (const pair of pairs) {
      if (assignedDetections.has(pair.detectionIndex) || assignedTrackIds.has(pair.track.id)) continue
      const detection = detections[pair.detectionIndex]!
      const track = tracksById.get(pair.track.id)!
      track.cx = detection.center.x
      track.cy = detection.center.y
      track.width = detection.box.width
      track.height = detection.box.height
      track.hits = pair.track.lastSequence === this.sequence - 1 ? pair.track.hits + 1 : 1
      track.lastSeenMs = timestampMs
      track.lastSequence = this.sequence
      const confirmed = track.hits >= this.confirmationHits
      const isNew = confirmed && !track.wasConfirmed
      if (confirmed) track.wasConfirmed = true
      output[pair.detectionIndex] = {
        ...detection,
        id: track.id,
        confirmed,
        isNew,
        firstSeenMs: track.firstSeenMs,
        durationMs: Math.max(0, Math.round(timestampMs - track.firstSeenMs))
      }
      assignedDetections.add(pair.detectionIndex)
      assignedTrackIds.add(track.id)
    }

    detections.forEach((detection, index) => {
      if (assignedDetections.has(index)) return
      const confirmed = this.confirmationHits <= 1
      const track: ObjectTrack = {
        id: this.nextId++,
        label: detection.label,
        cx: detection.center.x,
        cy: detection.center.y,
        width: detection.box.width,
        height: detection.box.height,
        firstSeenMs: timestampMs,
        lastSeenMs: timestampMs,
        lastSequence: this.sequence,
        hits: 1,
        wasConfirmed: confirmed
      }
      nextTracks.push(track)
      output[index] = {
        ...detection,
        id: track.id,
        confirmed,
        isNew: confirmed,
        firstSeenMs: timestampMs,
        durationMs: 0
      }
    })

    this.tracks = nextTracks
    return output
  }
}
