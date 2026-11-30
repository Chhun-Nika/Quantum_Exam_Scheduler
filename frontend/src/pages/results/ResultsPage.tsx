import type { ReactNode } from 'react'
import { SolverComparison } from './components/SolverComparison'
import { Timetable } from './components/Timetable'

export function ResultsPage({ timetable, comparison }: { timetable: ReactNode; comparison: ReactNode }) {
  return <div className="generation">
    <h1>Results</h1>
    <Timetable>{timetable}</Timetable>
    <SolverComparison>{comparison}</SolverComparison>
  </div>
}
