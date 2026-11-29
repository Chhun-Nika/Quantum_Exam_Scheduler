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

export const storageKey = 'qsched-configure-v1'
export const newId = () => crypto.randomUUID()
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const calendar = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const timestamp = (date: string) => Date.parse(date + 'T00:00:00Z')

export const dayName = (date: string) => weekdays[new Date(timestamp(date)).getUTCDay()] ?? 'Choose a date'
export const formatDate = (date: string) => Number.isFinite(timestamp(date)) ? calendar.format(timestamp(date)) : 'Choose a date'
export const nextDate = (date: string) => new Date(timestamp(date) + 86_400_000).toISOString().slice(0, 10)
const isDate = (date: string) => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(timestamp(date))
const isTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
export const positive = (value: number) => Number.isSafeInteger(value) && value > 0

export function exampleDraft(): Draft {
  return {
    subjects: [
      { id: 'ml', name: 'Machine Learning', code: 'CS-402', sessions: [
        { id: 'ML_G1', groupId: 'G1', teacherId: 'T1' },
        { id: 'ML_G2', groupId: 'G2', teacherId: 'T2' },
      ] },
      { id: 'qc', name: 'Quantum Computing', code: 'QC-410', sessions: [
        { id: 'QC_G3', groupId: 'G3', teacherId: 'T3' },
      ] },
      { id: 'ds', name: 'Data Structures', code: 'CS-204', sessions: [
        { id: 'DS_G4', groupId: 'G4', teacherId: 'T4' },
      ] },
    ],
    teachers: [
      { id: 'T1', name: 'Dr. Sok', preferredSlotIds: ['D1_AM', 'D2_PM'], availableSlotIds: null },
      { id: 'T2', name: 'Ms. Chea', preferredSlotIds: ['D1_PM'], availableSlotIds: null },
      { id: 'T3', name: 'Prof. A. Malik', preferredSlotIds: [], availableSlotIds: null },
      { id: 'T4', name: 'Dr. Rivera', preferredSlotIds: [], availableSlotIds: null },
    ],
    groups: [35, 40, 28, 32].map((students, i) => ({ id: 'G' + (i + 1), name: 'G' + (i + 1), students })),
    rooms: [
      { id: 'R1', name: 'Hall A', capacity: 60 },
      { id: 'R2', name: 'Room 104', capacity: 40 },
      { id: 'R3', name: 'Lab 2', capacity: 48 },
    ],
    dates: ['2025-05-12', '2025-05-13', '2025-05-14'].map((date, i) => ({
      id: 'D' + (i + 1), date,
      slots: [
        { id: 'D' + (i + 1) + '_AM', start: '09:00', end: '11:00' },
        { id: 'D' + (i + 1) + '_PM', start: '13:00', end: '15:00' },
      ],
    })),
    preferences: { s1: { enabled: true, weight: 6 }, s2: { enabled: true, weight: 5 }, s3: { enabled: true, weight: 7 } },
  }
}

export function withDates(draft: Draft, dates: ExamDate[]): Draft {
  const ids = new Set(dates.flatMap(date => date.slots.map(slot => slot.id)))
  return {
    ...draft, dates,
    teachers: draft.teachers.map(teacher => ({
      ...teacher,
      preferredSlotIds: teacher.preferredSlotIds.filter(id => ids.has(id)),
      availableSlotIds: teacher.availableSlotIds?.filter(id => ids.has(id)) ?? null,
    })),
  }
}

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
  const rooms = Boolean(draft.rooms.length) && draft.rooms.every(room => room.name.trim() && positive(room.capacity))
  const datesValid = dates.length > 0 && dates.length <= 7 && dates.every(isDate) && new Set(dates).size === dates.length &&
    Math.max(...dates.map(timestamp)) - Math.min(...dates.map(timestamp)) <= 6 * 86_400_000
  const slotsValid = Boolean(slots.length) && draft.dates.every(date => {
    const ordered = [...date.slots].sort((a, b) => a.start.localeCompare(b.start))
    return ordered.every((slot, i) => isTime(slot.start) && isTime(slot.end) && slot.start < slot.end &&
      (i === 0 || ordered[i - 1].end <= slot.start))
  })
  const preferences = Object.values(draft.preferences).every(preference =>
    Number.isInteger(preference.weight) && preference.weight >= 1 && preference.weight <= 10)
  const caseSize = sessions.length <= 100 && sessions.length * draft.rooms.length * slots.length <= 50_000
  const capacityWarning = Math.max(0, ...draft.groups.map(group => group.students)) >
    Math.max(0, ...draft.rooms.map(room => room.capacity))
  return {
    exams, rooms, dates: datesValid, slots: slotsValid, preferences, caseSize, capacityWarning,
    ready: exams && rooms && datesValid && slotsValid && preferences && caseSize,
    sessions: sessions.length, slotsTotal: slots.length,
  }
}

export function toCase(draft: Draft) {
  return {
    exams: draft.subjects.flatMap(subject => subject.sessions.map(session => ({
      id: session.id, subject: subject.name.trim(), student_group_ids: [session.groupId],
      teacher_id: session.teacherId, headcount: draft.groups.find(group => group.id === session.groupId)?.students ?? 0,
    }))),
    student_groups: draft.groups.map(group => ({ id: group.id, name: group.name.trim(), student_count: group.students })),
    teachers: draft.teachers.map(teacher => ({
      id: teacher.id, name: teacher.name.trim(), preferred_slot_ids: teacher.preferredSlotIds,
      available_slot_ids: teacher.availableSlotIds,
    })),
    rooms: draft.rooms.map(room => ({ id: room.id, name: room.name.trim(), capacity: room.capacity })),
    slots: draft.dates.flatMap(date => date.slots.map(slot => ({
      id: slot.id, day: dayName(date.date), start_time: slot.start, end_time: slot.end,
    }))),
    soft_objectives: draft.preferences,
  }
}
