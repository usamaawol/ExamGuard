import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useCamera } from './useCamera'
import { MediaPipeVisionDetector } from './detector'
import type { Candidate, SessionSummary } from '../types'
import { sampleSummary } from '../data/mock'

export type Route = 'welcome' | 'setup' | 'camera' | 'monitor' | 'summary'
const ROUTES: Route[] = ['welcome', 'setup', 'camera', 'monitor', 'summary']

interface Ctx {
  route: Route
  go: (r: Route) => void
  candidate: Candidate
  setCandidate: (c: Candidate) => void
  camera: ReturnType<typeof useCamera>
  detector: MediaPipeVisionDetector
  summary: SessionSummary | null
  finish: (s: SessionSummary) => void
  openSampleReport: () => void
  reset: () => void
}

const SessionCtx = createContext<Ctx | null>(null)
export const useSession = () => {
  const c = useContext(SessionCtx)
  if (!c) throw new Error('useSession outside provider')
  return c
}

const empty: Candidate = { name: '', studentId: '', examId: '' }
const fromHash = (): Route => {
  const h = window.location.hash.replace('#/', '') as Route
  return ROUTES.includes(h) ? h : 'welcome'
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(fromHash)
  const [candidate, setCandidate] = useState<Candidate>(empty)
  const [summary, setSummary] = useState<SessionSummary | null>(null)
  const [detector] = useState(() => new MediaPipeVisionDetector())
  const camera = useCamera()
  const previousRoute = useRef(route)

  useEffect(() => () => detector.dispose(), [detector])

  const go = useCallback((r: Route) => {
    window.location.hash = `/${r}`
    setRoute(r)
    window.scrollTo({ top: 0 })
  }, [])

  useEffect(() => {
    const onHash = () => setRoute(fromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (previousRoute.current === 'monitor' && route !== 'monitor' && camera.stream) camera.stop()
    previousRoute.current = route
  }, [route, camera.stop, camera.stream])

  const finish = (s: SessionSummary) => { detector.dispose(); camera.stop(); setSummary(s); go('summary') }
  const openSampleReport = () => { setSummary(sampleSummary); go('summary') }
  const reset = () => { camera.stop(); setCandidate(empty); setSummary(null); go('welcome') }

  return (
    <SessionCtx.Provider value={{ route, go, candidate, setCandidate, camera, detector, summary, finish, openSampleReport, reset }}>
      {children}
    </SessionCtx.Provider>
  )
}
