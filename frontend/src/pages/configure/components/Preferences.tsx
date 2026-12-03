import { Button, Icon, Slider, Toggle } from '@/components/ui'
import type { IconName } from '@/components/ui'
import { weekdayLabel } from '../utils/weekdays'
import type { AvailabilityDay, Objective, Preference, Teacher } from '@/models/scheduling'

const objectives: { key: Objective; title: string; description: string; icon: IconName }[] = [
  { key: 's1', title: 'Spread exams', description: 'Prefer exams for the same student group on different days.', icon: 'calendar' },
  { key: 's2', title: 'Room utilization', description: 'Prefer rooms with fewer unused seats while respecting capacity.', icon: 'building' },
  { key: 's3', title: 'Teacher preferences', description: 'Prefer timeslots selected by each assigned teacher.', icon: 'users' },
]

const togglePreference = (preference: Preference, enabled: boolean): Preference => enabled
  ? { enabled: true, weight: preference.lastWeight ?? (preference.weight >= 1 ? preference.weight : 5) }
  : { enabled: false, weight: 0, lastWeight: preference.weight >= 1 ? preference.weight : preference.lastWeight ?? 5 }

export function PreferenceCard({ objective, preference, onChange }: {
  objective: typeof objectives[number]; preference: Preference; onChange: (preference: Preference) => void;
}) {
  return <article className={`preference-card ${preference.enabled ? 'preference-enabled' : ''}`}>
    <div className="preference-heading">
      <span className="icon-chip"><Icon name={objective.icon} /></span>
      <h3>{objective.title}</h3>
      <Toggle label={`Enable ${objective.title}`} checked={preference.enabled}
        onChange={enabled => onChange(togglePreference(preference, enabled))} />
    </div>
    <p className="preference-description">{objective.description}</p>
    <div className="preference-priority">
      {preference.enabled ? <>
        <div className="priority-heading"><strong>Priority</strong><span>{preference.weight}</span></div>
        <Slider label={`${objective.title} priority`} value={preference.weight}
          onChange={weight => onChange({ enabled: true, weight })} />
      </> : <p>Turn on to set a priority.</p>}
    </div>
  </article>
}

export function TeacherSlotGrid({ teacher, availability, onChange }: {
  teacher: Teacher; availability: AvailabilityDay[]; onChange: (slotIds: string[]) => void
}) {
  const name = teacher.name || 'Unnamed teacher'
  const timeslots = availability.flatMap(item => item.timeslots.map(timeslot => ({ ...timeslot, day: item.day })))
  const timeslotIds = new Set(timeslots.map(timeslot => timeslot.id))
  const availableIds = new Set(teacher.availableSlotIds ?? timeslotIds)
  const selectedIds = teacher.preferredSlotIds.filter(id => timeslotIds.has(id) && availableIds.has(id))
  const availableCount = timeslots.filter(timeslot => availableIds.has(timeslot.id)).length
  const count = selectedIds.length
  return <article className="teacher-preference-item">
    <header className="teacher-preference-item-header">
      <span className="teacher-avatar" aria-hidden="true">{name.trim().split(/\s+/).at(-1)?.[0]?.toUpperCase()}</span>
      <strong>{name}</strong>
      <span className={`teacher-selection-count ${count ? '' : 'teacher-selection-empty'}`}>
        {count ? `${count} of ${availableCount} selected` : 'None selected'}
      </span>
      <Button className="teacher-clear" variant="text" disabled={!count}
        onClick={() => onChange([])} aria-label={`Clear all preferences for ${name}`}>Clear</Button>
    </header>
    <div className="teacher-timeslot-options">
      {timeslots.map(timeslot => {
        const selected = selectedIds.includes(timeslot.id)
        const unavailable = !availableIds.has(timeslot.id)
        return <button type="button" key={timeslot.id} aria-pressed={selected} disabled={unavailable}
          aria-label={`${weekdayLabel(timeslot.day)} ${timeslot.start} to ${timeslot.end}${unavailable ? ', unavailable' : ''}`}
          className={`teacher-timeslot-chip ${selected ? 'teacher-timeslot-selected' : ''}${unavailable ? ' teacher-timeslot-disabled' : ''}`}
          onClick={() => onChange(selected
            ? selectedIds.filter(id => id !== timeslot.id)
            : [...selectedIds, timeslot.id])}>
          <span className="timeslot-selection-indicator">{selected && <Icon name="check" size={12} strokeWidth={2.2} />}</span>
          <span>{weekdayLabel(timeslot.day)} {timeslot.start}–{timeslot.end}{unavailable ? ' · Unavailable' : ''}</span>
        </button>
      })}
      {!timeslots.length && <p className="teacher-timeslot-empty">Add schedule timeslots to configure preferences.</p>}
    </div>
  </article>
}

export function TeacherPreferenceCard({ preference, teachers, availability, onChange, onSlotsChange }: {
  preference: Preference; teachers: Teacher[]; availability: AvailabilityDay[];
  onChange: (preference: Preference) => void; onSlotsChange: (teacherId: string, slotIds: string[]) => void
}) {
  return <article className={`preference-card teacher-preference-card ${preference.enabled ? 'preference-enabled' : ''}`}>
    <header className="teacher-preference-main-header">
      <span className="icon-chip"><Icon name="users" size={21} /></span>
      <div><h3>Teacher preferences</h3><p>Prefer timeslots selected by each assigned teacher.</p></div>
      <Toggle label="Enable Teacher preferences" checked={preference.enabled}
        onChange={enabled => onChange(togglePreference(preference, enabled))} />
    </header>
    {!preference.enabled && <div className="preference-priority teacher-preference-disabled">
      <p>Turn on to set a priority.</p>
    </div>}
    {preference.enabled && <div className="teacher-preference-settings">
      <section className="teacher-priority" aria-label="Teacher preference priority">
        <div className="priority-heading"><strong>Priority</strong><span>{preference.weight}</span></div>
        <Slider label="Teacher preferences priority" value={preference.weight}
          onChange={weight => onChange({ enabled: true, weight })} />
      </section>
      <section className="preferred-timeslots" aria-labelledby="preferred-timeslots-title">
        <h4 id="preferred-timeslots-title">Preferred timeslots</h4>
        <p>Optional. These are preferences, not restrictions. Teachers with no selection get no penalty.</p>
        <div className="teacher-preference-list">
          {teachers.map(teacher => <TeacherSlotGrid key={teacher.id} teacher={teacher} availability={availability}
            onChange={slots => onSlotsChange(teacher.id, slots)} />)}
          {!teachers.length && <div className="teacher-preference-empty">Assign a teacher to an examination session to configure preferences.</div>}
        </div>
      </section>
    </div>}
  </article>
}

export function PreferencesEditor({ preferences, availability, teachers, onChange, onSlotsChange }: {
  preferences: Record<Objective, Preference>; availability: AvailabilityDay[]; teachers: Teacher[]
  onChange: (key: Objective, preference: Preference) => void; onSlotsChange: (teacherId: string, slotIds: string[]) => void
}) {
  return <div className="section-content">
    <div className="preferences-grid">
      {objectives.filter(objective => objective.key !== 's3').map(objective => <PreferenceCard key={objective.key}
        objective={objective} preference={preferences[objective.key]}
        onChange={value => onChange(objective.key, value)} />)}
      <TeacherPreferenceCard preference={preferences.s3} teachers={teachers} availability={availability}
        onChange={value => onChange('s3', value)} onSlotsChange={onSlotsChange} />
    </div>
  </div>
}
