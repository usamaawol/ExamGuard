import { useEffect, useState } from 'react'
import { ArrowRight, Camera, CheckCircle2, Lock, RefreshCw } from 'lucide-react'
import { Shell } from '../components/Shell'
import { Viewfinder } from '../components/Viewfinder'
import { Badge, Button, Steps } from '../components/ui'
import { useSession } from '../lib/session'

const messages = {
  idle: { tone: 'neutral' as const, text: 'Camera off' },
  requesting: { tone: 'neutral' as const, text: 'Waiting for your browser…' },
  granted: { tone: 'ok' as const, text: 'Camera on' },
  denied: { tone: 'alarm' as const, text: 'Access blocked' },
  busy: { tone: 'alarm' as const, text: 'Camera in use' },
  unavailable: { tone: 'alarm' as const, text: 'No camera found' },
  disconnected: { tone: 'alarm' as const, text: 'Camera disconnected' }
}
const help: Record<string, string> = {
  denied: 'Your browser blocked the camera. Click the camera icon in the address bar, choose Allow, then select Try again.',
  busy: 'Another app is using the camera. Close it (for example a video call), then select Try again.',
  unavailable: 'No camera could be opened. Connect one, or open this page in a browser that supports camera access, then select Try again.',
  disconnected: 'The camera stopped unexpectedly. Reconnect it, then select Try again.'
}

export default function CameraCheck() {
  const { camera, detector, go } = useSession()
  const [checks, setChecks] = useState([false, false])
  const granted = camera.status === 'granted'
  const m = messages[camera.status]
  const items = ['My face sits inside the dashed guide.', 'My face is evenly lit and nothing covers it.']

  useEffect(() => {
    if (granted) {
      detector.preload()
    }
  }, [granted, detector])

  return (
    <Shell right={<Steps current={2} />}>
      <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">Check your camera</h1>
          <p className="mb-5 mt-2 text-graphite">Turn the camera on and frame yourself. This preview is the same view you will have during the exam.</p>
          <Viewfinder stream={camera.stream} guide emptyText={camera.status === 'requesting' ? 'Waiting for permission…' : 'Camera is off'}>
            <span className="absolute left-6 top-6"><Badge tone={m.tone}>{m.text}</Badge></span>
          </Viewfinder>
          {help[camera.status] && <p role="alert" className="mt-3 rounded-lg bg-alarm/10 px-3.5 py-2.5 text-sm text-alarm">{help[camera.status]}</p>}
        </div>

        <div className="space-y-5 lg:pt-[7.2rem]">
          <div className="panel p-5">
            <div className="flex items-start gap-3">
              <Lock size={18} className="mt-0.5 shrink-0 text-ok" />
              <p className="text-sm leading-relaxed text-graphite">Live detection analyzes frames on this device in memory. ExamGuard asks for video, not sound, and never records, stores or uploads it.</p>
            </div>
            {!granted ? (
              <Button onClick={camera.request} disabled={camera.status === 'requesting'} icon={['denied', 'busy', 'unavailable', 'disconnected'].includes(camera.status) ? <RefreshCw size={17} /> : <Camera size={17} />} className="mt-4 w-full">
                {['denied', 'busy', 'unavailable', 'disconnected'].includes(camera.status) ? 'Try again' : 'Turn on camera'}
              </Button>
            ) : (
              <Button variant="secondary" onClick={camera.stop} className="mt-4 w-full">Turn off camera</Button>
            )}
          </div>

          <div className="panel p-5">
            <h2 className="font-display text-lg font-bold">Confirm your setup</h2>
            <p className="mt-1 text-sm text-graphite">You judge these two. Live detection counts faces during the exam; it does not identify anyone or check lighting and framing.</p>
            <div className="mt-3 space-y-3">
              {items.map((t, i) => (
                <label key={t} className={`flex items-start gap-3 text-[15px] leading-snug ${granted ? 'cursor-pointer' : 'opacity-50'}`}>
                  <input type="checkbox" disabled={!granted} checked={checks[i]} onChange={() => setChecks(checks.map((v, j) => (j === i ? !v : v)))} className="mt-0.5 h-4 w-4 shrink-0 accent-[#14213D]" />
                  {t}
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => { camera.stop(); go('setup') }}>Back</Button>
            <Button onClick={() => go('monitor')} disabled={!granted || !checks.every(Boolean)} icon={<ArrowRight size={18} />} className="flex-1 flex-row-reverse">Start exam</Button>
          </div>
          {granted && checks.every(Boolean) && <p className="flex items-center gap-1.5 text-sm text-ok"><CheckCircle2 size={15} />Ready when you are.</p>}
        </div>
      </div>
    </Shell>
  )
}
