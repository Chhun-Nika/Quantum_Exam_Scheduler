import type { ReactNode } from 'react'

export function Timetable({ children }: { children: ReactNode }) {
  return <section className="section-card" aria-labelledby="timetable-title">
    <h2 id="timetable-title">Timetable</h2>
    {children}
  </section>
}
