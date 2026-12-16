import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraStatus = 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable' | 'busy' | 'disconnected'

export function useCamera() {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [status, setStatus] = useState<CameraStatus>('idle')
  const ref = useRef<MediaStream | null>(null)
  const requestId = useRef(0)
  const requesting = useRef(false)

  const stop = useCallback(() => {
    requestId.current += 1
    requesting.current = false
    const current = ref.current
    ref.current = null
    current?.getTracks().forEach(t => t.stop())
    setStream(null)
    setStatus('idle')
  }, [])

  const request = useCallback(async () => {
    if (ref.current || requesting.current) return
    if (!navigator.mediaDevices?.getUserMedia) { setStatus('unavailable'); return }
    requesting.current = true
    const id = ++requestId.current
    setStatus('requesting')
    try {
      // video only: no audio, no recording. The stream is attached to a <video> element and nothing else.
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      if (id !== requestId.current) {
        s.getTracks().forEach(t => t.stop())
        return
      }
      ref.current = s
      const onEnded = () => {
        if (ref.current !== s) return
        ref.current = null
        s.getTracks().forEach(t => { if (t.readyState === 'live') t.stop() })
        setStream(null)
        setStatus('disconnected')
      }
      s.getVideoTracks().forEach(t => t.addEventListener('ended', onEnded, { once: true }))
      setStream(s)
      setStatus('granted')
    } catch (e) {
      if (id === requestId.current) {
        const name = (e as DOMException).name
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotReadableError' ? 'busy' : 'unavailable')
      }
    } finally {
      if (id === requestId.current) requesting.current = false
    }
  }, [])

  useEffect(() => () => {
    requestId.current += 1
    requesting.current = false
    const current = ref.current
    ref.current = null
    current?.getTracks().forEach(t => t.stop())
  }, [])

  return { stream, status, request, stop }
}
