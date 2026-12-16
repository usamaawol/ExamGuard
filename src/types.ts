export type EventKind = 'face-absent' | 'multiple-faces' | 'head-turn' | 'object-detected'
export type Severity = 'notice' | 'warning' | 'critical'

export interface SessionEvent {
  id: string
  kind: EventKind
  startSec: number
  /** null while the condition is still ongoing */
  durationSec: number | null
}

export interface Candidate { name: string; studentId: string; examId: string }

export interface Exam { id: string; title: string; durationMin: number; room: string }

export interface SessionSummary {
  candidate: Candidate
  exam: Exam
  startedAt: string
  elapsedSec: number
  events: SessionEvent[]
  /** Where the numbers came from. Sample data is never presented as detection. */
  source: 'sample-run' | 'sample-report' | 'live-detector' | 'detector-waiting' | 'detector-error'
  detectorError?: string
}
