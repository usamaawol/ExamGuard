import { memo } from 'react'
import { Flag } from 'lucide-react'
import type { SessionEvent } from '../types'
import { EVENT_META } from './eventMeta'
import { toneSoft, Badge } from './ui'
import { dur, mmss } from '../lib/format'

export const Timeline = memo(function Timeline({ events, newestFirst = false }: { events: SessionEvent[]; newestFirst?: boolean }) {
  const list = [...events].sort((a, b) => (newestFirst ? b.startSec - a.startSec : a.startSec - b.startSec))
  if (!list.length) {
    return (
      <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-line py-10 text-center text-graphite">
        <Flag size={22} />
        <p className="max-w-xs text-sm">No flags yet. When something needs a second look, it appears here with its time and length.</p>
      </div>
    )
  }
  return (
    <ol className="relative space-y-3 before:absolute before:bottom-3 before:left-[19px] before:top-3 before:w-px before:bg-line">
      {list.map(e => {
        const m = EVENT_META[e.kind]
        return (
          <li key={e.id} className="relative flex gap-3">
            <span className={`z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full border-4 border-paper ${toneSoft[m.tone]}`}><m.Icon size={16} /></span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-line bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{m.label}</p>
                <p className="text-sm text-graphite">{m.detail}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={e.durationSec === null ? 'alarm' : 'neutral'}>{dur(e.durationSec)}</Badge>
                <span className="tnum text-sm font-semibold">{mmss(e.startSec)}</span>
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
})

/** Whole-session strip: each flag is a mark positioned at its moment in the exam. */
export function SessionStrip({ events, totalSec }: { events: SessionEvent[]; totalSec: number }) {
  const col = { alarm: 'bg-alarm', caution: 'bg-caution', neutral: 'bg-graphite', ok: 'bg-ok' }
  return (
    <div>
      <div className="relative h-9 rounded-lg bg-ok/15">
        {events.map(e => (
          <span key={e.id} title={`${EVENT_META[e.kind].label} at ${mmss(e.startSec)}`} className={`absolute inset-y-0 rounded-sm ${col[EVENT_META[e.kind].tone]}`}
            style={{ left: `${(e.startSec / totalSec) * 100}%`, width: `max(5px, ${((e.durationSec ?? 5) / totalSec) * 100}%)` }} />
        ))}
      </div>
      <div className="tnum mt-1.5 flex justify-between text-xs text-graphite"><span>00:00</span><span>{mmss(totalSec / 2)}</span><span>{mmss(totalSec)}</span></div>
    </div>
  )
}
