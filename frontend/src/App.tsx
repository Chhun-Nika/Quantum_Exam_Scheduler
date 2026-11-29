import { useEffect, useRef, useState } from 'react'
import type { Draft } from './configure-model'
import { exampleDraft, storageKey, toCase, validate, withDates } from './configure-model'
import { PreferencesEditor } from './preferences'
import { AvailabilityEditor, RoomsEditor } from './resources'
import { Directory, SessionsEditor } from './sessions'
import { Button, SectionCard } from './ui'
import { Sidebar, SummaryPanel } from './workspace'
import './styles.css'

type Method = 'cp_sat' | 'exact_search' | 'qaoa' | 'vqe'
type EligibilityReport = {
  logical_qubits: number
  quantum_qubit_budget: number
  methods: Record<Method, { eligible: boolean; reason?: { message: string } | null }>
}
const labels: Record<Method, string> = { cp_sat: 'CP-SAT', exact_search: 'Exact Search', qaoa: 'QAOA', vqe: 'VQE' }

function readDraft(): Draft {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved) return JSON.parse(saved) as Draft
  } catch {
    return exampleDraft()
  }
  return exampleDraft()
}

export function App() {
  const [draft, setDraft] = useState(readDraft)
  const [storageUnavailable, setStorageUnavailable] = useState(false)
  const [report, setReport] = useState<EligibilityReport>()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const eligibilityRequest = useRef<AbortController | null>(null)
  const state = validate(draft)
  const stage = report ? 'Generate' : 'Configure'

  useEffect(() => {
    const persist = () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(draft))
        return true
      } catch {
        return false
      }
    }
    const timer = window.setTimeout(() => setStorageUnavailable(!persist()), 500)
    const saveBeforeLeaving = () => { persist() }
    window.addEventListener('pagehide', saveBeforeLeaving)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', saveBeforeLeaving)
    }
  }, [draft])

  useEffect(() => () => eligibilityRequest.current?.abort(), [])
  const resultHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (report) resultHeading.current?.focus()
  }, [report])

  function update(transform: (current: Draft) => Draft) {
    eligibilityRequest.current?.abort()
    eligibilityRequest.current = null
    setChecking(false)
    setError('')
    setDraft(transform)
  }

  async function continueToGenerate() {
    if (!state.ready || eligibilityRequest.current) return
    const controller = new AbortController()
    eligibilityRequest.current = controller
    setChecking(true)
    setError('')
    try {
      const response = await fetch('/api/schedules/eligibility', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ case: toCase(draft) }), signal: controller.signal,
      })
      if (!response.ok) {
        const body = await response.json().catch(() => undefined)
        const detail = body?.detail
        throw new Error(typeof detail === 'string' ? detail : detail?.[0]?.msg ?? 'Could not check solver availability.')
      }
      const eligibility = await response.json() as EligibilityReport
      if (!controller.signal.aborted) {
        setReport(eligibility)
        window.scrollTo({ top: 0 })
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof TypeError ? 'Could not reach the scheduling API. Try again.' :
          failure instanceof Error ? failure.message : 'Could not check solver availability.')
      }
    } finally {
      if (eligibilityRequest.current === controller) {
        eligibilityRequest.current = null
        setChecking(false)
      }
    }
  }

  return <div className="app-shell">
    <Sidebar stage={stage} onConfigure={() => { setReport(undefined); window.scrollTo({ top: 0 }) }} />
    <div className="workspace">
      <main className="workspace-content">
        {report ? <div className="generation">
          <p className="eyebrow"><span className="status-dot" /> Stage 2 of 3</p>
          <h1 ref={resultHeading} tabIndex={-1}>Generate timetable</h1>
          <p className="intro">Estimated logical qubits: {report.logical_qubits} · Quantum budget: {report.quantum_qubit_budget}</p>
          <ul className="method-grid">
            {(Object.keys(labels) as Method[]).map(method => <li key={method} className="section-card">
              <h2>{labels[method]}</h2>
              <p>{report.methods[method].eligible ? 'Available' : report.methods[method].reason?.message ?? 'Unavailable'}</p>
            </li>)}
          </ul>
          <Button onClick={() => setReport(undefined)}>Back to Configure</Button>
        </div> : <>
          <header className="page-heading">
            <h1>Configure scheduling problem</h1>
            <p className="intro">Define examination sessions and available resources. The optimizer will assign rooms and timeslots for you.</p>
            {storageUnavailable && <p className="issue" role="status">Local saving unavailable</p>}
          </header>
          <div className="configure-grid">
            <div className="configure-sections">
              <SectionCard icon="users" title="Teachers & student groups"
                description="Define reusable teachers and student groups before creating examination sessions.">
                <Directory draft={draft} update={update} />
              </SectionCard>
              <SectionCard icon="book" title="Examination sessions"
                description="Add subjects, then define each student group and assigned teacher.">
                <SessionsEditor draft={draft} update={update} valid={state.exams} />
              </SectionCard>
              <SectionCard icon="building" title="Rooms"
                description="Add rooms available for examinations and their seating capacities.">
                <RoomsEditor rooms={draft.rooms} valid={state.rooms} onChange={rooms => update(previous => ({ ...previous, rooms }))} />
              </SectionCard>
              <SectionCard icon="calendar" title="Schedule availability"
                description="Choose examination dates and the timeslots available on each date.">
                <AvailabilityEditor dates={draft.dates} validDates={state.dates} validSlots={state.slots}
                  onChange={dates => update(previous => withDates(previous, dates))} />
              </SectionCard>
              <SectionCard icon="sliders" title="Optimization preferences"
                description="Optional goals improve schedule quality but never override hard constraints.">
                <PreferencesEditor preferences={draft.preferences} dates={draft.dates} teachers={draft.teachers}
                  onChange={(key, preference) => update(previous => ({
                    ...previous, preferences: { ...previous.preferences, [key]: preference },
                  }))}
                  onSlotsChange={(teacherId, preferredSlotIds) => update(previous => ({
                    ...previous, teachers: previous.teachers.map(teacher => teacher.id === teacherId
                      ? { ...teacher, preferredSlotIds } : teacher),
                  }))} />
              </SectionCard>
            </div>
            <SummaryPanel draft={draft} state={state} pending={checking} error={error} onContinue={() => void continueToGenerate()} />
          </div>
        </>}
      </main>
    </div>
  </div>
}
