import type { ReactNode } from 'react'

export function SolverComparison({ children }: { children: ReactNode }) {
  return <section className="section-card">
    <h2>Solver comparison</h2>
    {children}
  </section>
}
