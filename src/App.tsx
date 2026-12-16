import { lazy, Suspense, useEffect } from 'react'
import { useSession } from './lib/session'

const Welcome = lazy(() => import('./pages/Welcome'))
const Setup = lazy(() => import('./pages/Setup'))
const CameraCheck = lazy(() => import('./pages/CameraCheck'))
const Monitor = lazy(() => import('./pages/Monitor'))
const Summary = lazy(() => import('./pages/Summary'))

export default function App() {
  const { route, candidate, camera, summary, go } = useSession()
  // Guard rails so a refreshed or hand-typed URL can't land on a page missing its data.
  const ready = candidate.name && candidate.studentId && candidate.examId
  useEffect(() => {
    if (route === 'monitor' && ready && !camera.stream) go('camera')
  }, [route, ready, camera.stream, go])
  const page = route === 'camera' && !ready
    ? <Setup />
    : route === 'monitor' && (!ready || !camera.stream)
      ? ready ? <CameraCheck /> : <Setup />
      : route === 'summary' && !summary
        ? <Welcome />
        : { welcome: <Welcome />, setup: <Setup />, camera: <CameraCheck />, monitor: <Monitor />, summary: <Summary /> }[route]
  return <Suspense fallback={<div className="grid min-h-screen place-items-center text-sm text-graphite">Loading page…</div>}>{page}</Suspense>
}
