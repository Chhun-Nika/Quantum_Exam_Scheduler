import { useEffect, useRef, useState } from 'react'
import { Button, Icon } from '@/components/ui'
import { countSessionsWithoutEligibleAssignments } from '@/pages/configure/utils/limits'
import { validate } from '@/pages/configure/utils/validation'
import { compareSchedules } from '@/services/api'
import type { CompareResponse, EligibilityReport, SolverMethod } from '@/models/results'
import type { Draft } from '@/models/scheduling'

type AlgorithmGroup = 'classical' | 'quantum'
type Algorithm = { method: SolverMethod; name: string; description: string; group: AlgorithmGroup }

const algorithms: Algorithm[] = [
  { method: 'exact_search', name: 'Brute Force', description: 'Exhaustive search for small scheduling cases.', group: 'classical' },
  { method: 'cp_sat', name: 'CP-SAT', description: 'Constraint optimization using Google OR-Tools.', group: 'classical' },
  { method: 'qaoa', name: 'QAOA', description: 'Quantum Approximate Optimization Algorithm.', group: 'quantum' },
  { method: 'vqe', name: 'VQE', description: 'Variational Quantum Eigensolver.', group: 'quantum' },
]

function AlgorithmOption({ method, name, description, report, selected, onToggle }: {
  method: SolverMethod; name: string; description: string; report: EligibilityReport;
  selected: boolean; onToggle: () => void
}) {
  const availability = report.methods[method]
  const quantum = method === 'qaoa' || method === 'vqe'
  const disabled = quantum && !availability.eligible

  return <button type="button" role="checkbox" aria-checked={selected} disabled={disabled}
    className={`algorithm-option ${selected ? 'algorithm-selected' : ''} ${disabled ? 'algorithm-unavailable' : ''}`}
    onClick={onToggle}>
    <span className="algorithm-check" aria-hidden="true">{selected && <Icon name="check" size={12} strokeWidth={2.6} />}</span>
    <span className="algorithm-copy"><strong>{name}</strong><span>{description}</span></span>
  </button>
}

export function GeneratePage({ draft, report, onBack, onComplete }: {
  draft: Draft; report: EligibilityReport; onBack: () => void; onComplete: (response: CompareResponse) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const request = useRef<AbortController | null>(null)
  const selectableMethods = algorithms.filter(algorithm => algorithm.method === 'exact_search' ||
    report.methods[algorithm.method].eligible).map(algorithm => algorithm.method)
  const initiallySelected = algorithms.filter(algorithm => report.methods[algorithm.method].eligible)
    .map(algorithm => algorithm.method)
  const [selected, setSelected] = useState<SolverMethod[]>(initiallySelected)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const sessions = draft.subjects.reduce((total, subject) => total + subject.sessions.length, 0)
  const timeslots = draft.availability.reduce((total, day) => total + day.timeslots.length, 0)
  const preferences = Object.values(draft.preferences).filter(preference => preference.enabled).length
  const configurationValid = validate(draft).ready
  const sessionsWithoutAssignments = countSessionsWithoutEligibleAssignments(draft)
  const budgetUsed = Math.min(100, report.quantum_qubit_budget
    ? (report.logical_qubits / report.quantum_qubit_budget) * 100 : 0)
  const withinBudget = report.logical_qubits <= report.quantum_qubit_budget
  const blocked = !configurationValid || sessionsWithoutAssignments > 0

  useEffect(() => heading.current?.focus(), [])
  useEffect(() => () => request.current?.abort(), [])

  const toggle = (method: SolverMethod) => setSelected(current => current.includes(method)
    ? current.filter(item => item !== method) : [...current, method])

  const allSelected = selectableMethods.every(method => selected.includes(method))
  const toggleAll = () => setSelected(allSelected ? [] : selectableMethods)
  const toggleGroup = (group: AlgorithmGroup) => {
    const methods = algorithms.filter(algorithm => algorithm.group === group && selectableMethods.includes(algorithm.method))
      .map(algorithm => algorithm.method)
    const groupSelected = methods.every(method => selected.includes(method))
    setSelected(current => groupSelected ? current.filter(method => !methods.includes(method))
      : [...new Set([...current, ...methods])])
  }

  async function generate() {
    if (!selected.length || generating || blocked) return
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
    ['Sessions', sessions], ['Teachers', draft.teachers.length], ['Groups', draft.groups.length],
    ['Rooms', draft.rooms.length], ['Timeslots', timeslots], ['Preferences', preferences || 'None'],
  ] as const

  return <div className="generate-page">
    <header className="page-heading">
      <h1 ref={heading} tabIndex={-1}>Generate timetables</h1>
      <p className="intro">Choose the optimization algorithms to run and compare their results.</p>
    </header>

    <section className="generate-card case-overview" aria-labelledby="case-overview-title">
      <header className="case-overview-header">
        <span className="icon-chip"><Icon name="grid" size={22} /></span>
        <div><h2 id="case-overview-title">Your scheduling case</h2>
          <p className={configurationValid ? 'configuration-status-valid' : 'configuration-status-warning'}>
            <span className="configuration-status-dot" />
            {configurationValid ? 'Configuration complete and validated' : 'Configuration needs attention'}
            {!configurationValid && <Button variant="text" onClick={onBack}>Edit in Configure</Button>}
          </p>
        </div>
      </header>
      <dl className="case-values">{overview.map(([label, value]) => <div key={label}>
        <dd className={value === 'None' ? 'case-value-none' : ''}>{value}</dd><dt>{label}</dt>
      </div>)}</dl>
      <div className="case-checks">
        <div className={sessionsWithoutAssignments ? 'case-check-warning' : ''}>
          <Icon name={sessionsWithoutAssignments ? 'warning' : 'checkCircle'} size={16} />
          {sessionsWithoutAssignments
            ? <span><strong>{sessionsWithoutAssignments} {sessionsWithoutAssignments === 1 ? 'session has' : 'sessions have'} no slot.</strong> Add rooms or timeslots.</span>
            : <span><strong>{timeslots} slots</strong> for {sessions} sessions</span>}
        </div>
        <div className={withinBudget ? '' : 'case-check-warning'}>
          <Icon name={withinBudget ? 'checkCircle' : 'warning'} size={16} />
          <span><strong>{withinBudget ? `${report.logical_qubits} of ${report.quantum_qubit_budget} qubits` : `Needs ${report.logical_qubits} of ${report.quantum_qubit_budget} qubits`}</strong>
            {' · '}{withinBudget ? 'within budget' : 'over budget'}</span>
          <span className="case-qubit-progress" role="progressbar" aria-label="Logical qubit requirement"
          aria-valuemin={0} aria-valuemax={report.quantum_qubit_budget}
          aria-valuenow={Math.min(report.logical_qubits, report.quantum_qubit_budget)}>
            <span style={{ width: `${budgetUsed}%` }} />
          </span>
        </div>
      </div>
    </section>

    <section className="generate-card algorithm-selection" aria-labelledby="algorithm-selection-title">
      <header className="algorithm-selection-header">
        <span className="icon-chip"><Icon name="grid" size={22} /></span>
        <div><h2 id="algorithm-selection-title">Select algorithms</h2>
          <p>Each selected algorithm runs on the same scheduling case.</p></div>
        <span className="algorithm-count-pill">{selected.length} / 4 selected</span>
        <Button className="algorithm-select-link" variant="text" onClick={toggleAll}>{allSelected ? 'Clear all' : 'Select all'}</Button>
      </header>
      {([{ key: 'classical', title: 'Classical algorithms', icon: 'monitor' },
        { key: 'quantum', title: 'Quantum algorithms', icon: 'atom' }] as const).map(group => {
        const methods = algorithms.filter(algorithm => algorithm.group === group.key && selectableMethods.includes(algorithm.method))
          .map(algorithm => algorithm.method)
        const groupSelected = methods.length > 0 && methods.every(method => selected.includes(method))
        return <section className="algorithm-group" key={group.key}>
        <header className="algorithm-group-header"><Icon name={group.icon} size={18} />
          <h3>{group.title}</h3>
          <Button className="algorithm-select-link" variant="text" disabled={!methods.length}
            onClick={() => toggleGroup(group.key)}>
            {groupSelected ? 'Clear' : 'Select all'}
          </Button>
        </header>
        <div className="algorithm-grid">{algorithms.filter(algorithm => algorithm.group === group.key).map(algorithm =>
          <AlgorithmOption key={algorithm.method} {...algorithm} report={report}
            selected={selected.includes(algorithm.method)} onToggle={() => toggle(algorithm.method)} />)}</div>
      </section>})}
    </section>

    <section className="generate-actions" aria-label="Generate comparison">
      <div><strong>{selected.length} {selected.length === 1 ? 'algorithm' : 'algorithms'} selected</strong>
        <p>Results will be presented together for comparison.</p></div>
      <Button variant="primary" disabled={!selected.length || generating || blocked} onClick={() => void generate()}>
        {generating ? 'Generating…' : 'Generate Timetable'}
      </Button>
      {error && <p className="issue generate-error" role="alert">{error}</p>}
    </section>
  </div>
}
