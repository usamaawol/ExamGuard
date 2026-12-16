import { memo } from 'react'
import { AlertTriangle, CheckCircle2, CircleDashed, Eye, EyeOff, Hand, Smartphone, Users, X } from 'lucide-react'
import type { SampleFrame, SubsystemState, VisionDiagnostics, VisionFrame } from '../lib/detector'
import { PITCH_LIMIT, YAW_LIMIT } from '../lib/detector'
import { Badge, Tone, toneDot } from './ui'
import type { EventKind } from '../types'
import { EVENT_META } from './eventMeta'
import { mmss } from '../lib/format'

export const FaceStatus = memo(function FaceStatus({ faceCount, waitingNote, waitingTitle = 'Waiting for detector' }: { faceCount: number | null; waitingNote: string; waitingTitle?: string }) {
  let tone: Tone = 'neutral', title = waitingTitle, body = waitingNote
  let Icon = CircleDashed
  if (faceCount !== null) {
    if (faceCount === 0) { tone = 'caution'; title = 'No face in frame'; body = 'No face was detected in the camera frame.'; Icon = EyeOff }
    else if (faceCount > 1) { tone = 'alarm'; title = `${faceCount} faces in frame`; body = 'More than one face was detected.'; Icon = Users }
    else { tone = 'ok'; title = 'One face in frame'; body = 'One face was detected; identity is not verified.'; Icon = CheckCircle2 }
  }
  const ring = { ok: 'bg-ok/10 text-ok', caution: 'bg-caution/10 text-caution', alarm: 'bg-alarm/10 text-alarm', neutral: 'bg-ink/5 text-graphite' }[tone]
  return (
    <div className="panel p-4" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${ring}`}><Icon size={22} /></span>
        <div className="min-w-0">
          <p className="font-display text-lg font-bold leading-tight">{title}</p>
          <p className="text-sm text-graphite">{body}</p>
        </div>
      </div>
    </div>
  )
})

function Gauge({ label, value, limit, ends }: { label: string; value: number | null; limit: number; ends: [string, string] }) {
  const range = 45
  const pos = value === null ? 50 : 50 + (Math.max(-range, Math.min(range, value)) / range) * 50
  const over = value !== null && Math.abs(value) > limit
  const zone = (limit / range) * 50
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-sm font-semibold">{label}</span>
        <span className={`tnum text-sm font-semibold ${over ? 'text-caution' : 'text-graphite'}`}>{value === null ? '–' : `${value > 0 ? '+' : ''}${value.toFixed(0)}°`}</span>
      </div>
      <div className="relative h-3 rounded-full bg-ink/5">
        <div className="absolute inset-y-0 rounded-full bg-ok/15" style={{ left: `${50 - zone}%`, right: `${50 - zone}%` }} />
        <div className="absolute inset-y-0 left-1/2 w-px bg-ink/30" />
        <div className={`absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[left] duration-500 ${value === null ? 'bg-graphite/40' : over ? 'bg-caution' : 'bg-ink'}`} style={{ left: `${pos}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-graphite"><span>{ends[0]}</span><span>limit ±{limit}°</span><span>{ends[1]}</span></div>
    </div>
  )
}

export const HeadPose = memo(function HeadPose({ frame }: { frame: SampleFrame | null }) {
  const on = frame && frame.faceCount === 1
  return (
    <div className="panel space-y-5 p-4">
      <h3 className="font-display text-base font-bold">Head movement</h3>
      <Gauge label="Left and right" value={on ? frame!.yaw : null} limit={YAW_LIMIT} ends={['Left', 'Right']} />
      <Gauge label="Up and down" value={on ? frame!.pitch : null} limit={PITCH_LIMIT} ends={['Down', 'Up']} />
    </div>
  )
})

export const VisualTrackingCard = memo(function VisualTrackingCard({ frame }: { frame: VisionFrame | null }) {
  const faces = frame?.faces ?? []
  const singleFace = faces.length === 1 ? faces[0] : null
  const gazeDir = singleFace?.gaze?.direction ?? null
  const hands = frame?.hands ?? []
  const objects = frame?.objects ?? []
  const handStatus = frame?.diagnostics.hands.status
  const objectStatus = frame?.diagnostics.objects.status
  const roll = singleFace?.pose?.roll ?? null

  return (
    <div className="panel space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-bold">Eye, hand &amp; object tracking</h3>
        {roll !== null && (
          <span className="tnum text-xs text-graphite">Roll {roll > 0 ? '+' : ''}{roll.toFixed(0)}°</span>
        )}
      </div>

      <div className="flex items-start gap-2.5 text-sm">
        <Eye size={16} className="mt-0.5 shrink-0 text-sky-600" />
        <div>
          <p className="font-semibold">
            {faces.length > 1
              ? `Gaze: ${faces.map(f => `P${f.id + 1} ${f.gaze?.direction ?? '–'}`).join(', ')}`
              : `Gaze: ${gazeDir ? gazeDir : '–'}`}
          </p>
          {faces.length > 1 && (
            <p className="text-xs text-graphite">
              {`Head: ${faces.map(f => `P${f.id + 1} ${f.pose?.direction ?? '–'}`).join(', ')}`}
            </p>
          )}
          <p className="text-xs text-graphite">Webcam gaze estimation is approximate and uncalibrated.</p>
        </div>
      </div>

      <div className="flex items-start gap-2.5 text-sm">
        <Hand size={16} className="mt-0.5 shrink-0 text-emerald-600" />
        <div>
          <p className="font-semibold">
            {!frame || handStatus === 'loading'
              ? 'Hand detector loading'
              : handStatus === 'error'
                ? 'Hand detector unavailable'
                : hands.length === 0
              ? 'No hands in frame'
              : `${hands.length} ${hands.length === 1 ? 'hand' : 'hands'}: ${hands.map(h => h.handedness).join(', ')}`}
          </p>
          <p className="text-xs text-graphite">Normal hand movement is tracked visually and not flagged as misconduct.</p>
        </div>
      </div>

      <div className="flex items-start gap-2.5 text-sm">
        <Smartphone size={16} className="mt-0.5 shrink-0 text-graphite" />
        <div>
          <p className="font-semibold">
            {!frame || objectStatus === 'loading'
              ? 'Object detector loading'
              : objectStatus === 'error'
                ? 'Object detector unavailable'
                : objects.length === 0
                  ? 'No phones or materials detected in the latest scan'
                  : objects.map(o => `${o.label} #${o.id + 1} (${Math.round(o.score * 100)}%)${!o.confirmed ? ' · confirming' : o.isNew ? ' · new' : ''}`).join(', ')}
          </p>
          <p className="text-xs text-graphite">Local COCO labels: cell phones, laptops, monitors (tv), books, keyboards, mice, remotes. Detections are observations, not proof.</p>
        </div>
      </div>
    </div>
  )
})

const bannerCls: Record<Tone, string> = { alarm: 'border-alarm/40 bg-alarm/10', caution: 'border-caution/40 bg-caution/10', neutral: 'border-line bg-ink/5', ok: '' }

export function AlertBanner({ kind, sinceSec, nowSec, onAcknowledge }: { kind: EventKind; sinceSec: number; nowSec: number; onAcknowledge: () => void }) {
  const m = EVENT_META[kind]
  return (
    <div role="alert" className={`flex items-start gap-3 rounded-xl border p-3.5 ${bannerCls[m.tone]}`}>
      <span className={`mt-0.5 rounded-lg p-1.5 text-white ${m.tone === 'alarm' ? 'bg-alarm animate-pulseRing' : m.tone === 'caution' ? 'bg-caution' : 'bg-graphite'}`}><m.Icon size={16} /></span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{m.label}</p>
        <p className="text-sm text-graphite">{m.detail} Started at <span className="tnum">{mmss(sinceSec)}</span>, <span className="tnum">{Math.max(0, Math.round(nowSec - sinceSec))} s</span> so far.</p>
      </div>
      <button onClick={onAcknowledge} className="rounded-md p-1 text-graphite hover:bg-ink/10" aria-label={`Dismiss ${m.label} alert`}><X size={16} /></button>
    </div>
  )
}

export function Legend() {
  return (
    <div className="flex items-center gap-3 text-xs text-graphite">
      {(['ok', 'caution', 'alarm'] as Tone[]).map((t, i) => (
        <span key={t} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${toneDot[t]}`} />{['Normal', 'Check', 'Urgent'][i]}</span>
      ))}
    </div>
  )
}

export function SampleBadge() {
  return <Badge tone="caution" icon={<AlertTriangle size={13} />}>Sample data</Badge>
}

const statusLabel: Record<SubsystemState['status'], { text: string; tone: Tone }> = {
  idle: { text: 'Idle', tone: 'neutral' },
  loading: { text: 'Loading', tone: 'neutral' },
  ready: { text: 'Ready', tone: 'ok' },
  error: { text: 'Error', tone: 'alarm' }
}

export const DiagnosticsPanel = memo(function DiagnosticsPanel({
  diagnostics,
  faceCount,
  handCount,
  objectCount,
  flaggedObjectCount = 0,
  fps,
  inferenceMs
}: {
  diagnostics: VisionDiagnostics | null
  faceCount: number | null
  handCount: number | null
  objectCount: number | null
  flaggedObjectCount?: number
  fps: number | null
  inferenceMs: number | null
}) {
  const rows: Array<{ name: string; state: SubsystemState | null; count?: string }> = [
    {
      name: 'Face detector',
      state: diagnostics?.face ?? null,
      count: faceCount === null ? undefined : `${faceCount} detected`
    },
    {
      name: 'Hand detector',
      state: diagnostics?.hands ?? null,
      count: handCount === null ? undefined : `${handCount} detected`
    },
    {
      name: 'Object detector',
      state: diagnostics?.objects ?? null,
      count: objectCount === null ? undefined : flaggedObjectCount > 0 ? `${objectCount} (${flaggedObjectCount} flagged)` : `${objectCount} detected`
    }
  ]
  const states = rows.map(row => row.state)
  const completedModels = states.filter(state => state?.status === 'ready' || state?.status === 'error').length
  const readyModels = states.filter(state => state?.status === 'ready').length
  const allSettled = states.every(state => state?.status === 'ready' || state?.status === 'error')
  const perfMeta: { label: string; tone: Tone } = inferenceMs === null
    ? { label: 'Waiting', tone: 'neutral' }
    : inferenceMs <= 55
      ? { label: 'Optimal', tone: 'ok' }
      : inferenceMs <= 110
        ? { label: 'Moderate load', tone: 'caution' }
        : { label: 'High load', tone: 'alarm' }

  return (
    <div className="panel space-y-2.5 p-4" aria-label="Detector diagnostics">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-base font-bold">Detector diagnostics</h3>
        <span className="tnum text-xs text-graphite">
          {allSettled ? `Models initialized in ${((diagnostics?.initializationMs ?? 0) / 1000).toFixed(2)}s` : `Loading models ${completedModels}/3`}
        </span>
      </div>
      {!allSettled && (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10">
            <div
              className="h-full rounded-full bg-ok transition-[width] duration-300"
              style={{ width: `${Math.max(10, Math.round((completedModels / 3) * 100))}%` }}
            />
          </div>
          {diagnostics?.loadingStage && (
            <p className="text-[11px] text-graphite">{diagnostics.loadingStage}</p>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-ink/[0.03] px-2.5 py-2 text-xs sm:grid-cols-4">
        <span>People <strong className="tnum">{faceCount ?? '—'}</strong></span>
        <span>Hands <strong className="tnum">{handCount ?? '—'}</strong></span>
        <span>Objects <strong className="tnum">{objectCount ?? '—'}</strong></span>
        <span>FPS <strong className="tnum">{fps === null ? '—' : fps.toFixed(1)}</strong></span>
        <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 sm:col-span-4">
          <span>Overall inference <strong className="tnum">{inferenceMs === null ? '—' : `${inferenceMs} ms`}</strong> · {readyModels}/3 models ready</span>
          <Badge tone={perfMeta.tone}>{perfMeta.label}</Badge>
        </div>
      </div>
      <div className="space-y-2 text-xs">
        {rows.map(row => {
          const meta = statusLabel[row.state?.status ?? 'idle']
          return (
            <div key={row.name} className="rounded-lg bg-ink/[0.03] px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">{row.name}</span>
                <div className="flex items-center gap-2">
                  {row.count && <span className="tnum text-graphite">{row.count}</span>}
                  {row.state?.lastInferenceMs !== null && row.state?.lastInferenceMs !== undefined && (
                    <span className="tnum text-graphite">{row.state.lastInferenceMs} ms</span>
                  )}
                  <Badge tone={meta.tone}>{meta.text}</Badge>
                </div>
              </div>
              {row.state?.error && (
                <p role="alert" className="mt-1 break-words text-alarm">{row.state.error}</p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
})
