import type { AvailabilityDay, Draft } from '@/models/scheduling'

export const newId = () => crypto.randomUUID()

export function withAvailability(draft: Draft, availability: AvailabilityDay[]): Draft {
  const ids = new Set(availability.flatMap(item => item.timeslots.map(timeslot => timeslot.id)))
  const previousIds = new Set(draft.availability.flatMap(item => item.timeslots.map(timeslot => timeslot.id)))
  const addedIds = [...ids].filter(id => !previousIds.has(id))
  return {
    ...draft,
    availability,
    teachers: draft.teachers.map(teacher => {
      const retained = teacher.availableSlotIds?.filter(id => ids.has(id))
      const explicitAvailable = retained ? [...new Set([...retained, ...addedIds])] : null
      const availableSlotIds = explicitAvailable?.length === ids.size ? null : explicitAvailable
      return {
        ...teacher,
        availableSlotIds,
        preferredSlotIds: teacher.preferredSlotIds.filter(id =>
          ids.has(id) && (availableSlotIds == null || availableSlotIds.includes(id))),
      }
    }),
  }
}
