import { useEffect, useRef, useState } from 'react'
import { Button, Icon } from '@/components/ui'
import { compareSchedules } from '@/services/api'
import type { CompareResponse, EligibilityReport, SolverMethod } from '@/models/results'
import type { Draft } from '@/models/scheduling'

const algorithms: { method: SolverMethod; name: string; description: string; group: 'Classical algorithms' | 'Quantum algorithms (Qiskit Aer)' }[] = [
  { method: 'exact_search', name: 'Brute Force', description: 'Exhaustive search for small scheduling cases.', group: 'Classical algorithms' },
  { method: 'cp_sat', name: 'CP-SAT', description: 'Constraint optimization using Google OR-Tools.', group: 'Classical algorithms' },
  { method: 'qaoa', name: 'QAOA', description: 'Quantum Approximate Optimization Algorithm.', group: 'Quantum algorithms (Qiskit Aer)' },
  { method: 'vqe', name: 'VQE', description: 'Variational Quantum Eigensolver.', group: 'Quantum algorithms (Qiskit Aer)' },
]

function AlgorithmOption({ method, name, description, report, selected, onToggle }: {
  method: SolverMethod; name: string; description: string; report: EligibilityReport;
  selected: boolean; onToggle: () => void
}) {
  const availability = report.methods[method]
  return <label className={`algorithm-option ${selected ? 'algorithm-selected' : ''} ${availability.eligible ? '' : 'algorithm-unavailable'}`}>
    <input type="checkbox" checked={selected} disabled={!availability.eligible} onChange={onToggle} />
    <span className="algorithm-check" aria-hidden="true" />
    <span className="algorithm-copy"><strong>{name}</strong><span>{description}</span>
      {!availability.eligible && <small>{availability.reason?.message ?? 'Unavailable for this case.'}</small>}
    </span>
  </label>
}

export function GeneratePage({ draft, report, onBack, onComplete }: {
  draft: Draft; report: EligibilityReport; onBack: () => void; onComplete: (response: CompareResponse) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const request = useRef<AbortController | null>(null)
  const [selected, setSelected] = useState<SolverMethod[]>(() => algorithms.map(algorithm => algorithm.method))
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const sessions = draft.subjects.reduce((total, subject) => total + subject.sessions.length, 0)
  const timeslots = draft.availability.reduce((total, day) => total + day.timeslots.length, 0)
  const budgetUsed = Math.min(100, report.quantum_qubit_budget
    ? (report.logical_qubits / report.quantum_qubit_budget) * 100 : 0)
  const withinBudget = report.logical_qubits <= report.quantum_qubit_budget

  useEffect(() => heading.current?.focus(), [])
  useEffect(() => () => request.current?.abort(), [])

  const toggle = (method: SolverMethod) => setSelected(current => current.includes(method)
    ? current.filter(item => item !== method) : [...current, method])

  async function generate() {
    if (!selected.length || generating) return
    const controller = new AbortController()
    request.current = controller
    setGenerating(true)
    setError('')
    try {
      const response = await compareSchedules(draft, selected, controller.signal)
      if (!controller.signal.aborted) onComplete(response)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof TypeError
        ? 'Could not reach the scheduling API. Try again.'
        : failure instanceof Error ? failure.message : 'Could not generate the comparison.')
    } finally {
      if (request.current === controller) {
        request.current = null
        setGenerating(false)
      }
    }
  }

  const overview = [
    ['Examination sessions', sessions], ['Subjects', draft.subjects.length],
    ['Student groups', draft.groups.length], ['Teachers', draft.teachers.length],
    ['Rooms', draft.rooms.length], ['Timeslots', timeslots],
  ] as const

  return <div className="generate-page">
    <header className="page-heading">
      <h1 ref={heading} tabIndex={-1}>Generate timetables</h1>
      <p className="intro">Choose the optimization algorithms to run and compare their results.</p>
    </header>

    <section className="generate-card case-overview" aria-labelledby="case-overview-title">
      <header className="case-overview-header">
        <span className="icon-chip"><Icon name="grid" size={22} /></span>
        <div><h2 id="case-overview-title">Your scheduling case</h2><p>A quick overview of your current configuration.</p></div>
        <Button variant="text" onClick={onBack}>Edit in Configure</Button>
      </header>
      <dl className="case-values">{overview.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{value}</dd>
      </div>)}</dl>
      <div className="quantum-requirement">
        <div><span>Quantum requirement</span><strong>{report.logical_qubits} / {report.quantum_qubit_budget} qubits</strong></div>
        <div className="qubit-progress" role="progressbar" aria-label="Logical qubit requirement"
          aria-valuemin={0} aria-valuemax={report.quantum_qubit_budget}
          aria-valuenow={Math.min(report.logical_qubits, report.quantum_qubit_budget)}>
          <span style={{ width: `${budgetUsed}%` }} />
        </div>
        <p className={withinBudget ? 'budget-valid' : 'budget-exceeded'}>{withinBudget ? 'Within budget' : 'Exceeds budget'}</p>
      </div>
    </section>

    <section className="generate-card algorithm-selection" aria-labelledby="algorithm-selection-title">
      <header className="generate-card-header"><div>
        <h2 id="algorithm-selection-title">Select algorithms</h2>
        <p>Select one or more algorithms. Each will run on the same scheduling case.</p>
      </div></header>
      {(['Classical algorithms', 'Quantum algorithms (Qiskit Aer)'] as const).map(group => <section className="algorithm-group" key={group}>
        <h3>{group}</h3>
        <div className="algorithm-grid">{algorithms.filter(algorithm => algorithm.group === group).map(algorithm =>
          <AlgorithmOption key={algorithm.method} {...algorithm} report={report}
            selected={selected.includes(algorithm.method)} onToggle={() => toggle(algorithm.method)} />)}</div>
      </section>)}
    </section>

    <section className="generate-actions" aria-label="Generate comparison">
      <div><strong>{selected.length} {selected.length === 1 ? 'algorithm' : 'algorithms'} selected</strong>
        <p>Results will be presented together for comparison.</p></div>
      <Button variant="primary" disabled={!selected.length || generating} onClick={() => void generate()}>
        {generating ? 'Generating…' : 'Generate & Compare'}
      </Button>
      {error && <p className="issue generate-error" role="alert">{error}</p>}
    </section>
  </div>
}
