import type { Draft } from '@/models/scheduling'

export const storageKey = 'qsched-configure-v1'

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
    groups: [35, 40, 28, 32].map((students, index) => ({
      id: 'G' + (index + 1), name: 'G' + (index + 1), students,
    })),
    rooms: [
      { id: 'R1', name: 'Hall A', capacity: 60 },
      { id: 'R2', name: 'Room 104', capacity: 40 },
      { id: 'R3', name: 'Lab 2', capacity: 48 },
    ],
    dates: ['2025-05-12', '2025-05-13', '2025-05-14'].map((date, index) => ({
      id: 'D' + (index + 1), date,
      slots: [
        { id: 'D' + (index + 1) + '_AM', start: '09:00', end: '11:00' },
        { id: 'D' + (index + 1) + '_PM', start: '13:00', end: '15:00' },
      ],
    })),
    preferences: {
      s1: { enabled: true, weight: 6 },
      s2: { enabled: true, weight: 5 },
      s3: { enabled: true, weight: 7 },
    },
  }
}
