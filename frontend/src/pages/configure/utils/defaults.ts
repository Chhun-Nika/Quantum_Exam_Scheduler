import demo8 from '../../../../../data/optimization-demo.json'
import demo12 from '../../../../../data/optimization-demo-12qubit.json'
import demo16 from '../../../../../data/optimization-demo-16qubit.json'
import type { Draft, Weekday } from '@/models/scheduling'

export const storageKey = 'qsched-configure-v4'
export const testQubitCounts = [8, 12, 16] as const
type TestQubitCount = typeof testQubitCounts[number]
const testCases = { 8: demo8, 12: demo12, 16: demo16 }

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
  const testCase = testCases[qubits]
  const days = new Map<Weekday, Draft['availability'][number]>()
  for (const slot of testCase.slots) {
    const day = slot.day as Weekday
    const availability = days.get(day) ?? { day, timeslots: [] }
    availability.timeslots.push({ id: slot.id, start: slot.start_time, end: slot.end_time })
    days.set(day, availability)
  }
  return {
    subjects: testCase.exams.map(exam => ({
      id: exam.id,
      name: exam.subject,
      code: exam.id,
      sessions: [{ id: exam.id, groupIds: [...exam.student_group_ids], teacherId: exam.teacher_id }],
    })),
    teachers: testCase.teachers.map((teacher, index) => ({
      id: teacher.id,
      name: `Teacher ${index + 1}`,
      preferredSlotIds: [...teacher.preferred_slot_ids],
      availableSlotIds: null,
    })),
    groups: testCase.student_groups.map((group, index) => ({
      id: group.id,
      name: `Group ${index + 1}`,
      students: group.student_count,
    })),
    rooms: testCase.rooms.map((room, index) => ({
      id: room.id,
      name: `Room ${index + 1}`,
      capacity: room.capacity,
    })),
    availability: [...days.values()],
    preferences: {
      s1: { ...testCase.soft_objectives.s1 },
      s2: { ...testCase.soft_objectives.s2 },
      s3: { ...testCase.soft_objectives.s3 },
    },
  }
}
