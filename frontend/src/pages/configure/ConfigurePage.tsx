import { Dropdown, LimitBadge, SectionCard } from '@/components/ui'
import { SummaryPanel } from './components/SummaryPanel'
import { withAvailability } from './utils/draft'
import type { ValidationState } from './utils/validation'
import type { Draft } from '@/models/scheduling'
import type { EligibilityReport } from '@/models/results'
import { PreferencesEditor } from './components/Preferences'
import { AvailabilityEditor, RoomsEditor, TeacherAvailabilityEditor } from './components/Resources'
import { Directory, SessionsEditor } from './components/Sessions'
import { V1_LIMITS } from './utils/limits'
import { testDraft, testQubitCounts } from './utils/defaults'

type UpdateDraft = (transform: (current: Draft) => Draft) => void

export function ConfigurePage({ draft, state, storageUnavailable, pending, error, eligibility, qubitLoading, update, onContinue }: {
  draft: Draft
  state: ValidationState
  storageUnavailable: boolean
  pending: boolean
  error: string
  eligibility?: EligibilityReport
  qubitLoading: boolean
  update: UpdateDraft
  onContinue: () => void
}) {
  const activePreferences = Object.values(draft.preferences).filter(preference => preference.enabled).length
  const assignedTeacherIds = new Set(draft.subjects.flatMap(subject =>
    subject.sessions.map(session => session.teacherId).filter(Boolean)))
  const assignedTeachers = draft.teachers.filter(teacher => assignedTeacherIds.has(teacher.id))
  return <>
    <header className="page-heading configure-page-heading">
      <div>
        <h1>Configure scheduling problem</h1>
        <p className="intro">Define examination sessions and available resources. The optimizer will assign rooms and timeslots for you.</p>
        {storageUnavailable && <p className="issue" role="status">Local saving unavailable</p>}
      </div>
      <Dropdown label="Test" value="" placeholder="Test" emptyMessage="No test cases available."
        className="test-case-dropdown"
        options={testQubitCounts.map(qubits => ({
          value: String(qubits), label: `${qubits} qubits`,
        }))}
        onChange={value => {
          const qubits = testQubitCounts.find(count => String(count) === value)
          if (qubits !== undefined) update(() => testDraft(qubits))
        }} />
    </header>
    <div className="configure-grid">
      <div className="configure-sections">
        <SectionCard icon="users" title="Teachers & student groups"
          description="Define reusable teachers and student groups before creating examination sessions.">
          <Directory draft={draft} update={update} />
        </SectionCard>
        <SectionCard icon="book" title="Examination sessions"
          description="Add subjects, then define each student group and assigned teacher."
          limits={<>
            <LimitBadge current={draft.subjects.length} maximum={V1_LIMITS.subjects} label="subjects" />
            <LimitBadge current={state.sessions} maximum={V1_LIMITS.sessions} label="sessions" />
          </>}>
          <SessionsEditor draft={draft} update={update} valid={state.exams} />
        </SectionCard>
        <SectionCard icon="building" title="Rooms"
          description="Add rooms available for examinations and their seating capacities."
          limits={<>
            <LimitBadge current={draft.rooms.length} maximum={V1_LIMITS.rooms} label="rooms" />
          </>}>
          <RoomsEditor rooms={draft.rooms} valid={state.rooms}
            onChange={rooms => update(previous => rooms.length <= V1_LIMITS.rooms
              ? { ...previous, rooms } : previous)} />
        </SectionCard>
        <SectionCard icon="calendar" title="Schedule availability"
          description="Choose the days of the week and the timeslots available on each day."
          limits={<>
            <LimitBadge current={draft.availability.length} maximum={V1_LIMITS.days} label="days" />
            <LimitBadge current={state.slotsTotal} maximum={V1_LIMITS.totalTimeslots} label="timeslots" />
          </>}>
          <AvailabilityEditor availability={draft.availability} validDays={state.days} validSlots={state.slots}
            onChange={availability => update(previous => availability.length <= V1_LIMITS.days &&
              availability.every(item => item.timeslots.length <= V1_LIMITS.timeslotsPerDay)
              ? withAvailability(previous, availability) : previous)} />
          <TeacherAvailabilityEditor teachers={assignedTeachers} availability={draft.availability}
            onChange={(teacherId, availableSlotIds) => update(previous => ({
              ...previous,
              teachers: previous.teachers.map(teacher => teacher.id === teacherId ? {
                ...teacher,
                availableSlotIds,
                preferredSlotIds: availableSlotIds == null
                  ? teacher.preferredSlotIds
                  : teacher.preferredSlotIds.filter(id => availableSlotIds.includes(id)),
              } : teacher),
            }))} />
        </SectionCard>
        <SectionCard icon="sliders" title="Optimization preferences"
          description="Optional goals improve schedule quality but never override hard constraints."
          limits={<span className="preference-active-pill">{activePreferences} of 3 active</span>}>
          <PreferencesEditor preferences={draft.preferences} availability={draft.availability} teachers={assignedTeachers}
            onChange={(key, preference) => update(previous => ({
              ...previous, preferences: { ...previous.preferences, [key]: preference },
            }))}
            onSlotsChange={(teacherId, preferredSlotIds) => update(previous => ({
              ...previous, teachers: previous.teachers.map(teacher => teacher.id === teacherId
                ? { ...teacher, preferredSlotIds } : teacher),
            }))} />
        </SectionCard>
      </div>
      <SummaryPanel draft={draft} state={state} pending={pending} error={error} eligibility={eligibility}
        qubitLoading={qubitLoading}
        onContinue={onContinue} />
    </div>
  </>
}
