import type { ReactNode } from 'react'

export function SolverComparison({ children }: { children: ReactNode }) {
  return <section className="section-card" aria-labelledby="solver-comparison-title">
    <h2 id="solver-comparison-title">Solver comparison</h2>
    {children}
  </section>
}
