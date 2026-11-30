import { useState } from 'react'
import { Button, Icon } from '@/components/ui'
import { dayName, formatDate, nextDate } from '../utils/dates'
import { newId } from '../utils/draft'
import { positive } from '../utils/validation'
import type { ExamDate, Room, Slot } from '@/models/scheduling'

export function RoomRow({ room, index, onChange, onDelete }: {
  room: Room; index: number; onChange: (changes: Partial<Room>) => void; onDelete: () => void
}) {
  const valid = positive(room.capacity)
  const label = room.name || `room ${index + 1}`
  return <div className="room-grid room-row">
    <input aria-label={`Room ${index + 1} name`} value={room.name} placeholder="Room name"
      onChange={event => onChange({ name: event.target.value })} />
    <label className="suffix-input"><input aria-label={`Seating capacity for ${label}`} type="number" min={1} step={1}
      aria-invalid={!valid} value={room.capacity || ''} onChange={event => onChange({ capacity: Number(event.target.value) })} /><span>seats</span></label>
    <span className={`capacity-check ${valid ? 'capacity-valid' : 'capacity-invalid'}`}>
      <Icon name={valid ? 'check' : 'info'} size={15} /> {valid ? 'Valid capacity' : 'Enter a positive capacity'}
    </span>
    <Button variant="icon" aria-label={`Remove ${label}`} onClick={onDelete}><Icon name="trash" size={17} /></Button>
  </div>
}

export function RoomsEditor({ rooms, valid, onChange }: { rooms: Room[]; valid: boolean; onChange: (rooms: Room[]) => void }) {
  return <div className="section-content">
    <div className="room-grid session-labels" aria-hidden="true"><span>Room name</span><span>Seating capacity</span><span>Capacity check</span><span /></div>
    {rooms.map((room, index) => <RoomRow key={room.id} room={room} index={index}
      onChange={changes => onChange(rooms.map(item => item.id === room.id ? { ...item, ...changes } : item))}
      onDelete={() => onChange(rooms.filter(item => item.id !== room.id))} />)}
    <Button variant="text" onClick={() => onChange([...rooms, { id: newId(), name: '', capacity: 0 }])}>
      <Icon name="plus" size={17} /> Add room
    </Button>
    {!valid && <p className="issue" role="status">Add at least one named room and give every room a positive seating capacity.</p>}
    <p className="banner"><Icon name="info" />
      Room capacity is a hard constraint. Sessions will never be assigned to rooms that are too small.
    </p>
  </div>
}

export function TimeChip({ slot, day, onChange, onDelete }: {
  slot: Slot; day: string; onChange: (changes: Partial<Slot>) => void; onDelete: () => void
}) {
  return <div className="time-chip">
    <details className="inline-details">
      <summary aria-label={`Edit ${day} ${slot.start} to ${slot.end}`}>{slot.start || '—'}–{slot.end || '—'}</summary>
      <span className="time-edit popover">
        <label>Start time<input type="time" value={slot.start} onChange={event => onChange({ start: event.target.value })} /></label>
        <label>End time<input type="time" value={slot.end} onChange={event => onChange({ end: event.target.value })} /></label>
      </span>
    </details>
    <button className="chip-remove" type="button" aria-label={`Remove ${day} ${slot.start} to ${slot.end}`} onClick={onDelete}>
      <Icon name="close" size={13} />
    </button>
  </div>
}

const sorted = (dates: ExamDate[]) => [...dates].sort((a, b) => a.date.localeCompare(b.date))
const newSlot = (slots: Slot[]): Slot => {
  const lastEnd = slots.map(slot => slot.end).sort().at(-1) ?? ''
  const hour = Number(lastEnd.split(':')[0])
  return lastEnd && hour < 21
    ? { id: newId(), start: lastEnd, end: `${String(hour + 2).padStart(2, '0')}:${lastEnd.slice(3)}` }
    : { id: newId(), start: '09:00', end: '11:00' }
}

export function DateRow({ item, onChange, onDelete }: {
  item: ExamDate; onChange: (changes: Partial<ExamDate>) => void; onDelete: () => void
}) {
  const day = dayName(item.date)
  const [month, number] = formatDate(item.date).split(' ')
  return <div className="date-row">
    <details className="inline-details date-edit">
      <summary aria-label={`Edit examination date ${formatDate(item.date)}`}>
        <strong>{item.date ? number : '—'}</strong><span>{item.date ? month : ''}<small>{item.date.slice(0, 4)}</small></span>
      </summary>
      <span className="popover"><label>Examination date<input type="date" value={item.date}
        onChange={event => onChange({ date: event.target.value })} /></label></span>
    </details>
    <div className="date-label"><strong>{day}</strong><span>{item.slots.length} available {item.slots.length === 1 ? 'timeslot' : 'timeslots'}</span></div>
    <div className="time-chips">
      {item.slots.map(slot => <TimeChip key={slot.id} slot={slot} day={day}
        onChange={changes => onChange({ slots: item.slots.map(old => old.id === slot.id ? { ...old, ...changes } : old) })}
        onDelete={() => onChange({ slots: item.slots.filter(old => old.id !== slot.id) })} />)}
      <Button variant="dashed" className="add-time" aria-label={`Add time on ${day}`}
        onClick={() => onChange({ slots: [...item.slots, newSlot(item.slots)] })}><Icon name="plus" size={14} /> Add time</Button>
    </div>
    <Button variant="icon" aria-label={`Remove examination date ${formatDate(item.date)}`} onClick={onDelete}><Icon name="trash" size={17} /></Button>
  </div>
}

export function AvailabilityEditor({ dates, validDates, validSlots, onChange }: {
  dates: ExamDate[]; validDates: boolean; validSlots: boolean; onChange: (dates: ExamDate[]) => void
}) {
  const [rangeOpen, setRangeOpen] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [rangeError, setRangeError] = useState('')
  const ordered = sorted(dates)
  const first = ordered.find(item => item.date)?.date
  const last = ordered.at(-1)?.date
  const template = ordered.find(item => item.slots.length)
  const rangeLabel = first && last ? `${formatDate(first)}${last === first ? '' : `–${formatDate(last)}`}, ${first.slice(0, 4)}` : 'Choose date range'

  function applyRange() {
    if (!start || !end || start > end) {
      setRangeError('Choose a start date and an end date.')
      return
    }
    if (Date.parse(end) - Date.parse(start) > 6 * 86_400_000) {
      setRangeError('Choose a range of up to seven days.')
      return
    }
    const result: ExamDate[] = []
    const dayCount = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1
    let date = start
    for (let day = 0; day < dayCount; day += 1) {
      result.push(dates.find(item => item.date === date) ?? { id: newId(), date, slots: [] })
      if (day + 1 < dayCount) date = nextDate(date)
    }
    onChange(result)
    setRangeOpen(false)
  }

  function applyTimes() {
    if (!template) return
    onChange(dates.map(date => {
      const unmatched = new Set(date.slots)
      const slots = template.slots.map(slot => {
        const existing = [...unmatched].find(item => item.start === slot.start && item.end === slot.end)
        if (!existing) return { ...slot, id: newId() }
        unmatched.delete(existing)
        return existing
      })
      return { ...date, slots }
    }))
  }

  return <div className="section-content">
    <div className="availability-tools">
      <div className="range-anchor">
        <Button aria-expanded={rangeOpen} aria-controls="dates-range" onClick={() => {
          setStart(first ?? ''); setEnd(last ?? ''); setRangeError(''); setRangeOpen(!rangeOpen)
        }}><Icon name="calendar" size={17} /> {rangeLabel} <Icon name="down" size={14} /></Button>
        {rangeOpen && <div className="popover range-popup" id="dates-range"
          onKeyDown={event => { if (event.key === 'Escape') setRangeOpen(false) }}>
          <label>Start date<input type="date" value={start} onChange={event => setStart(event.target.value)} /></label>
          <label>End date<input type="date" value={end} onChange={event => setEnd(event.target.value)} /></label>
          {rangeError && <span className="issue" role="alert">{rangeError}</span>}
          <Button variant="primary" onClick={applyRange}>Apply date range</Button>
        </div>}
      </div>
      <Button onClick={applyTimes} disabled={!template || dates.length < 2}><Icon name="swap" size={17} /> Apply times to all dates</Button>
    </div>
    {ordered.map(item => <DateRow key={item.id} item={item}
      onChange={changes => onChange(dates.map(old => old.id === item.id ? { ...old, ...changes } : old))}
      onDelete={() => onChange(dates.filter(old => old.id !== item.id))} />)}
    <Button variant="dashed" onClick={() => onChange([...dates, { id: newId(), date: last ? nextDate(last) : '2025-05-12', slots: [] }])}>
      <Icon name="plus" size={17} /> Add examination date
    </Button>
    {!validDates && <p className="issue" role="status">Choose distinct examination dates within a seven-day range.</p>}
    {!validSlots && <p className="issue" role="status">Add at least one complete timeslot. Timeslots on the same date must have an end after their start and cannot overlap.</p>}
  </div>
}
