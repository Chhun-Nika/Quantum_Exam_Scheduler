export type Objective = 's1' | 's2' | 's3'
export type Preference = { enabled: boolean; weight: number }
export type Teacher = { id: string; name: string; preferredSlotIds: string[]; availableSlotIds: string[] | null }
export type Group = { id: string; name: string; students: number }
export type Session = { id: string; groupId: string; teacherId: string }
export type Subject = { id: string; name: string; code: string; sessions: Session[] }
export type Room = { id: string; name: string; capacity: number }
export type Slot = { id: string; start: string; end: string }
export type ExamDate = { id: string; date: string; slots: Slot[] }

export type Draft = {
  subjects: Subject[]
  teachers: Teacher[]
  groups: Group[]
  rooms: Room[]
  dates: ExamDate[]
  preferences: Record<Objective, Preference>
}
