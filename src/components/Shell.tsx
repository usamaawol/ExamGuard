import { ReactNode } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Logo } from './ui'
import { useSession } from '../lib/session'

export function Shell({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const { reset } = useSession()
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-paper/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo onClick={reset} />
          {right}
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-4 text-sm text-graphite sm:px-6">
          <ShieldCheck size={16} className="shrink-0 text-ok" />
          Camera video stays in this browser tab. It is not recorded, stored or uploaded.
        </div>
      </footer>
    </div>
  )
}
