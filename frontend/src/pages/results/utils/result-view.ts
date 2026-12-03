import type { Draft, Weekday } from '@/models/scheduling'
import type { SolverMethod, SolverRun } from '@/models/results'

export const methodDetails: Record<SolverMethod, { name: string; kind: 'classical' | 'quantum' }> = {
  exact_search: { name: 'Brute Force', kind: 'classical' },
  cp_sat: { name: 'CP-SAT', kind: 'classical' },
  qaoa: { name: 'QAOA', kind: 'quantum' },
  vqe: { name: 'VQE', kind: 'quantum' },
}

export const weekdayNames: Record<Weekday, string> = {
  mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
  fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
}

export function isValidRun(run: SolverRun) {
  return run.result?.outcome === 'feasible' && Boolean(run.result.assignments?.length)
}

export function runStatus(run: SolverRun) {
  if (run.state === 'running' || run.state === 'queued') return { label: 'Running...', tone: 'neutral' }
  if (run.state === 'skipped') return { label: 'Skipped due to resource limits', tone: 'warning' }
  if (run.state === 'failed') return { label: 'No valid solution found', tone: 'error' }
  if (isValidRun(run)) return {
    label: run.result?.optimality_proven ? 'Optimal proven' : 'Feasible', tone: 'success',
  }
  return { label: 'No valid solution found', tone: 'error' }
}

export function formatRuntime(milliseconds?: number | null) {
  if (milliseconds == null) return '—'
  return milliseconds < 1000 ? `${milliseconds} ms` : `${(milliseconds / 1000).toFixed(2)} s`
}

export function formatMetricValue(value: unknown) {
  if (typeof value !== 'number' || Number.isInteger(value)) return String(value)
  return value.toFixed(3).replace(/\.?0+$/, '')
}

export function humanize(key: string) {
  return key.replace(/_/g, ' ').replace(/\b\w/g, character => character.toUpperCase())
}

export function flatMetrics(run: SolverRun): [string, string | number][] {
  const values: Record<string, unknown> = {
    runtime: formatRuntime(run.elapsed_ms),
    ...(run.search_statistics ?? {}),
    ...(run.result?.score?.components ?? {}),
    ...(run.result?.quantum ?? {}),
  }
  function flatten(entries: Record<string, unknown>, prefix = ''): [string, string | number][] {
    return Object.entries(entries).flatMap(([key, value]) => {
      const label = prefix ? `${prefix} ${humanize(key)}` : humanize(key)
      if (value == null || Array.isArray(value)) return []
      if (typeof value === 'object') return flatten(value as Record<string, unknown>, label)
      return [[label, typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value] as [string, string | number]]
    })
  }
  return flatten(values)
}

export function timetableSessions(run: SolverRun, draft: Draft) {
  return (run.result?.assignments ?? []).flatMap(assignment => {
    const subject = draft.subjects.find(item => item.sessions.some(session => session.id === assignment.exam_id))
    const session = subject?.sessions.find(item => item.id === assignment.exam_id)
    const day = draft.availability.find(item => item.timeslots.some(slot => slot.id === assignment.slot_id))
    const slot = day?.timeslots.find(item => item.id === assignment.slot_id)
    const groups = session?.groupIds.map(groupId => draft.groups.find(item => item.id === groupId)) ?? []
    const teacher = draft.teachers.find(item => item.id === session?.teacherId)
    const room = draft.rooms.find(item => item.id === assignment.room_id)
    if (!subject || !session || !day || !slot || !groups.length || groups.some(group => !group) || !teacher || !room) return []
    const resolvedGroups = groups.filter(group => group != null)
    return [{
      id: session.id, subjectId: subject.id, code: subject.code, name: subject.name,
      group: resolvedGroups.map(group => group.name).join(', '), teacher: teacher.name, room: room.name, day: day.day,
      slotId: slot.id, start: slot.start, end: slot.end,
      students: resolvedGroups.reduce((total, group) => total + group.students, 0),
    }]
  })
}
