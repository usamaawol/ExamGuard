import { ArrowRight, FileText, Flag, Hand, VideoOff } from 'lucide-react'
import { Shell } from '../components/Shell'
import { Button } from '../components/ui'
import { useSession } from '../lib/session'

const principles = [
  { Icon: VideoOff, title: 'Nothing is recorded', text: 'Live detection analyzes camera frames on this device in memory. No video or images are saved or sent.' },
  { Icon: Flag, title: 'Faces are counted', text: 'Live detection checks whether zero, one or multiple faces are visible. It does not identify a person or measure head movement.' },
  { Icon: Hand, title: 'People decide', text: 'A flag is a prompt for an invigilator to look closer. It is never a verdict.' }
]

export default function Welcome() {
  const { go, openSampleReport } = useSession()
  return (
    <Shell>
      <section className="grid items-center gap-10 py-6 lg:grid-cols-[1.15fr_1fr] lg:py-14">
        <div>
          <h1 className="font-display text-4xl font-bold leading-[1.05] sm:text-5xl lg:text-6xl">Proctoring you can explain to the student.</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-graphite">ExamGuard follows a short list of visible signals during an exam and records each flag with its time and length. Every number on screen says where it came from.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button onClick={() => go('setup')} icon={<ArrowRight size={18} />} className="flex-row-reverse px-5 py-3 text-base">Set up your exam</Button>
            <Button variant="secondary" onClick={openSampleReport} icon={<FileText size={18} />} className="px-5 py-3 text-base">See a sample report</Button>
          </div>
        </div>

        <div className="panel p-4 sm:p-5" aria-hidden>
          <div className="relative aspect-video overflow-hidden rounded-xl bg-ink">
            <div className="ruler-x absolute inset-x-8 top-3 h-2 opacity-70" /><div className="ruler-x absolute inset-x-8 bottom-3 h-2 opacity-70" />
            <div className="ruler-y absolute inset-y-8 left-3 w-2 opacity-70" /><div className="ruler-y absolute inset-y-8 right-3 w-2 opacity-70" />
            {['left-2 top-2 border-b-0 border-r-0 rounded-tl-lg', 'right-2 top-2 border-b-0 border-l-0 rounded-tr-lg', 'bottom-2 left-2 border-r-0 border-t-0 rounded-bl-lg', 'bottom-2 right-2 border-l-0 border-t-0 rounded-br-lg'].map(c => (
              <span key={c} className={`absolute h-7 w-7 border-[3px] border-chalk/80 ${c}`} />
            ))}
            <svg viewBox="0 0 200 112" className="absolute inset-0 h-full w-full">
              <ellipse cx="100" cy="52" rx="22" ry="29" fill="none" stroke="#ECEFF3" strokeOpacity=".7" strokeWidth="1.5" strokeDasharray="4 4" />
              <path d="M52 112c4-24 24-34 48-34s44 10 48 34" fill="none" stroke="#ECEFF3" strokeOpacity=".35" strokeWidth="1.5" />
            </svg>
            <span className="absolute bottom-5 left-6 rounded-full bg-chalk/90 px-2.5 py-1 text-xs font-semibold text-ink">Illustration</span>
          </div>
          <div className="mt-5">
            <div className="mb-2 flex justify-between text-sm font-semibold"><span>Sample head movement</span><span className="text-graphite">Illustration</span></div>
            <div className="relative h-3 rounded-full bg-ink/5">
              <div className="absolute inset-y-0 left-[28%] right-[28%] rounded-full bg-ok/15" />
              <div className="absolute inset-y-0 left-1/2 w-px bg-ink/30" />
              <div className="absolute top-1/2 h-5 w-1.5 -translate-y-1/2 animate-sweep rounded-full bg-ink" />
            </div>
          </div>
        </div>
      </section>

      <section className="mt-6 grid gap-4 md:grid-cols-3">
        {principles.map(({ Icon, title, text }) => (
          <div key={title} className="rounded-2xl border border-line p-5">
            <Icon size={22} className="text-ink" />
            <h2 className="mt-3 font-display text-xl font-bold">{title}</h2>
            <p className="mt-1.5 leading-relaxed text-graphite">{text}</p>
          </div>
        ))}
      </section>
    </Shell>
  )
}
