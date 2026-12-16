import { FormEvent, useState } from 'react'
import { ArrowRight, Clock, MapPin } from 'lucide-react'
import { Shell } from '../components/Shell'
import { Button, Field, inputCls, Steps } from '../components/ui'
import { useSession } from '../lib/session'
import { EXAMS } from '../data/mock'

const RULES = [
  'I will stay in view of the camera for the whole exam.',
  'I will take the exam alone, in a room with no one else.',
  'I understand that Live detection analyzes camera frames on this device in memory, and that no video is recorded, uploaded or stored.'
]

export default function Setup() {
  const { candidate, setCandidate, go } = useSession()
  const [form, setForm] = useState(candidate)
  const [agreed, setAgreed] = useState<boolean[]>(RULES.map(() => false))
  const [tried, setTried] = useState(false)

  const errors = {
    name: form.name.trim().length < 3 ? 'Enter your full name.' : '',
    studentId: !/^[A-Za-z0-9/\-]{4,}$/.test(form.studentId.trim()) ? 'Enter your student ID, for example UGR/1234/14.' : '',
    examId: !form.examId ? 'Choose the exam you are sitting.' : '',
    rules: agreed.every(Boolean) ? '' : 'Confirm all three statements to continue.'
  }
  const exam = EXAMS.find(e => e.id === form.examId)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (Object.values(errors).some(Boolean)) return
    setCandidate({ name: form.name.trim(), studentId: form.studentId.trim(), examId: form.examId })
    go('camera')
  }
  const show = (k: keyof typeof errors) => (tried ? errors[k] : '')

  return (
    <Shell right={<Steps current={1} />}>
      <form onSubmit={submit} noValidate className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">Tell us who is sitting the exam</h1>
          <p className="mt-2 text-graphite">These details label your session report. They stay in this browser tab.</p>
          <div className="mt-7 space-y-5">
            <Field label="Full name" error={show('name')}>
              <input className={inputCls} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} autoComplete="name" placeholder="As it appears on your student card" />
            </Field>
            <Field label="Student ID" error={show('studentId')}>
              <input className={inputCls} value={form.studentId} onChange={e => setForm({ ...form, studentId: e.target.value })} placeholder="UGR/1234/14" />
            </Field>
            <Field label="Exam" error={show('examId')}>
              <select className={inputCls} value={form.examId} onChange={e => setForm({ ...form, examId: e.target.value })}>
                <option value="">Choose an exam</option>
                {EXAMS.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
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
            {show('rules') && <p role="alert" className="mt-3 text-sm text-alarm">{errors.rules}</p>}
          </div>
          {exam && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-xl bg-ink/5 px-4 py-3 text-sm">
              <span className="inline-flex items-center gap-1.5"><Clock size={15} />{exam.durationMin} minutes</span>
              <span className="inline-flex items-center gap-1.5"><MapPin size={15} />{exam.room}</span>
            </div>
          )}
          <Button type="submit" icon={<ArrowRight size={18} />} className="w-full flex-row-reverse py-3">Continue to camera check</Button>
        </div>
      </form>
    </Shell>
  )
}
