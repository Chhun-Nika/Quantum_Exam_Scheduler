import { SectionCard } from '@/components/ui'
import { SummaryPanel } from '@/components/layout/Workspace'
import { withDates } from '@/lib/configure-model'
import type { ValidationState } from '@/lib/configure-model'
import type { Draft } from '@/models/scheduling'
import { PreferencesEditor } from './Preferences'
import { AvailabilityEditor, RoomsEditor } from './Resources'
import { Directory, SessionsEditor } from './Sessions'

type UpdateDraft = (transform: (current: Draft) => Draft) => void

export function ConfigurePage({ draft, state, storageUnavailable, pending, error, update, onContinue }: {
  draft: Draft
  state: ValidationState
  storageUnavailable: boolean
  pending: boolean
  error: string
  update: UpdateDraft
  onContinue: () => void
}) {
  return <>
    <header className="page-heading">
      <h1>Configure scheduling problem</h1>
      <p className="intro">Define examination sessions and available resources. The optimizer will assign rooms and timeslots for you.</p>
      {storageUnavailable && <p className="issue" role="status">Local saving unavailable</p>}
    </header>
    <div className="configure-grid">
      <div className="configure-sections">
        <SectionCard icon="users" title="Teachers & student groups"
          description="Define reusable teachers and student groups before creating examination sessions.">
          <Directory draft={draft} update={update} />
        </SectionCard>
        <SectionCard icon="book" title="Examination sessions"
          description="Add subjects, then define each student group and assigned teacher.">
          <SessionsEditor draft={draft} update={update} valid={state.exams} />
        </SectionCard>
        <SectionCard icon="building" title="Rooms"
          description="Add rooms available for examinations and their seating capacities.">
          <RoomsEditor rooms={draft.rooms} valid={state.rooms}
            onChange={rooms => update(previous => ({ ...previous, rooms }))} />
        </SectionCard>
        <SectionCard icon="calendar" title="Schedule availability"
          description="Choose examination dates and the timeslots available on each date.">
          <AvailabilityEditor dates={draft.dates} validDates={state.dates} validSlots={state.slots}
            onChange={dates => update(previous => withDates(previous, dates))} />
        </SectionCard>
        <SectionCard icon="sliders" title="Optimization preferences"
          description="Optional goals improve schedule quality but never override hard constraints.">
          <PreferencesEditor preferences={draft.preferences} dates={draft.dates} teachers={draft.teachers}
            onChange={(key, preference) => update(previous => ({
              ...previous, preferences: { ...previous.preferences, [key]: preference },
            }))}
            onSlotsChange={(teacherId, preferredSlotIds) => update(previous => ({
              ...previous, teachers: previous.teachers.map(teacher => teacher.id === teacherId
                ? { ...teacher, preferredSlotIds } : teacher),
            }))} />
        </SectionCard>
      </div>
      <SummaryPanel draft={draft} state={state} pending={pending} error={error} onContinue={onContinue} />
    </div>
  </>
}
