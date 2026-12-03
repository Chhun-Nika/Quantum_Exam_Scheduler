import type { Draft } from '@/models/scheduling'
import { V1_LIMITS } from './limits'
import { weekdays } from './weekdays'

const isTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)

export const positive = (value: number) => Number.isSafeInteger(value) && value > 0
export const boundedPositive = (value: number, maximum: number) => positive(value) && value <= maximum

export function validate(draft: Draft) {
  const sessions = draft.subjects.flatMap(subject => subject.sessions)
  const slots = draft.availability.flatMap(item => item.timeslots)
  const slotIds = new Set(slots.map(slot => slot.id))
  const days = draft.availability.map(item => item.day)
  const directory = draft.teachers.every(teacher => teacher.name.trim()) &&
    draft.groups.every(group => group.name.trim() && boundedPositive(group.students, V1_LIMITS.studentsPerGroup))
  const exams = Boolean(draft.subjects.length) && directory &&
    draft.subjects.every(subject => subject.name.trim() && subject.sessions.length &&
      subject.sessions.every(session =>
        draft.teachers.some(teacher => teacher.id === session.teacherId) &&
        session.groupIds.length > 0 && session.groupIds.length <= V1_LIMITS.groupsPerSession &&
        new Set(session.groupIds).size === session.groupIds.length &&
        session.groupIds.every(groupId =>
          draft.groups.some(group => group.id === groupId && positive(group.students)))) &&
      new Set(subject.sessions.flatMap(session => session.groupIds)).size ===
        subject.sessions.reduce((total, session) => total + session.groupIds.length, 0))
  const rooms = Boolean(draft.rooms.length) &&
    draft.rooms.every(room => room.name.trim() && boundedPositive(room.capacity, V1_LIMITS.roomCapacity))
  const daysValid = days.length > 0 && days.length <= V1_LIMITS.days &&
    new Set(days).size === days.length && days.every(day => weekdays.some(item => item.id === day))
  const slotsValid = Boolean(slots.length) && slots.length <= V1_LIMITS.totalTimeslots &&
    draft.availability.every(item => {
    if (item.timeslots.length > V1_LIMITS.timeslotsPerDay) return false
    const ordered = [...item.timeslots].sort((left, right) => left.start.localeCompare(right.start))
    return ordered.every((slot, index) => isTime(slot.start) && isTime(slot.end) &&
      slot.start < slot.end && (index === 0 || ordered[index - 1].end <= slot.start))
  })
  const teacherAvailability = draft.teachers.every(teacher => teacher.availableSlotIds == null ||
    new Set(teacher.availableSlotIds).size === teacher.availableSlotIds.length &&
    teacher.availableSlotIds.every(id => slotIds.has(id))) && sessions.every(session => {
      const teacher = draft.teachers.find(item => item.id === session.teacherId)
      return Boolean(teacher && slots.some(slot =>
        teacher.availableSlotIds == null || teacher.availableSlotIds.includes(slot.id)))
    })
  const teacherPreferences = draft.teachers.every(teacher =>
    new Set(teacher.preferredSlotIds).size === teacher.preferredSlotIds.length &&
    teacher.preferredSlotIds.every(id => slotIds.has(id) &&
      (teacher.availableSlotIds == null || teacher.availableSlotIds.includes(id))))
  const preferences = teacherPreferences && Object.values(draft.preferences).every(preference =>
    Number.isInteger(preference.weight) && preference.weight >= (preference.enabled ? 1 : 0) &&
    preference.weight <= V1_LIMITS.weight)
  const inputLimits = draft.subjects.length <= V1_LIMITS.subjects &&
    draft.groups.length <= V1_LIMITS.groups && sessions.length <= V1_LIMITS.sessions &&
    draft.teachers.length <= V1_LIMITS.teachers && draft.rooms.length <= V1_LIMITS.rooms &&
    draft.availability.length <= V1_LIMITS.days && slots.length <= V1_LIMITS.totalTimeslots &&
    draft.availability.every(item => item.timeslots.length <= V1_LIMITS.timeslotsPerDay)
  const capacityWarning = Math.max(0, ...draft.groups.map(group => group.students)) >
    Math.max(0, ...draft.rooms.map(room => room.capacity))
  return {
    exams,
    rooms,
    days: daysValid,
    slots: slotsValid,
    preferences,
    teacherAvailability,
    inputLimits,
    capacityWarning,
    ready: exams && rooms && daysValid && slotsValid && teacherAvailability && preferences && inputLimits,
    sessions: sessions.length,
    slotsTotal: slots.length,
  }
}

export type ValidationState = ReturnType<typeof validate>
