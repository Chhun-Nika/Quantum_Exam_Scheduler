import { Button, Icon } from '@/components/ui'
import type { Draft } from '@/models/scheduling'
import type { ValidationState } from '../utils/validation'

export function SummaryPanel({ draft, state, pending, error, onContinue }: {
  draft: Draft; state: ValidationState; pending: boolean; error: string; onContinue: () => void
}) {
  const preferences = Object.values(draft.preferences).filter(item => item.enabled).length
  const groups = [
    { title: 'Scenario', rows: [
      { label: 'Student groups', value: draft.groups.length },
      { label: 'Teachers', value: draft.teachers.length },
    ] },
    { title: 'Resources', rows: [
      { label: 'Rooms', value: draft.rooms.length },
      { label: 'Timeslots', value: state.slotsTotal },
      { label: 'Preferences', value: preferences || 'None', muted: preferences === 0 },
    ] },
  ]

  return <aside className="summary-panel" aria-label="Configuration summary">
    <header className="summary-header"><h2>Summary</h2>
      <span className={`summary-status ${state.ready ? 'summary-ready' : 'summary-incomplete'}`}>
        <span className="status-dot" />{state.ready ? 'Ready' : 'Incomplete'}
      </span>
    </header>
    <div className="summary-key-stats">
      <div><strong>{state.sessions}</strong><span>Sessions</span></div>
      <div><strong>{draft.subjects.length}</strong><span>Subjects</span></div>
    </div>
    {groups.map(group => <section className="summary-group" key={group.title}>
      <h3>{group.title}</h3>
      <dl>{group.rows.map(row => <div key={row.label}>
        <dt>{row.label}</dt><dd className={row.muted ? 'summary-value-muted' : ''}>{row.value}</dd>
      </div>)}</dl>
    </section>)}
    <div className={`summary-validation ${state.ready ? '' : 'summary-warning'}`}>
      <span className="summary-validation-icon"><Icon name={state.ready ? 'check' : 'info'} size={11} /></span>
      <span>{state.ready ? 'All required inputs are valid' :
        state.caseSize ? 'Complete the required inputs to continue' : 'Reduce the scenario size to continue'}</span>
    </div>
    {state.capacityWarning && <p role="status" className="capacity-warning">The largest group or session exceeds the capacity of every room.</p>}
    {error && <p role="alert" className="issue">{error}</p>}
    <Button className="continue-button" variant="primary" disabled={!state.ready || pending} onClick={onContinue}>
      {pending ? 'Checking availability…' : 'Continue to Generate'} <Icon name="arrow" size={17} />
    </Button>
    <p className="summary-footnote">You can edit these inputs at any time.</p>
  </aside>
}
