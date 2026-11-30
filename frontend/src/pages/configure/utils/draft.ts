import type { AvailabilityDay, Draft } from '@/models/scheduling'

export const newId = () => crypto.randomUUID()

export function withAvailability(draft: Draft, availability: AvailabilityDay[]): Draft {
  const ids = new Set(availability.flatMap(item => item.timeslots.map(timeslot => timeslot.id)))
  return {
    ...draft,
    availability,
    teachers: draft.teachers.map(teacher => ({
      ...teacher,
      preferredSlotIds: teacher.preferredSlotIds.filter(id => ids.has(id)),
      availableSlotIds: teacher.availableSlotIds?.filter(id => ids.has(id)) ?? null,
    })),
  }
}
