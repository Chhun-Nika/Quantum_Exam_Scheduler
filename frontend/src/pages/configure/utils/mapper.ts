import type { Draft } from '@/models/scheduling'

export function toCase(draft: Draft) {
  return {
    exams: draft.subjects.flatMap(subject => subject.sessions.map(session => ({
      id: session.id,
      subject: subject.name.trim(),
      student_group_ids: session.groupIds,
      teacher_id: session.teacherId,
      headcount: session.groupIds.reduce((total, groupId) =>
        total + (draft.groups.find(group => group.id === groupId)?.students ?? 0), 0),
      allowed_slot_ids: session.allowedSlotIds,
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
      available_slot_ids: room.availableSlotIds,
    })),
    slots: draft.availability.flatMap(item => item.timeslots.map(timeslot => ({
      id: timeslot.id,
      day: item.day,
      start_time: timeslot.start,
      end_time: timeslot.end,
    }))),
    soft_objectives: Object.fromEntries(Object.entries(draft.preferences).map(([key, preference]) => [key, {
      enabled: preference.enabled,
      weight: preference.enabled ? preference.weight : 0,
    }])),
  }
}
