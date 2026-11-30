import { Button, Icon, Slider, Toggle } from '@/components/ui'
import type { IconName } from '@/components/ui'
import { dayName } from '@/lib/configure-model'
import type { ExamDate, Objective, Preference, Teacher } from '@/models/scheduling'

const objectives: { key: Objective; title: string; description: string; icon: IconName }[] = [
  { key: 's1', title: 'Spread exams', description: 'Prefer exams for the same student group on different days.', icon: 'calendar' },
  { key: 's2', title: 'Room utilization', description: 'Prefer rooms with fewer unused seats while respecting capacity.', icon: 'building' },
  { key: 's3', title: 'Teacher preferences', description: 'Prefer timeslots selected by each assigned teacher.', icon: 'users' },
]

export function PreferenceCard({ objective, preference, onChange }: {
  objective: typeof objectives[number]; preference: Preference; onChange: (preference: Preference) => void
}) {
  return <article className={`preference-card ${preference.enabled ? 'preference-enabled' : ''}`}>
    <div className="preference-heading"><span className="icon-chip"><Icon name={objective.icon} /></span>
      <span className="preference-code">{objective.key.toUpperCase()}</span></div>
    <div className="preference-title"><h3>{objective.title}</h3>
      <Toggle label={`Enable ${objective.title}`} checked={preference.enabled}
        onChange={enabled => onChange({ ...preference, enabled })} />
    </div>
    <p>{objective.description}</p>
    <Slider label={`${objective.title} priority`} value={preference.weight} disabled={!preference.enabled}
      onChange={weight => onChange({ ...preference, weight })} />
  </article>
}

export function TeacherSlotGrid({ teacher, dates, onChange }: {
  teacher: Teacher; dates: ExamDate[]; onChange: (slotIds: string[]) => void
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
      {dates.flatMap(date => date.slots.map(slot => {
        const selected = teacher.preferredSlotIds.includes(slot.id)
        return <label key={slot.id} className={`slot-option ${selected ? 'slot-selected' : ''}`}>
          <input type="checkbox" checked={selected} onChange={() => onChange(selected
            ? teacher.preferredSlotIds.filter(id => id !== slot.id)
            : [...teacher.preferredSlotIds, slot.id])} />
          <span><strong>{dayName(date.date)}</strong><span>{slot.start}–{slot.end}</span></span>
        </label>
      }))}
    </div>
  </div>
}

export function PreferencesEditor({ preferences, dates, teachers, onChange, onSlotsChange }: {
  preferences: Record<Objective, Preference>; dates: ExamDate[]; teachers: Teacher[]
  onChange: (key: Objective, preference: Preference) => void; onSlotsChange: (teacherId: string, slotIds: string[]) => void
}) {
  return <div className="section-content">
    <div className="preferences-grid">
      {objectives.map(objective => <PreferenceCard key={objective.key} objective={objective}
        preference={preferences[objective.key]} onChange={value => onChange(objective.key, value)} />)}
    </div>
    {preferences.s3.enabled && <section className="teacher-preferences" aria-labelledby="teacher-preferences-title">
      <div className="teacher-panel-title">
        <span className="icon-chip"><Icon name="clock" size={21} /></span>
        <div><h3 id="teacher-preferences-title">Teacher preferred timeslots</h3>
          <p>Select one or more existing examination timeslots for each teacher.</p></div>
        <span className="purple-pill">S3 priority · {preferences.s3.weight}</span>
      </div>
      <p className="banner purple-banner"><Icon name="info" />
        These are optional preferences, not availability restrictions. Teachers with no selections receive no S3 preference penalty.
      </p>
      {teachers.map(teacher => <TeacherSlotGrid key={teacher.id} teacher={teacher} dates={dates}
        onChange={slots => onSlotsChange(teacher.id, slots)} />)}
    </section>}
  </div>
}
