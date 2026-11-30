import type { Draft } from '@/models/scheduling'
import { dateTimestamp, isDate, isTime } from './dates'

export const positive = (value: number) => Number.isSafeInteger(value) && value > 0

export function validate(draft: Draft) {
  const sessions = draft.subjects.flatMap(subject => subject.sessions)
  const slots = draft.dates.flatMap(date => date.slots)
  const dates = draft.dates.map(date => date.date)
  const directory = draft.teachers.every(teacher => teacher.name.trim()) &&
    draft.groups.every(group => group.name.trim() && positive(group.students))
  const exams = Boolean(draft.subjects.length) && directory &&
    draft.subjects.every(subject => subject.name.trim() && subject.sessions.length &&
      subject.sessions.every(session =>
        draft.teachers.some(teacher => teacher.id === session.teacherId) &&
        draft.groups.some(group => group.id === session.groupId && positive(group.students))) &&
      new Set(subject.sessions.map(session => session.groupId)).size === subject.sessions.length)
  const rooms = Boolean(draft.rooms.length) &&
    draft.rooms.every(room => room.name.trim() && positive(room.capacity))
  const datesValid = dates.length > 0 && dates.length <= 7 && dates.every(isDate) &&
    new Set(dates).size === dates.length &&
    Math.max(...dates.map(dateTimestamp)) - Math.min(...dates.map(dateTimestamp)) <= 6 * 86_400_000
  const slotsValid = Boolean(slots.length) && draft.dates.every(date => {
    const ordered = [...date.slots].sort((left, right) => left.start.localeCompare(right.start))
    return ordered.every((slot, index) => isTime(slot.start) && isTime(slot.end) &&
      slot.start < slot.end && (index === 0 || ordered[index - 1].end <= slot.start))
  })
  const preferences = Object.values(draft.preferences).every(preference =>
    Number.isInteger(preference.weight) && preference.weight >= 1 && preference.weight <= 10)
  const caseSize = sessions.length <= 100 &&
    sessions.length * draft.rooms.length * slots.length <= 50_000
  const capacityWarning = Math.max(0, ...draft.groups.map(group => group.students)) >
    Math.max(0, ...draft.rooms.map(room => room.capacity))
  return {
    exams,
    rooms,
    dates: datesValid,
    slots: slotsValid,
    preferences,
    caseSize,
    capacityWarning,
    ready: exams && rooms && datesValid && slotsValid && preferences && caseSize,
    sessions: sessions.length,
    slotsTotal: slots.length,
  }
}

export type ValidationState = ReturnType<typeof validate>
