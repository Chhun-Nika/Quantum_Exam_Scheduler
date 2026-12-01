import type { Draft } from '@/models/scheduling'

export const V1_LIMITS = {
  subjects: 4,
  groups: 4,
  sessions: 4,
  teachers: 4,
  rooms: 2,
  days: 2,
  timeslotsPerDay: 2,
  totalTimeslots: 4,
  groupsPerSession: 4,
  studentsPerGroup: 200,
  roomCapacity: 200,
  softConstraints: 3,
  weight: 10,
  quantumQubits: 16,
} as const

export function estimateLogicalQubits(draft: Draft) {
  const timeslots = draft.availability.flatMap(item => item.timeslots)
  return draft.subjects.flatMap(subject => subject.sessions).reduce((total, session) =>
    total + eligibleAssignmentsForSession(draft, session, timeslots), 0)
}

function eligibleAssignmentsForSession(
  draft: Draft,
  session: Draft['subjects'][number]['sessions'][number],
  timeslots = draft.availability.flatMap(item => item.timeslots),
) {
    const students = draft.groups.find(group => group.id === session.groupId)?.students ?? 0
    const teacher = draft.teachers.find(item => item.id === session.teacherId)
    return timeslots.reduce((count, timeslot) => {
      const slotAllowed = (session.allowedSlotIds == null || session.allowedSlotIds.includes(timeslot.id)) &&
        (teacher?.availableSlotIds == null || teacher.availableSlotIds.includes(timeslot.id))
      if (!slotAllowed) return count
      return count + draft.rooms.filter(room => room.capacity >= students &&
        (session.allowedRoomIds == null || session.allowedRoomIds.includes(room.id)) &&
        (room.availableSlotIds == null || room.availableSlotIds.includes(timeslot.id))).length
    }, 0)
}

export function countSessionsWithoutEligibleAssignments(draft: Draft) {
  const timeslots = draft.availability.flatMap(item => item.timeslots)
  return draft.subjects.flatMap(subject => subject.sessions)
    .filter(session => eligibleAssignmentsForSession(draft, session, timeslots) === 0).length
}
