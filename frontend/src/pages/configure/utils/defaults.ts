import type { Draft } from '@/models/scheduling'

export const storageKey = 'qsched-configure-v4'
export type TestQubitCount = 8 | 12 | 16

const emptyPreferences = () => ({
  s1: { enabled: false, weight: 0, lastWeight: 5 },
  s2: { enabled: false, weight: 0, lastWeight: 5 },
  s3: { enabled: false, weight: 0, lastWeight: 5 },
})

export function emptyDraft(): Draft {
  return {
    subjects: [],
    teachers: [],
    groups: [],
    rooms: [],
    availability: [],
    preferences: emptyPreferences(),
  }
}

export function testDraft(qubits: TestQubitCount): Draft {
  const sessionCount = qubits / 4
  return {
    subjects: Array.from({ length: sessionCount }, (_, index) => {
      const number = index + 1
      return {
        id: `TEST_SUBJECT_${number}`,
        name: `Test Subject ${number}`,
        code: `TEST-${number}`,
        sessions: [{ id: `TEST_EXAM_${number}`, groupIds: [`G${number}`], teacherId: `T${number}` }],
      }
    }),
    teachers: Array.from({ length: sessionCount }, (_, index) => ({
      id: `T${index + 1}`,
      name: `Teacher ${index + 1}`,
      preferredSlotIds: [],
      availableSlotIds: null,
    })),
    groups: Array.from({ length: sessionCount }, (_, index) => ({
      id: `G${index + 1}`,
      name: `Group ${index + 1}`,
      students: 20,
    })),
    rooms: [
      { id: 'R1', name: 'Room 1', capacity: 40 },
      { id: 'R2', name: 'Room 2', capacity: 40 },
    ],
    availability: [{ day: 'mon', timeslots: [
      { id: 'MON_09', start: '09:00', end: '11:00' },
      { id: 'MON_13', start: '13:00', end: '15:00' },
    ] }],
    preferences: emptyPreferences(),
  }
}
