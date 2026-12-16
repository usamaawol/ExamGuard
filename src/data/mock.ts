import type { Exam, SessionEvent, SessionSummary } from '../types'
import type { SampleFrame } from '../lib/detector'

export const EXAMS: Exam[] = [
  { id: 'hci-mid', title: 'Human–Computer Interaction, mid exam', durationMin: 90, room: 'Online, Section B' },
  { id: 'db-final', title: 'Database Systems, final exam', durationMin: 120, room: 'Online, Section A' },
  { id: 'calc-q3', title: 'Calculus II, quiz 3', durationMin: 30, room: 'Online, Section C' }
]

/**
 * Scripted values that drive the dashboard in "Sample data" mode.
 * This is NOT detection. It is a repeating 240-second script so every alert state can be previewed.
 */
export function sampleFrame(t: number): SampleFrame {
  const c = t % 240
  let faceCount = 1
  if (c >= 70 && c < 80) faceCount = 0
  if (c >= 150 && c < 158) faceCount = 2
  if (c >= 200 && c < 203) faceCount = 0
  let yaw = 7 * Math.sin(t / 4) + 3 * Math.sin(t / 1.7)
  let pitch = 3 * Math.sin(t / 5) - 2
  if (c >= 30 && c < 38) yaw = 34 + 2 * Math.sin(t)
  if (c >= 110 && c < 114) yaw = -31
  if (c >= 180 && c < 186) pitch = -24
  if (faceCount !== 1) { yaw = 0; pitch = 0 }
  return { faceCount, yaw: Math.round(yaw * 10) / 10, pitch: Math.round(pitch * 10) / 10 }
}

const ev = (id: string, kind: SessionEvent['kind'], startSec: number, durationSec: number): SessionEvent => ({ id, kind, startSec, durationSec })

export const sampleSummary: SessionSummary = {
  candidate: { name: 'Sample Student', studentId: 'UGR/0000/14', examId: 'hci-mid' },
  exam: EXAMS[0],
  startedAt: '2026-12-15T08:30:00',
  elapsedSec: 5280,
  source: 'sample-report',
  events: [
    ev('s1', 'head-turn', 412, 6),
    ev('s2', 'face-absent', 1175, 14),
    ev('s3', 'head-turn', 1840, 4),
    ev('s4', 'head-turn', 2210, 9),
    ev('s5', 'multiple-faces', 2893, 11),
    ev('s6', 'face-absent', 3560, 37),
    ev('s7', 'head-turn', 4102, 5),
    ev('s8', 'multiple-faces', 4630, 7),
    ev('s9', 'head-turn', 5011, 3)
  ]
}
