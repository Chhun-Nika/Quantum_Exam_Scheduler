import { Button } from '@/components/ui'
import type { CompareResponse, SolverMethod } from '@/models/results'

const names: Record<SolverMethod, string> = {
  exact_search: 'Brute Force', cp_sat: 'CP-SAT', qaoa: 'QAOA', vqe: 'VQE',
}

export function ResultsPage({ response, onBack }: { response: CompareResponse; onBack: () => void }) {
  return <div className="generation">
    <header className="page-heading"><h1>Results</h1><p className="intro">Compare the outcomes returned for this scheduling case.</p></header>
    <div className="result-run-list">{response.runs.map(run => <article className="generate-card" key={run.run_id}>
      <h2>{names[run.method]}</h2>
      <p>{run.reason?.message ?? (run.result?.outcome === 'feasible' ? 'Feasible timetable generated.'
        : run.result?.outcome === 'infeasible_proven' ? 'The case was proven infeasible.'
        : run.result?.outcome === 'no_feasible_found' ? 'No feasible timetable was found.'
        : `Run ${run.state}.`)}</p>
    </article>)}</div>
    <Button onClick={onBack}>Back to Generate</Button>
  </div>
}
