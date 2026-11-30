import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Icon } from '@/components/ui'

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
