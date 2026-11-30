import type { Draft } from '@/models/scheduling'
import { dayName } from './dates'

export function toCase(draft: Draft) {
  return {
    exams: draft.subjects.flatMap(subject => subject.sessions.map(session => ({
      id: session.id,
      subject: subject.name.trim(),
      student_group_ids: [session.groupId],
      teacher_id: session.teacherId,
      headcount: draft.groups.find(group => group.id === session.groupId)?.students ?? 0,
    }))),
    student_groups: draft.groups.map(group => ({
      id: group.id, name: group.name.trim(), student_count: group.students,
    })),
    teachers: draft.teachers.map(teacher => ({
      id: teacher.id,
      name: teacher.name.trim(),
      preferred_slot_ids: teacher.preferredSlotIds,
      available_slot_ids: teacher.availableSlotIds,
    })),
    rooms: draft.rooms.map(room => ({
      id: room.id, name: room.name.trim(), capacity: room.capacity,
    })),
    slots: draft.dates.flatMap(date => date.slots.map(slot => ({
      id: slot.id,
      day: dayName(date.date),
      start_time: slot.start,
      end_time: slot.end,
    }))),
    soft_objectives: draft.preferences,
  }
}
