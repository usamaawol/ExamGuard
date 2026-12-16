import { EyeOff, MoveHorizontal, Smartphone, Users } from 'lucide-react'
import type { EventKind, Severity } from '../types'
import type { Tone } from './ui'

export const EVENT_META: Record<EventKind, { label: string; detail: string; severity: Severity; tone: Tone; Icon: typeof Users }> = {
  'face-absent': { label: 'No face detected', detail: 'No face was detected in the camera frame.', severity: 'warning', tone: 'caution', Icon: EyeOff },
  'multiple-faces': { label: 'More than one face', detail: 'Two or more faces were in frame at once.', severity: 'critical', tone: 'alarm', Icon: Users },
  'head-turn': { label: 'Head turned away', detail: 'Head angle went past the set limit.', severity: 'notice', tone: 'neutral', Icon: MoveHorizontal },
  'object-detected': { label: 'Phone or material detected', detail: 'A mobile phone or restricted item appeared in frame.', severity: 'critical', tone: 'alarm', Icon: Smartphone }
}
