import type { ReactNode } from 'react'
import { SolverComparison } from './SolverComparison'
import { Timetable } from './Timetable'

export function ResultsPage({ timetable, comparison }: { timetable: ReactNode; comparison: ReactNode }) {
  return <div className="generation">
    <h1>Results</h1>
    <Timetable>{timetable}</Timetable>
    <SolverComparison>{comparison}</SolverComparison>
  </div>
}
