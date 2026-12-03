import { useEffect, useState } from 'react'
import { Button, Icon } from '@/components/ui'
import { newId } from '../utils/draft'
import { V1_LIMITS } from '../utils/limits'
import { boundedPositive } from '../utils/validation'
import { weekdayIndex, weekdayLabel, weekdayShort, weekdays } from '../utils/weekdays'
import type { AvailabilityDay, Room, Teacher, Timeslot, Weekday } from '@/models/scheduling'

export function RoomRow({ room, index, onChange, onDelete }: {
  room: Room; index: number; onChange: (changes: Partial<Room>) => void; onDelete: () => void
}) {
  const valid = boundedPositive(room.capacity, V1_LIMITS.roomCapacity)
  const label = room.name || `room ${index + 1}`
  return <div className="room-grid room-row">
    <input aria-label={`Room ${index + 1} name`} value={room.name} placeholder="Room name"
      onChange={event => onChange({ name: event.target.value })} />
    <label className="suffix-input"><input aria-label={`Seating capacity for ${label}`} type="number"
      inputMode="numeric" min={1} max={V1_LIMITS.roomCapacity} step={1}
      aria-invalid={!valid} value={room.capacity || ''} onChange={event => onChange({ capacity: Number(event.target.value) })} /><span>seats</span></label>
    <Button variant="icon" aria-label={`Remove ${label}`} onClick={onDelete}><Icon name="trash" size={17} /></Button>
  </div>
}

export function RoomsEditor({ rooms, valid, onChange }: { rooms: Room[]; valid: boolean; onChange: (rooms: Room[]) => void }) {
  return <div className="section-content">
    <div className="room-grid session-labels" aria-hidden="true"><span>Room name</span><span>Seating capacity</span><span /></div>
    {rooms.map((room, index) => <RoomRow key={room.id} room={room} index={index}
      onChange={changes => onChange(rooms.map(item => item.id === room.id ? { ...item, ...changes } : item))}
      onDelete={() => onChange(rooms.filter(item => item.id !== room.id))} />)}
    <Button variant="text" disabled={rooms.length >= V1_LIMITS.rooms}
      onClick={() => rooms.length < V1_LIMITS.rooms &&
        onChange([...rooms, { id: newId(), name: '', capacity: 0 }])}>
      <Icon name="plus" size={17} /> Add room
    </Button>
    {!valid && <p className="issue" role="status">Add one or two named rooms with a capacity from 1 to 200 seats.</p>}
  </div>
}

export function TimeChip({ timeslot, day, overlapping, open, onOpenChange, onChange, onDelete }: {
  timeslot: Timeslot; day: string; open: boolean; onOpenChange: (open: boolean) => void;
  overlapping: boolean; onChange: (changes: Partial<Timeslot>) => void; onDelete: () => void
}) {
  return <div className={`time-chip${overlapping ? ' time-chip-overlap' : ''}`}>
    <details className="inline-details" open={open}
      onToggle={event => onOpenChange(event.currentTarget.open)}>
      <summary aria-label={`Edit ${day} ${timeslot.start} to ${timeslot.end}`}>
        {timeslot.start || '—'}–{timeslot.end || '—'}
      </summary>
      <span className="time-edit popover">
        <label>Start time<input type="time" value={timeslot.start}
          onChange={event => onChange({ start: event.target.value })} /></label>
        <label>End time<input type="time" value={timeslot.end}
          onChange={event => onChange({ end: event.target.value })} /></label>
      </span>
    </details>
    <button className="chip-remove" type="button"
      aria-label={`Remove ${day} ${timeslot.start} to ${timeslot.end}`} onClick={onDelete}>
      <Icon name="close" size={13} />
    </button>
  </div>
}

const sorted = (availability: AvailabilityDay[]) =>
  [...availability].sort((left, right) => weekdayIndex(left.day) - weekdayIndex(right.day))

const newTimeslot = (timeslots: Timeslot[]): Timeslot => {
  const lastEnd = timeslots.map(timeslot => timeslot.end).sort().at(-1) ?? ''
  const hour = Number(lastEnd.split(':')[0])
  return lastEnd && hour < 21
    ? { id: newId(), start: lastEnd, end: `${String(hour + 2).padStart(2, '0')}:${lastEnd.slice(3)}` }
    : { id: newId(), start: '09:00', end: '11:00' }
}

export function DayRow({ item, openTimeslotId, onTimeslotOpenChange, onChange, onDelete }: {
  item: AvailabilityDay; openTimeslotId: string | null;
  onTimeslotOpenChange: (timeslotId: string, open: boolean) => void;
  onChange: (timeslots: Timeslot[]) => void; onDelete: () => void
}) {
  const label = weekdayLabel(item.day)
  const overlappingIds = new Set<string>()
  item.timeslots.forEach((timeslot, index) => {
    item.timeslots.slice(index + 1).forEach(other => {
      if (timeslot.start < other.end && other.start < timeslot.end) {
        overlappingIds.add(timeslot.id)
        overlappingIds.add(other.id)
      }
    })
  })
  return <div className="availability-day-row">
    <strong className="availability-day-name">{label}</strong>
    <div className="time-chips">
      {item.timeslots.map(timeslot => <TimeChip key={timeslot.id} timeslot={timeslot} day={label}
        overlapping={overlappingIds.has(timeslot.id)}
        open={openTimeslotId === timeslot.id}
        onOpenChange={open => onTimeslotOpenChange(timeslot.id, open)}
        onChange={changes => onChange(item.timeslots.map(old =>
          old.id === timeslot.id ? { ...old, ...changes } : old))}
        onDelete={() => onChange(item.timeslots.filter(old => old.id !== timeslot.id))} />)}
      <Button variant="dashed" className="add-time" aria-label={`Add time on ${label}`}
        disabled={item.timeslots.length >= V1_LIMITS.timeslotsPerDay}
        onClick={() => item.timeslots.length < V1_LIMITS.timeslotsPerDay &&
          onChange([...item.timeslots, newTimeslot(item.timeslots)])}>
        <Icon name="plus" size={14} /> Add time
      </Button>
    </div>
    <Button variant="icon" aria-label={`Remove ${label}`} onClick={onDelete}>
      <Icon name="trash" size={17} />
    </Button>
  </div>
}

export function AvailabilityEditor({ availability, validDays, validSlots, onChange }: {
  availability: AvailabilityDay[]; validDays: boolean; validSlots: boolean;
  onChange: (availability: AvailabilityDay[]) => void
}) {
  const [openTimeslotId, setOpenTimeslotId] = useState<string | null>(null)

  useEffect(() => {
    if (!openTimeslotId) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest('.inline-details')) {
        setOpenTimeslotId(null)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [openTimeslotId])

  const ordered = sorted(availability)
  const selected = new Set(ordered.map(item => item.day))
  const template = ordered.find(item => item.timeslots.length)
  const first = ordered[0]?.day
  const last = ordered.at(-1)?.day
  const summary = ordered.length
    ? `${ordered.length} ${ordered.length === 1 ? 'day' : 'days'}${ordered.length > 1 && first && last
      ? ` · ${weekdayShort(first)} - ${weekdayShort(last)}` : ''}`
    : 'No days selected'

  function toggleDay(day: Weekday) {
    const existing = availability.find(item => item.day === day)
    if (existing) {
      onChange(sorted(availability.filter(item => item.day !== day)))
      return
    }
    if (availability.length >= V1_LIMITS.days) return
    onChange(sorted([...availability, { day, timeslots: [] }]))
  }

  function copyTimes() {
    if (!template) return
    const overwrites = ordered.some(item => item.day !== template.day && item.timeslots.length)
    if (overwrites && !window.confirm('Replace the existing timeslots on the other selected days?')) return
    onChange(ordered.map(item => item.day === template.day ? item : {
      ...item,
      timeslots: template.timeslots.map(timeslot => ({ ...timeslot, id: newId() })),
    }))
  }

  return <div className="section-content">
    <div>
      <p className="availability-label">Examination days</p>
      <div className="weekday-selector">
        {weekdays.map(day => <button key={day.id} type="button" aria-pressed={selected.has(day.id)}
          disabled={!selected.has(day.id) && ordered.length >= V1_LIMITS.days}
          onClick={() => toggleDay(day.id)}>{day.short}</button>)}
      </div>
    </div>
    <div className="availability-summary-bar">
      <span>{summary}</span>
      {ordered.length >= 2 && <Button className="copy-times" variant="text" disabled={!template}
        onClick={copyTimes}><Icon name="copy" size={16} /> Copy times to all days</Button>}
    </div>
    {!ordered.length && <div className="availability-empty">Select at least one examination day above.</div>}
    {ordered.map(item => <DayRow key={item.day} item={item} openTimeslotId={openTimeslotId}
      onTimeslotOpenChange={(timeslotId, open) => setOpenTimeslotId(current =>
        open ? timeslotId : current === timeslotId ? null : current)}
      onChange={timeslots => onChange(ordered.map(old => old.day === item.day ? { ...old, timeslots } : old))}
      onDelete={() => toggleDay(item.day)} />)}
    {!validDays && ordered.length > 0 && <p className="issue" role="status">Select no more than two unique examination days.</p>}
    {validDays && !validSlots && <p className="issue" role="status">
      Add one or two complete timeslots per day, with four at most. Timeslots on the same day cannot overlap.
    </p>}
  </div>
}

export function TeacherAvailabilityEditor({ teachers, availability, onChange }: {
  teachers: Teacher[]; availability: AvailabilityDay[];
  onChange: (teacherId: string, availableSlotIds: string[] | null) => void
}) {
  const timeslots = availability.flatMap(item =>
    item.timeslots.map(timeslot => ({ ...timeslot, day: item.day })))
  const allSlotIds = timeslots.map(timeslot => timeslot.id)

  return <section className="teacher-availability" aria-labelledby="teacher-availability-title">
    <div className="teacher-availability-heading">
      <h3 id="teacher-availability-title">Teacher availability</h3>
      <p>Optional. Mark only the times when an assigned teacher cannot supervise an examination.</p>
    </div>
    <div className="teacher-availability-list">
      {teachers.map(teacher => {
        const available = new Set(teacher.availableSlotIds ?? allSlotIds)
        const unavailableCount = timeslots.filter(timeslot => !available.has(timeslot.id)).length
        const noAvailableSlots = Boolean(timeslots.length) && available.size === 0
        const name = teacher.name || 'Unnamed teacher'
        return <article className={`teacher-availability-item${noAvailableSlots ? ' teacher-availability-invalid' : ''}`}
          key={teacher.id}>
          <header className="teacher-availability-item-header">
            <span className="teacher-avatar" aria-hidden="true">
              {name.trim().split(/\s+/).at(-1)?.[0]?.toUpperCase()}
            </span>
            <strong>{name}</strong>
            <span className={`teacher-selection-count ${unavailableCount ? 'teacher-unavailable-count' : 'teacher-selection-empty'}`}>
              {unavailableCount ? `${unavailableCount} unavailable` : 'Available in all'}
            </span>
            <Button className="teacher-clear" variant="text" disabled={!unavailableCount}
              onClick={() => onChange(teacher.id, null)}
              aria-label={`Clear availability exceptions for ${name}`}>Clear</Button>
          </header>
          <div className="teacher-timeslot-options">
            {timeslots.map(timeslot => {
              const unavailable = !available.has(timeslot.id)
              return <button type="button" key={timeslot.id} aria-pressed={unavailable}
                className={`teacher-timeslot-chip teacher-unavailable-chip${unavailable ? ' teacher-timeslot-unavailable' : ''}`}
                onClick={() => {
                  const nextAvailable = new Set(available)
                  if (unavailable) nextAvailable.add(timeslot.id)
                  else nextAvailable.delete(timeslot.id)
                  const selected = allSlotIds.filter(id => nextAvailable.has(id))
                  onChange(teacher.id, selected.length === allSlotIds.length ? null : selected)
                }}>
                <span className="timeslot-selection-indicator">
                  {unavailable && <Icon name="close" size={11} strokeWidth={2.2} />}
                </span>
                <span>{weekdayLabel(timeslot.day)} {timeslot.start}–{timeslot.end}</span>
              </button>
            })}
            {!timeslots.length && <p className="teacher-timeslot-empty">Add schedule timeslots before setting teacher availability.</p>}
          </div>
          {noAvailableSlots && <p className="teacher-availability-error" role="status">
            Keep at least one timeslot available for this assigned teacher.
          </p>}
        </article>
      })}
      {!teachers.length && <div className="teacher-preference-empty">
        Assign a teacher to an examination session to configure availability.
      </div>}
    </div>
  </section>
}
