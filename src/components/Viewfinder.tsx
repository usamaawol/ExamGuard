import { ReactNode, useEffect, useRef } from 'react'
import { CameraOff } from 'lucide-react'
import type { VisionFrame } from '../lib/detector'
import { OverlayLayer } from './OverlayLayer'

interface Props {
  stream: MediaStream | null
  children?: ReactNode
  /** Shows a framing oval to help the student centre themselves. It is a guide, not a detection result. */
  guide?: boolean
  onVideo?: (el: HTMLVideoElement | null) => void
  emptyText?: string
  edge?: 'ink' | 'alarm' | 'caution'
  visionFrame?: VisionFrame | null
}

const edgeCls = { ink: 'border-chalk/80', alarm: 'border-[#ff8a7e]', caution: 'border-[#f2c14e]' }

export function Viewfinder({ stream, children, guide, onVideo, emptyText = 'Camera is off', edge = 'ink', visionFrame }: Props) {
  const v = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (v.current) v.current.srcObject = stream
    onVideo?.(stream ? v.current : null)
  }, [stream, onVideo])

  const corner = `absolute h-7 w-7 border-[3px] ${edgeCls[edge]} transition-colors`
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-ink">
      {stream ? (
        <video ref={v} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" aria-label="Your camera preview" />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-chalk/70">
          <div className="flex flex-col items-center gap-2"><CameraOff size={30} /><span className="text-sm">{emptyText}</span></div>
        </div>
      )}
      {visionFrame && <OverlayLayer frame={visionFrame} />}
      <div className="ruler-x pointer-events-none absolute inset-x-8 top-3 h-2 opacity-70" />
      <div className="ruler-x pointer-events-none absolute inset-x-8 bottom-3 h-2 opacity-70" />
      <div className="ruler-y pointer-events-none absolute inset-y-8 left-3 w-2 opacity-70" />
      <div className="ruler-y pointer-events-none absolute inset-y-8 right-3 w-2 opacity-70" />
      <span className={`${corner} left-2 top-2 rounded-tl-lg border-b-0 border-r-0`} />
      <span className={`${corner} right-2 top-2 rounded-tr-lg border-b-0 border-l-0`} />
      <span className={`${corner} bottom-2 left-2 rounded-bl-lg border-r-0 border-t-0`} />
      <span className={`${corner} bottom-2 right-2 rounded-br-lg border-l-0 border-t-0`} />
      {guide && stream && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[68%] w-[30%] min-w-[110px] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-dashed border-chalk/70" />
      )}
      {children}
    </div>
  )
}
