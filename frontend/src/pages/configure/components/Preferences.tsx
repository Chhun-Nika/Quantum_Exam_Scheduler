import { Button, Icon, Slider, Toggle } from '@/components/ui'
import type { IconName } from '@/components/ui'
import { weekdayLabel } from '../utils/weekdays'
import type { AvailabilityDay, Objective, Preference, Teacher } from '@/models/scheduling'
import type { ReactNode } from 'react'

const objectives: { key: Objective; title: string; description: string; icon: IconName }[] = [
  { key: 's1', title: 'Spread exams', description: 'Prefer exams for the same student group on different days.', icon: 'calendar' },
  { key: 's2', title: 'Room utilization', description: 'Prefer rooms with fewer unused seats while respecting capacity.', icon: 'building' },
  { key: 's3', title: 'Teacher preferences', description: 'Prefer timeslots selected by each assigned teacher.', icon: 'users' },
]

export function PreferenceCard({ objective, preference, onChange, children }: {
  objective: typeof objectives[number]; preference: Preference; onChange: (preference: Preference) => void;
  children?: ReactNode
}) {
  return <article className={`preference-card ${preference.enabled ? 'preference-enabled' : ''}`}>
    <div className="preference-heading">
      <span className="icon-chip"><Icon name={objective.icon} /></span>
      <h3>{objective.title}</h3>
      <Toggle label={`Enable ${objective.title}`} checked={preference.enabled}
        onChange={enabled => onChange({ enabled, weight: enabled
          ? preference.weight >= 1 ? preference.weight : 5
          : preference.weight })} />
    </div>
    <p className="preference-description">{objective.description}</p>
    {children && <div className={`preference-expansion ${preference.enabled ? 'preference-expansion-open' : ''}`}
      inert={!preference.enabled}><div>{children}</div></div>}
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
  const count = teacher.preferredSlotIds.length
  return <div className="teacher-slots">
    <div className="teacher-heading">
      <span className="teacher-avatar" aria-hidden="true">{name.trim().split(/\s+/).at(-1)?.[0]}</span>
      <div><strong>{name}</strong><span>{count} preferred {count === 1 ? 'timeslot' : 'timeslots'}</span></div>
      <Button variant="text" disabled={!count} onClick={() => onChange([])} aria-label={`Clear all preferences for ${name}`}>Clear all</Button>
    </div>
    <div className="teacher-slot-grid">
      {availability.flatMap(item => item.timeslots.map(timeslot => {
        const selected = teacher.preferredSlotIds.includes(timeslot.id)
        return <label key={timeslot.id} className={`slot-option ${selected ? 'slot-selected' : ''}`}>
          <input type="checkbox" checked={selected} onChange={() => onChange(selected
            ? teacher.preferredSlotIds.filter(id => id !== timeslot.id)
            : [...teacher.preferredSlotIds, timeslot.id])} />
          <span><strong>{weekdayLabel(item.day)}</strong><span>{timeslot.start}–{timeslot.end}</span></span>
        </label>
      }))}
    </div>
  </div>
}

export function PreferencesEditor({ preferences, availability, teachers, onChange, onSlotsChange }: {
  preferences: Record<Objective, Preference>; availability: AvailabilityDay[]; teachers: Teacher[]
  onChange: (key: Objective, preference: Preference) => void; onSlotsChange: (teacherId: string, slotIds: string[]) => void
}) {
  return <div className="section-content">
    <div className="preferences-grid">
      {objectives.map(objective => <PreferenceCard key={objective.key} objective={objective}
        preference={preferences[objective.key]} onChange={value => onChange(objective.key, value)}>
        {objective.key === 's3' && <section className="teacher-preferences" aria-labelledby="teacher-preferences-title">
          <div className="teacher-panel-title">
            <span className="icon-chip"><Icon name="clock" size={21} /></span>
            <div><h3 id="teacher-preferences-title">Teacher preferred timeslots</h3>
              <p>Select one or more existing examination timeslots for each teacher.</p></div>
            <span className="purple-pill">Priority · {preferences.s3.weight}</span>
          </div>
          <p className="banner purple-banner"><Icon name="info" />
            These are optional preferences, not availability restrictions. Teachers with no selections receive no preference penalty.
          </p>
          {teachers.map(teacher => <TeacherSlotGrid key={teacher.id} teacher={teacher} availability={availability}
            onChange={slots => onSlotsChange(teacher.id, slots)} />)}
        </section>}
      </PreferenceCard>)}
    </div>
  </div>
}
