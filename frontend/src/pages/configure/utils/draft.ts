import type { Draft, ExamDate } from '@/models/scheduling'

export const newId = () => crypto.randomUUID()

export function withDates(draft: Draft, dates: ExamDate[]): Draft {
  const ids = new Set(dates.flatMap(date => date.slots.map(slot => slot.id)))
  return {
    ...draft,
    dates,
    teachers: draft.teachers.map(teacher => ({
      ...teacher,
      preferredSlotIds: teacher.preferredSlotIds.filter(id => ids.has(id)),
      availableSlotIds: teacher.availableSlotIds?.filter(id => ids.has(id)) ?? null,
    })),
  }
}
