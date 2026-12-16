import { FormEvent, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Shell } from '../components/Shell'
import { Button, Field, inputCls, Steps } from '../components/ui'
import { useSession } from '../lib/session'

const RULES = [
  'I will stay in view of the camera for the whole exam.',
  'I will take the exam alone, in a room with no one else.',
  'I understand that Live detection analyzes camera frames on this device in memory, and that no video is recorded, uploaded or stored.'
]

export default function Setup() {
  const { candidate, setCandidate, go } = useSession()
  const [form, setForm] = useState({ name: candidate.name, studentId: candidate.studentId ?? '' })
  const [agreed, setAgreed] = useState<boolean[]>(RULES.map(() => false))
  const [tried, setTried] = useState(false)

  const nameError = !form.name.trim() ? 'Enter your full name.' : ''

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (nameError) return
    const trimmedId = form.studentId.trim()
    setCandidate({ name: form.name.trim(), ...(trimmedId ? { studentId: trimmedId } : {}) })
    go('camera')
  }

  return (
    <Shell right={<Steps current={1} />}>
      <form onSubmit={submit} noValidate className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">Set up your exam session</h1>
          <p className="mt-2 text-graphite">These details label your session report. They stay in this browser tab.</p>
          <div className="mt-7 space-y-5">
            <Field label="Full name" error={tried ? nameError : ''}>
              <input className={inputCls} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} autoComplete="name" placeholder="As it appears on your student card" required />
            </Field>
            <Field label="Student ID" hint="Optional">
              <input className={inputCls} value={form.studentId} onChange={e => setForm({ ...form, studentId: e.target.value })} placeholder="UGR/1234/14" />
            </Field>
          </div>
        </div>

        <div className="space-y-5 lg:pt-[4.6rem]">
          <div className="panel p-5">
            <h2 className="font-display text-lg font-bold">Before you start</h2>
            <div className="mt-3 space-y-3">
              {RULES.map((r, i) => (
                <label key={r} className="flex cursor-pointer items-start gap-3 text-[15px] leading-snug">
                  <input type="checkbox" checked={agreed[i]} onChange={() => setAgreed(agreed.map((v, j) => (j === i ? !v : v)))} className="mt-0.5 h-4 w-4 shrink-0 accent-[#14213D]" />
                  {r}
                </label>
              ))}
            </div>
          </div>
          <Button type="submit" icon={<ArrowRight size={18} />} className="w-full flex-row-reverse py-3">Continue</Button>
        </div>
      </form>
    </Shell>
  )
}
