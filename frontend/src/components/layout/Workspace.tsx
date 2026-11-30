import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Icon } from '@/components/ui'
import type { IconName } from '@/components/ui'
import type { ValidationState } from '@/lib/configure-model'
import type { Draft } from '@/models/scheduling'

export type Stage = 'Configure' | 'Generate' | 'Results'
const steps = [
  { title: 'Configure', description: 'Scenario & constraints' },
  { title: 'Generate', description: 'Select & run solvers' },
  { title: 'Results', description: 'Compare outcomes' },
] as const

export function Workspace({ stage, onConfigure, children }: {
  stage: Stage; onConfigure: () => void; children: ReactNode
}) {
  return <div className="app-shell">
    <Sidebar stage={stage} onConfigure={onConfigure} />
    <div className="workspace"><main className="workspace-content">{children}</main></div>
  </div>
}

export function Sidebar({ stage, onConfigure }: { stage: Stage; onConfigure: () => void }) {
  const [open, setOpen] = useState(false)
  return <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
    <div className="sidebar-brand">
      <span className="brand-icon"><Icon name="atom" size={27} /></span>
      <div><strong>QSched</strong><span>Quantum optimizer</span></div>
      <Button className="sidebar-menu" variant="icon" aria-label="Workflow navigation" aria-expanded={open}
        aria-controls="workflow" onClick={() => setOpen(!open)}><Icon name="menu" size={23} /></Button>
    </div>
    <nav id="workflow" aria-label="Workflow">
      <p className="sidebar-eyebrow">Workflow</p>
      {steps.map(({ title, description }, index) => (
        <button key={title} type="button" className={`workflow-step ${stage === title ? 'workflow-active' : ''}`}
          aria-current={stage === title ? 'step' : undefined} disabled={title !== 'Configure'}
          onClick={() => { onConfigure(); setOpen(false) }}>
          <span className="step-number">{index + 1}</span><span><strong>{title}</strong><span>{description}</span></span>
        </button>
      ))}
    </nav>
  </aside>
}

export function SummaryPanel({ draft, state, pending, error, onContinue }: {
  draft: Draft; state: ValidationState; pending: boolean; error: string; onContinue: () => void
}) {
  const stats: { label: string; count: number; icon: IconName }[] = [
    { label: 'Student groups', count: draft.groups.length, icon: 'users' },
    { label: 'Available rooms', count: draft.rooms.length, icon: 'building' },
    { label: 'Available timeslots', count: state.slotsTotal, icon: 'calendar' },
    { label: 'Preferences enabled', count: Object.values(draft.preferences).filter(item => item.enabled).length, icon: 'sliders' },
  ]
  return <aside className="summary-panel" aria-label="Configuration summary">
    <header><h2>Configuration summary</h2>
      <span className={`summary-status ${state.ready ? '' : 'warning'}`}><span className="status-dot" />
        {state.ready ? 'Ready to continue' : 'Inputs need attention'}
      </span>
    </header>
    <div className="summary-content">
      <div className="headline-stats">
        <div><strong>{state.sessions}</strong><span>Examination sessions</span></div>
        <div><strong>{draft.subjects.length}</strong><span>Subjects</span></div>
      </div>
      <dl className="summary-stats">
        {stats.map(item => <div key={item.label}><dt><Icon name={item.icon} size={17} /> {item.label}</dt><dd>{item.count}</dd></div>)}
      </dl>
      <div className={`summary-validation ${state.ready ? '' : 'summary-warning'}`}>
        <Icon name={state.ready ? 'check' : 'info'} size={18} />
        <div><strong>{state.ready ? 'All required inputs are valid' : 'Check the required inputs'}</strong>
          <p>{state.ready ? 'Your scenario is ready for algorithm selection.' :
            state.caseSize ? 'Complete the highlighted sections to continue.' : 'Reduce the case to 100 sessions and 50,000 raw assignments or fewer.'}</p></div>
      </div>
      {state.capacityWarning && <p role="status" className="capacity-warning">The largest group or session exceeds the capacity of every room.</p>}
      {error && <p role="alert" className="issue">{error}</p>}
      <Button className="continue-button" variant="primary" disabled={!state.ready || pending} onClick={onContinue}>
        {pending ? 'Checking availability…' : 'Continue to Generate'} <Icon name="arrow" size={17} />
      </Button>
      <p className="summary-footnote">You can return and edit these inputs at any time.</p>
    </div>
  </aside>
}
