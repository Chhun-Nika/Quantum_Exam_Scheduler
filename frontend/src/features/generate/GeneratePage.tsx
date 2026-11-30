import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui'
import type { EligibilityReport, SolverMethod } from '@/models/results'

const labels: Record<SolverMethod, string> = {
  cp_sat: 'CP-SAT',
  exact_search: 'Exact Search',
  qaoa: 'QAOA',
  vqe: 'VQE',
}

export function GeneratePage({ report, onBack }: { report: EligibilityReport; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  return <div className="generation">
    <p className="eyebrow"><span className="status-dot" /> Stage 2 of 3</p>
    <h1 ref={heading} tabIndex={-1}>Generate timetable</h1>
    <p className="intro">Estimated logical qubits: {report.logical_qubits} · Quantum budget: {report.quantum_qubit_budget}</p>
    <ul className="method-grid">
      {(Object.keys(labels) as SolverMethod[]).map(method => <li key={method} className="section-card">
        <h2>{labels[method]}</h2>
        <p>{report.methods[method].eligible ? 'Available' : report.methods[method].reason?.message ?? 'Unavailable'}</p>
      </li>)}
    </ul>
    <Button onClick={onBack}>Back to Configure</Button>
  </div>
}
