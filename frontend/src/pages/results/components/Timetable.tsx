import type { ReactNode } from 'react'

export function Timetable({ children }: { children: ReactNode }) {
  return <section className="section-card">
    <h2>Timetable</h2>
    {children}
  </section>
}
