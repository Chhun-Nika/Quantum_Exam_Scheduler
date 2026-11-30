export type Objective = 's1' | 's2' | 's3'
export type Preference = { enabled: boolean; weight: number; lastWeight?: number }
export type Teacher = { id: string; name: string; preferredSlotIds: string[]; availableSlotIds: string[] | null }
export type Group = { id: string; name: string; students: number }
export type Session = {
  id: string
  groupId: string
  teacherId: string
  allowedRoomIds?: string[] | null
  allowedSlotIds?: string[] | null
}
export type Subject = { id: string; name: string; code: string; sessions: Session[] }
export type Room = { id: string; name: string; capacity: number; availableSlotIds?: string[] | null }
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'
export type Timeslot = { id: string; start: string; end: string }
export type AvailabilityDay = { day: Weekday; timeslots: Timeslot[] }

export type Draft = {
  subjects: Subject[]
  teachers: Teacher[]
  groups: Group[]
  rooms: Room[]
  availability: AvailabilityDay[]
  preferences: Record<Objective, Preference>
}
