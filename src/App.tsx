import { useEffect } from 'react'
import { useSession } from './lib/session'
import Welcome from './pages/Welcome'
import Setup from './pages/Setup'
import CameraCheck from './pages/CameraCheck'
import Monitor from './pages/Monitor'
import Summary from './pages/Summary'

export default function App() {
  const { route, candidate, camera, summary, go } = useSession()
  // Guard rails so a refreshed or hand-typed URL can't land on a page missing its data.
  const ready = candidate.name && candidate.studentId && candidate.examId
  useEffect(() => {
    if (route === 'monitor' && ready && !camera.stream) go('camera')
  }, [route, ready, camera.stream, go])
  if (route === 'camera' && !ready) return <Setup />
  if (route === 'monitor' && (!ready || !camera.stream)) return ready ? <CameraCheck /> : <Setup />
  if (route === 'summary' && !summary) return <Welcome />
  return { welcome: <Welcome />, setup: <Setup />, camera: <CameraCheck />, monitor: <Monitor />, summary: <Summary /> }[route]
}
