import type { Draft } from '@/models/scheduling'

export const storageKey = 'qsched-configure-v3'

export function exampleDraft(): Draft {
  return {
    subjects: [
      { id: 'ml', name: 'Machine Learning', code: 'CS-402', sessions: [
        { id: 'ML_G1', groupIds: ['G1'], teacherId: 'T1' },
        { id: 'ML_G2', groupIds: ['G2'], teacherId: 'T2' },
      ] },
      { id: 'qc', name: 'Quantum Computing', code: 'QC-410', sessions: [
        { id: 'QC_G3', groupIds: ['G3'], teacherId: 'T3' },
      ] },
      { id: 'ds', name: 'Data Structures', code: 'CS-204', sessions: [
        { id: 'DS_G4', groupIds: ['G4'], teacherId: 'T4' },
      ] },
    ],
    teachers: [
      { id: 'T1', name: 'Dr. Sok', preferredSlotIds: ['MON_09', 'TUE_13'], availableSlotIds: null },
      { id: 'T2', name: 'Ms. Chea', preferredSlotIds: ['MON_13'], availableSlotIds: null },
      { id: 'T3', name: 'Prof. A. Malik', preferredSlotIds: [], availableSlotIds: null },
      { id: 'T4', name: 'Dr. Rivera', preferredSlotIds: [], availableSlotIds: null },
    ],
    groups: [35, 40, 28, 32].map((students, index) => ({
      id: 'G' + (index + 1), name: 'G' + (index + 1), students,
    })),
    rooms: [
      { id: 'R1', name: 'Hall A', capacity: 60 },
      { id: 'R2', name: 'Room 104', capacity: 40 },
    ],
    availability: [
      { day: 'mon', timeslots: [
        { id: 'MON_09', start: '09:00', end: '11:00' },
        { id: 'MON_13', start: '13:00', end: '15:00' },
      ] },
      { day: 'tue', timeslots: [
        { id: 'TUE_09', start: '09:00', end: '11:00' },
        { id: 'TUE_13', start: '13:00', end: '15:00' },
      ] },
    ],
    preferences: {
      s1: { enabled: true, weight: 5 },
      s2: { enabled: true, weight: 5 },
      s3: { enabled: true, weight: 5 },
    },
  }
}
