import { useMemo, useState } from 'react'
import { Download, Home, Printer, UserCheck } from 'lucide-react'
import { Shell } from '../components/Shell'
import { SessionStrip, Timeline } from '../components/Timeline'
import { EVENT_META } from '../components/eventMeta'
import { Badge, Button, toneSoft } from '../components/ui'
import { useSession } from '../lib/session'
import { dur, mmss } from '../lib/format'
import type { EventKind } from '../types'

const sourceLabel = {
  'sample-run': 'Sample data',
  'sample-report': 'Sample report',
  'live-detector': 'Local visual tracking',
  'detector-waiting': 'No detector data',
  'detector-error': 'Detector error'
}

export default function Summary() {
  const { summary: s, reset } = useSession()
  const [filter, setFilter] = useState<EventKind | 'all'>('all')
  const stats = useMemo(() => {
    if (!s) return { total: 0, absentTotal: 0, absentLongest: 0, multi: 0, turns: null as number | null, objects: null as number | null }
    const ev = s.events
    const absent = ev.filter(e => e.kind === 'face-absent')
    const hasPose = s.source === 'sample-run' || s.source === 'sample-report' || s.source === 'live-detector'
    return {
      total: ev.length,
      absentTotal: absent.reduce((a, e) => a + (e.durationSec ?? 0), 0),
      absentLongest: Math.max(0, ...absent.map(e => e.durationSec ?? 0)),
      multi: ev.filter(e => e.kind === 'multiple-faces').length,
      turns: hasPose ? ev.filter(e => e.kind === 'head-turn').length : null,
      objects: s.source === 'live-detector' ? ev.filter(e => e.kind === 'object-detected').length : null
    }
  }, [s])
  if (!s) return null
  const shown = filter === 'all' ? s.events : s.events.filter(e => e.kind === filter)
  const sample = s.source === 'sample-run' || s.source === 'sample-report'
  const detectorWaiting = s.source === 'detector-waiting' || s.source === 'detector-error'
  const total = Math.max(s.elapsedSec, 60)

  const download = () => {
    const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' })
    const fileKey = (s.candidate.studentId || s.candidate.name || 'candidate').replace(/\W/g, '-')
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `examguard-session-${fileKey}.json` })
    a.click(); URL.revokeObjectURL(a.href)
  }

  const cards = [
    { label: 'Flagged moments', value: String(stats.total), note: `in ${mmss(s.elapsedSec)} of exam` },
    { label: 'Time with no face detected', value: dur(stats.absentTotal), note: stats.absentLongest ? `longest ${dur(stats.absentLongest)}` : 'no detections' },
    { label: 'More than one face', value: String(stats.multi), note: stats.multi === 1 ? 'episode' : 'episodes' },
    { label: 'Head movement', value: stats.turns === null ? '—' : String(stats.turns), note: stats.turns === null ? 'no detector data' : sample ? (stats.turns === 1 ? 'sample event' : 'sample events') : (stats.turns === 1 ? 'event' : 'events') }
  ]

  return (
    <Shell right={<div className="no-print flex gap-2"><Button variant="secondary" onClick={() => window.print()} aria-label="Print report" icon={<Printer size={16} />} className="py-1.5"><span className="hidden sm:inline">Print</span></Button><Button variant="secondary" onClick={download} aria-label="Download JSON report" icon={<Download size={16} />} className="py-1.5"><span className="hidden sm:inline">Download log</span></Button></div>}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">Session summary</h1>
          <p className="mt-1 text-graphite">{s.candidate.name}{s.candidate.studentId ? ` · ${s.candidate.studentId}` : ''}{s.exam ? ` · ${s.exam.title}` : ''}</p>
        </div>
        <Badge tone={sample || detectorWaiting ? 'caution' : 'ok'}>{sourceLabel[s.source]}</Badge>
      </div>
      {sample && <p className="mt-4 rounded-lg bg-caution/10 px-3.5 py-2.5 text-sm"><strong>This report is built from sample data.</strong> The events and values are scripted examples, not camera detections.</p>}
      {s.source === 'live-detector' && <p className="mt-4 rounded-lg bg-ok/10 px-3.5 py-2.5 text-sm"><strong>Local visual tracking processed frames.</strong> Results reflect face counts, sustained head turns, and restricted-item detections on this device. No person was identified, and video was never recorded or uploaded.</p>}
      {detectorWaiting && <p className="mt-4 rounded-lg bg-caution/10 px-3.5 py-2.5 text-sm"><strong>No detector results were processed.</strong> This report contains no face-detection results and does not verify a person’s identity.{s.source === 'detector-error' && s.detectorError ? ` Detector error: ${s.detectorError}` : ''}</p>}
      {s.source === 'live-detector' && s.detectorError && <p className="mt-4 rounded-lg bg-caution/10 px-3.5 py-2.5 text-sm"><strong>Detection stopped before the session ended.</strong> This report contains only the frames processed before the error: {s.detectorError}</p>}

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(c => (
          <div key={c.label} className="panel p-4">
            <p className="text-sm text-graphite">{c.label}</p>
            <p className="tnum mt-1 font-display text-3xl font-bold">{c.value}</p>
            <p className="text-sm text-graphite">{c.note}</p>
          </div>
        ))}
      </div>

      <section className="panel mt-6 p-5">
        <h2 className="font-display text-xl font-bold">Where the flags fall</h2>
        <p className="mb-4 mt-1 text-sm text-graphite">Green is time with nothing flagged. Each mark is one flag at its moment in the exam.</p>
        <SessionStrip events={s.events} totalSec={total} />
      </section>

      <section className="mt-8 grid gap-8 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-bold">Flag timeline</h2>
            <div className="no-print flex flex-wrap gap-1.5" role="group" aria-label="Filter flags">
              {(['all', 'multiple-faces', 'face-absent', ...(stats.turns !== null ? ['head-turn' as const] : []), ...(stats.objects !== null ? ['object-detected' as const] : [])] as const).map(k => (
                <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} className={`rounded-full px-3 py-1 text-sm font-semibold ${filter === k ? 'bg-ink text-chalk' : `border border-line ${k === 'all' ? '' : 'hover:border-ink'}`}`}>
                  {k === 'all' ? 'All' : EVENT_META[k].label}
                </button>
              ))}
            </div>
          </div>
          <Timeline events={shown} />
        </div>

        <aside className="space-y-4 self-start">
          <div className="panel p-5">
            <span className={`mb-3 grid h-10 w-10 place-items-center rounded-xl ${toneSoft.ok}`}><UserCheck size={20} /></span>
            <h2 className="font-display text-lg font-bold">For the reviewer</h2>
            <p className="mt-1.5 text-[15px] leading-relaxed text-graphite">A flag means something looked different from the usual setup. Looking away, a gap in frame or a second person passing the doorway can all have ordinary causes. Please check the context before acting on any flag.</p>
          </div>
          <div className="no-print flex flex-col gap-2">
            <Button onClick={reset} icon={<Home size={16} />}>Back to start</Button>
          </div>
        </aside>
      </section>
    </Shell>
  )
}
