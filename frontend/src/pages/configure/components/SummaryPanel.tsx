import { Button, Icon } from '@/components/ui'
import type { IconName } from '@/components/ui'
import type { Draft } from '@/models/scheduling'
import type { ValidationState } from '../utils/validation'
import { V1_LIMITS } from '../utils/limits'

type SummaryRow = { label: string; value: number | string; icon: IconName; muted?: boolean }

export function SummaryPanel({ draft, state, pending, error, onContinue }: {
  draft: Draft; state: ValidationState; pending: boolean; error: string; onContinue: () => void
}) {
  const preferences = Object.values(draft.preferences).filter(item => item.enabled).length
  const groups: { title: string; rows: SummaryRow[] }[] = [
    { title: 'Scenario', rows: [
      { label: 'Student groups', value: draft.groups.length, icon: 'users' },
      { label: 'Teachers', value: draft.teachers.length, icon: 'user' },
    ] },
    { title: 'Resources', rows: [
      { label: 'Rooms', value: draft.rooms.length, icon: 'building' },
      { label: 'Timeslots', value: state.slotsTotal, icon: 'calendarDays' },
      { label: 'Preferences', value: preferences || 'None', icon: 'slidersHorizontal', muted: preferences === 0 },
    ] },
  ]

  return <aside className="summary-panel" aria-label="Configuration summary">
    <header className="summary-header"><h2>Summary</h2></header>
    <div className="summary-key-stats">
      <div><strong>{state.sessions}</strong><span>Sessions</span></div>
      <div><strong>{draft.subjects.length}</strong><span>Subjects</span></div>
    </div>
    {groups.map(group => <section className="summary-group" key={group.title}>
      <h3>{group.title}</h3>
      <dl>{group.rows.map(row => <div key={row.label}>
        <dt><span className="summary-row-icon"><Icon name={row.icon} size={16} strokeWidth={1.5} /></span>
          <span>{row.label}</span></dt>
        <dd className={row.muted ? 'summary-value-muted' : ''}>{row.value}</dd>
      </div>)}</dl>
    </section>)}
    <div className={`qubit-indicator ${state.quantumEligible ? '' : 'qubit-indicator-over'}`}>
      <span><Icon name="atom" size={17} /> Quantum requirement</span>
      <strong>{state.logicalQubits} / {V1_LIMITS.quantumQubits} qubits</strong>
      {!state.quantumEligible && <small>QAOA and VQE will be unavailable. Classical methods remain available.</small>}
    </div>
    <div className={`summary-validation ${state.ready ? '' : 'summary-warning'}`}>
      <Icon name={state.ready ? 'checkCircle' : 'info'} size={16} />
      <span>{state.ready ? 'All required inputs are valid' :
        state.inputLimits ? 'Complete the required inputs to continue' : 'Reduce the configuration to the V1 input limits'}</span>
    </div>
    {error && <p role="alert" className="issue">{error}</p>}
    <Button className="continue-button" variant="primary" disabled={!state.ready || pending} onClick={onContinue}>
      {pending ? 'Checking availability…' : 'Continue to Generate'} <Icon name="arrow" size={17} />
    </Button>
  </aside>
}
