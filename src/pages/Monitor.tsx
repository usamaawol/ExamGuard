import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, FlaskConical, Radio, Square, Timer } from 'lucide-react'
import { Shell } from '../components/Shell'
import { Viewfinder } from '../components/Viewfinder'
import { AlertBanner, DiagnosticsPanel, FaceStatus, HeadPose, SampleBadge, VisualTrackingCard } from '../components/Indicators'
import { Timeline } from '../components/Timeline'
import { Badge, Button } from '../components/ui'
import { EVENT_META } from '../components/eventMeta'
import { useSession } from '../lib/session'
import { PITCH_LIMIT, YAW_LIMIT } from '../lib/detector'
import type { SampleFrame, VisionDiagnostics, VisionFrame } from '../lib/detector'
import { EXAMS, sampleFrame } from '../data/mock'
import { mmss } from '../lib/format'
import type { EventKind, SessionEvent } from '../types'

type Mode = 'sample' | 'live'
const ALL_EVENT_KINDS: EventKind[] = ['multiple-faces', 'face-absent', 'head-turn', 'object-detected']
const HEAD_TURN_HOLD_MS = 1500

const classifySample = (frame: SampleFrame): EventKind[] => {
  const kinds: EventKind[] = []
  if (frame.faceCount === 0) kinds.push('face-absent')
  if (frame.faceCount > 1) kinds.push('multiple-faces')
  if (frame.faceCount === 1 && (Math.abs(frame.yaw) > YAW_LIMIT || Math.abs(frame.pitch) > PITCH_LIMIT)) kinds.push('head-turn')
  return kinds
}

export default function Monitor() {
  const { camera, candidate, detector, finish } = useSession()
  const exam = EXAMS.find(e => e.id === candidate.examId)!
  const [mode, setMode] = useState<Mode>('live')
  const [speed, setSpeed] = useState(1)
  const [sample, setSample] = useState<SampleFrame | null>(null)
  const [visionFrame, setVisionFrame] = useState<VisionFrame | null>(null)
  const [panelFrame, setPanelFrame] = useState<VisionFrame | null>(null)
  const [detectorStatus, setDetectorStatus] = useState<'idle' | 'initializing' | 'ready' | 'running' | 'error'>('idle')
  const [detectorError, setDetectorError] = useState<string | null>(null)
  const [diagnostics, setDiagnostics] = useState<VisionDiagnostics | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [events, setEvents] = useState<SessionEvent[]>([])
  const [dismissed, setDismissed] = useState<string[]>([])
  const [peopleChange, setPeopleChange] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)

  const open = useRef<Partial<Record<EventKind, string>>>({})
  const counter = useRef(0)
  const startedAt = useRef(new Date().toISOString())
  const elapsedRef = useRef(0)
  const detectorProcessedFrame = useRef(false)
  const headTurnSinceMs = useRef<number | null>(null)
  const peopleChangeTimeout = useRef<number | null>(null)
  const lastPanelSyncMs = useRef(0)
  const lastPanelCounts = useRef({ faces: -1, hands: -1, objects: -1, flagged: -1 })

  useEffect(() => () => {
    if (peopleChangeTimeout.current !== null) window.clearTimeout(peopleChangeTimeout.current)
  }, [])

  const recordEvents = useCallback((activeKinds: EventKind[], t: number) => {
    const active = new Set(activeKinds)
    ALL_EVENT_KINDS.forEach(kind => {
      const id = open.current[kind]
      if (active.has(kind) && !id) {
        const nextId = `e${++counter.current}`
        open.current[kind] = nextId
        setEvents(current => [...current, { id: nextId, kind, startSec: t, durationSec: null }])
      } else if (!active.has(kind) && id) {
        delete open.current[kind]
        setEvents(current => current.map(event => (
          event.id === id ? { ...event, durationSec: Math.max(1, t - event.startSec) } : event
        )))
      }
    })
  }, [])

  const stepSample = useCallback((frame: SampleFrame, t: number) => {
    setSample(frame)
    recordEvents(classifySample(frame), t)
  }, [recordEvents])

  const stepLive = useCallback((frame: VisionFrame, t: number) => {
    detectorProcessedFrame.current = true
    setDetectorError(null)
    setVisionFrame(frame)
    setDetectorStatus(current => current === 'running' ? current : 'running')

    const now = performance.now()
    const flaggedCount = frame.objects.filter(o => o.flagged).length
    const prev = lastPanelCounts.current
    const countsChanged =
      prev.faces !== frame.faces.length
      || prev.hands !== frame.hands.length
      || prev.objects !== frame.objects.length
      || prev.flagged !== flaggedCount
    if (countsChanged || now - lastPanelSyncMs.current >= 250) {
      lastPanelSyncMs.current = now
      lastPanelCounts.current = {
        faces: frame.faces.length,
        hands: frame.hands.length,
        objects: frame.objects.length,
        flagged: flaggedCount
      }
      setPanelFrame(frame)
    }

    if (frame.personChanges.length > 0) {
      setPeopleChange(frame.personChanges.map(change => (
        `Person ${change.id + 1} ${change.type} ${change.type === 'entered' ? 'view' : 'the view'}`
      )).join(' · '))
      if (peopleChangeTimeout.current !== null) window.clearTimeout(peopleChangeTimeout.current)
      peopleChangeTimeout.current = window.setTimeout(() => setPeopleChange(null), 2500)
    }

    const kinds: EventKind[] = []
    if (frame.faces.length === 0) {
      kinds.push('face-absent')
      headTurnSinceMs.current = null
    } else if (frame.faces.length > 1) {
      kinds.push('multiple-faces')
      headTurnSinceMs.current = null
    } else {
      const pose = frame.faces[0]?.pose
      const turned = pose ? (Math.abs(pose.yaw) > YAW_LIMIT || Math.abs(pose.pitch) > PITCH_LIMIT) : false
      if (turned) {
        if (headTurnSinceMs.current === null) headTurnSinceMs.current = frame.timestampMs
        if (frame.timestampMs - headTurnSinceMs.current >= HEAD_TURN_HOLD_MS) {
          kinds.push('head-turn')
        }
      } else {
        headTurnSinceMs.current = null
      }
    }

    if (frame.objects.some(obj => obj.flagged)) {
      kinds.push('object-detected')
    }

    recordEvents(kinds, t)
  }, [recordEvents])

  const closeOpen = useCallback((t: number) => {
    const ids = Object.values(open.current)
    open.current = {}
    headTurnSinceMs.current = null
    setEvents(current => current.map(event => (
      ids.includes(event.id) ? { ...event, durationSec: Math.max(1, t - event.startSec) } : event
    )))
  }, [])

  useEffect(() => {
    if (mode !== 'sample') return
    const id = window.setInterval(() => {
      for (let i = 0; i < speed; i++) {
        elapsedRef.current += 1
        stepSample(sampleFrame(elapsedRef.current), elapsedRef.current)
      }
      setElapsed(elapsedRef.current)
    }, 1000)
    return () => window.clearInterval(id)
  }, [mode, speed, stepSample])

  useEffect(() => {
    if (mode !== 'live') return
    const clockId = window.setInterval(() => {
      elapsedRef.current += 1
      setElapsed(elapsedRef.current)
    }, 1000)
    if (!video || !camera.stream) {
      setDetectorStatus('initializing')
      return () => window.clearInterval(clockId)
    }

    let cancelled = false
    setVisionFrame(null)
    setPanelFrame(null)
    lastPanelSyncMs.current = 0
    lastPanelCounts.current = { faces: -1, hands: -1, objects: -1, flagged: -1 }
    setDiagnostics({
      face: { status: 'loading', lastInferenceMs: null, error: null },
      hands: { status: 'loading', lastInferenceMs: null, error: null },
      objects: { status: 'loading', lastInferenceMs: null, error: null },
      initializationMs: 0
    })
    setDetectorStatus('initializing')
    detector.start(
      video,
      readyDiag => {
        if (cancelled) return
        setDiagnostics(readyDiag)
        setDetectorStatus(current => current === 'initializing' ? 'ready' : current)
      },
      frame => { if (!cancelled) stepLive(frame, elapsedRef.current) },
      error => {
        if (cancelled) return
        closeOpen(elapsedRef.current)
        setVisionFrame(null)
        setDiagnostics({
          face: { status: 'error', lastInferenceMs: null, error: error.message },
          hands: { status: 'error', lastInferenceMs: null, error: error.message },
          objects: { status: 'error', lastInferenceMs: null, error: error.message },
          initializationMs: 0
        })
        setDetectorStatus('error')
        setDetectorError(error.message)
      }
    )

    return () => {
      cancelled = true
      window.clearInterval(clockId)
      detector.stop()
    }
  }, [mode, video, camera.stream, detector, retryToken, stepLive, closeOpen])

  const switchMode = (nextMode: Mode) => {
    if (nextMode === mode) return
    closeOpen(elapsedRef.current)
    open.current = {}
    setEvents([])
    setDismissed([])
    setSample(null)
    setVisionFrame(null)
    setPanelFrame(null)
    lastPanelSyncMs.current = 0
    lastPanelCounts.current = { faces: -1, hands: -1, objects: -1, flagged: -1 }
    setDetectorError(null)
    setPeopleChange(null)
    setDiagnostics(null)
    detectorProcessedFrame.current = false
    setDetectorStatus('idle')
    setMode(nextMode)
  }

  const remaining = exam.durationMin * 60 - elapsed
  const active = events.filter(event => (
    event.durationSec === null && !dismissed.includes(event.id)
  ))
  const activePanelFrame = panelFrame ?? visionFrame
  const faceCount = mode === 'sample'
    ? sample?.faceCount ?? null
    : diagnostics?.face.status === 'error'
      ? null
      : activePanelFrame?.faces.length ?? null
  const handCount = diagnostics?.hands.status === 'ready' ? activePanelFrame?.hands.length ?? null : null
  const objectCount = diagnostics?.objects.status === 'ready' ? activePanelFrame?.objects.length ?? null : null
  const flaggedObjectCount = diagnostics?.objects.status === 'ready'
    ? activePanelFrame?.objects.filter(o => o.flagged).length ?? 0
    : 0
  const hasFlaggedObject = mode === 'live' && flaggedObjectCount > 0
  const worst = hasFlaggedObject
    ? 'alarm'
    : faceCount === null
      ? 'ink'
      : faceCount > 1
        ? 'alarm'
        : faceCount === 0
          ? 'caution'
          : 'ink'

  const livePoseSample: SampleFrame | null = activePanelFrame
    ? {
        faceCount: activePanelFrame.faces.length,
        yaw: activePanelFrame.faces[0]?.pose?.yaw ?? 0,
        pitch: activePanelFrame.faces[0]?.pose?.pitch ?? 0
      }
    : null

  const waiting = mode === 'sample'
    ? 'Scripted sample values will appear shortly.'
    : detectorStatus === 'error'
      ? 'The local detector could not start. Retry to try again.'
      : detectorStatus === 'ready'
        ? 'Detector ready; waiting for the first camera frame…'
        : detectorStatus === 'initializing'
            ? (diagnostics?.loadingStage || 'Loading the local face model and shared WASM runtime…')
        : detectorStatus === 'running' && diagnostics?.face.status === 'error'
            ? 'Face detection failed; checking other available local detectors.'
          : 'Starting the local vision detector…'
  const waitingTitle = mode === 'sample' ? 'Starting sample data' : 'Waiting for detector'

  const end = () => {
    const t = elapsedRef.current
    const ids = Object.values(open.current)
    const done = events.map(event => (
      ids.includes(event.id) || event.durationSec === null
        ? { ...event, durationSec: Math.max(1, t - event.startSec) }
        : event
    ))
    const source = mode === 'sample'
      ? 'sample-run'
      : detectorProcessedFrame.current
        ? 'live-detector'
        : detectorStatus === 'error' || detectorError
          ? 'detector-error'
          : 'detector-waiting'
    finish({
      candidate,
      exam,
      startedAt: startedAt.current,
      elapsedSec: t,
      events: done,
      source,
      ...(detectorError ? { detectorError } : {})
    })
  }

  return (
    <Shell right={
      <div className="flex items-center gap-2 sm:gap-3">
        <span className={`tnum inline-flex items-center gap-1.5 rounded-lg bg-ink/5 px-3 py-1.5 text-sm font-semibold ${remaining < 300 ? 'text-alarm' : ''}`}><Timer size={15} />{mmss(remaining)}<span className="hidden font-normal text-graphite sm:inline">left</span></span>
        <Button variant="danger" onClick={() => setConfirming(true)} icon={<Square size={14} />} className="py-1.5">End exam</Button>
      </div>
    }>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">{exam.title}</h1>
          <p className="text-graphite">{candidate.name} · {candidate.studentId}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-paper p-0.5 text-sm font-semibold" role="group" aria-label="Data source">
            {([['sample', 'Sample data', FlaskConical], ['live', 'Live detection', Radio]] as const).map(([key, label, Icon]) => (
              <button key={key} onClick={() => switchMode(key)} aria-pressed={mode === key} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${mode === key ? 'bg-ink text-chalk' : 'text-graphite hover:text-ink'}`}><Icon size={14} />{label}</button>
            ))}
          </div>
          {mode === 'sample' && (
            <select value={speed} onChange={event => setSpeed(Number(event.target.value))} aria-label="Sample speed" className="rounded-lg border border-line bg-paper px-2.5 py-2 text-sm font-semibold">
              <option value={1}>1× speed</option><option value={10}>10× speed</option><option value={30}>30× speed</option>
            </select>
          )}
        </div>
      </div>
      <p className="mb-4 text-xs text-graphite">Changing the data source clears the current flag timeline so sample and live results are never mixed.</p>

      {mode === 'sample' ? (
        <p className="mb-5 rounded-lg bg-caution/10 px-3.5 py-2.5 text-sm text-ink"><strong>Sample data.</strong> Face, head and flag values on this page come from a repeating script, not from your camera. Your video is real, and it is not analyzed.</p>
      ) : (
        <p className="mb-5 rounded-lg bg-ok/10 px-3.5 py-2.5 text-sm text-ink"><strong>Local visual tracking.</strong> Camera frames are analyzed on this device in memory for face landmarks, approximate gaze, head pose, hands, and phones/materials. Video is never recorded, stored, or uploaded.</p>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.7fr_1fr]">
        <div className="space-y-4">
          <Viewfinder
            stream={camera.stream}
            onVideo={setVideo}
            edge={worst === 'ink' ? 'ink' : worst}
            visionFrame={mode === 'live' ? visionFrame : null}
          >
            <span className="absolute left-6 top-6 flex flex-wrap items-center gap-2">
              <Badge tone="ok" icon={<span className="h-1.5 w-1.5 rounded-full bg-ok" />}>Camera on</Badge>
              {mode === 'sample' && <SampleBadge />}
              {mode === 'live' && detectorStatus === 'running' && <Badge tone="ok">Live tracking</Badge>}
              {mode === 'live' && detectorStatus === 'initializing' && <Badge tone="neutral">Loading models</Badge>}
              {mode === 'live' && detectorStatus === 'ready' && <Badge tone="neutral">Waiting for first frame</Badge>}
            </span>
            <span className="tnum absolute bottom-5 right-6 rounded-full bg-ink/70 px-2.5 py-1 text-xs font-semibold text-chalk">{mmss(elapsed)} elapsed</span>
          </Viewfinder>
          {mode === 'live' && (detectorStatus === 'error' || Object.values(diagnostics ?? {}).some(state => (
            typeof state === 'object' && state.status === 'error'
          ))) && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-alarm/10 px-3.5 py-2.5 text-sm text-alarm">
              <span>{detectorError || 'One or more local detectors failed. Other ready detectors can continue.'}</span>
              <Button variant="secondary" onClick={() => {
                detector.dispose()
                setRetryToken(token => token + 1)
              }}>Retry detector</Button>
            </div>
          )}
          <div className="space-y-2.5">
            {active.map(event => <AlertBanner key={event.id} kind={event.kind} sinceSec={event.startSec} nowSec={elapsed} onAcknowledge={() => setDismissed(current => [...current, event.id])} />)}
          </div>
        </div>

        <div className="space-y-4">
          <FaceStatus faceCount={faceCount} waitingNote={waiting} waitingTitle={waitingTitle} />
          {mode === 'live' && peopleChange && (
            <p aria-live="polite" className="rounded-lg bg-sky-600/10 px-3 py-2 text-sm text-sky-900">{peopleChange}</p>
          )}
          <HeadPose frame={mode === 'sample' ? sample : livePoseSample} />
          {mode === 'live' && <VisualTrackingCard frame={activePanelFrame} />}
          {mode === 'live' && (
            <DiagnosticsPanel
              diagnostics={activePanelFrame?.diagnostics ?? diagnostics}
              faceCount={faceCount}
              handCount={handCount}
              objectCount={objectCount}
              flaggedObjectCount={flaggedObjectCount}
              fps={activePanelFrame?.fps ?? null}
              inferenceMs={activePanelFrame?.inferenceMs ?? null}
            />
          )}
          <div className="panel grid grid-cols-2 divide-x divide-y divide-line p-1 text-center sm:grid-cols-4 sm:divide-y-0">
            {ALL_EVENT_KINDS.map(kind => {
              const isSampleOnly = mode === 'sample' && kind === 'object-detected'
              return (
                <div key={kind} className="px-2 py-3">
                  <p className="tnum font-display text-2xl font-bold">{isSampleOnly ? '—' : events.filter(event => event.kind === kind).length}</p>
                  <p className="text-xs text-graphite">{EVENT_META[kind].label}</p>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-center gap-2"><Activity size={18} /><h2 className="font-display text-xl font-bold">Flag timeline</h2></div>
        <Timeline events={events} newestFirst />
      </section>

      {confirming && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4" role="dialog" aria-modal="true" aria-labelledby="end-title">
          <div className="w-full max-w-md rounded-2xl bg-paper p-6 shadow-xl">
            <h2 id="end-title" className="font-display text-2xl font-bold">End your exam?</h2>
            <p className="mt-2 text-graphite">Your camera turns off and you see the session summary. You can’t return to the exam.</p>
            <div className="mt-6 flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirming(false)}>Keep working</Button>
              <Button variant="danger" onClick={end}>End exam</Button>
            </div>
          </div>
        </div>
      )}
    </Shell>
  )
}
