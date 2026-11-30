import type { Weekday } from '@/models/scheduling'

export const weekdays: { id: Weekday; short: string; label: string }[] = [
  { id: 'mon', short: 'Mon', label: 'Monday' },
  { id: 'tue', short: 'Tue', label: 'Tuesday' },
  { id: 'wed', short: 'Wed', label: 'Wednesday' },
  { id: 'thu', short: 'Thu', label: 'Thursday' },
  { id: 'fri', short: 'Fri', label: 'Friday' },
  { id: 'sat', short: 'Sat', label: 'Saturday' },
  { id: 'sun', short: 'Sun', label: 'Sunday' },
]

export const weekdayIndex = (day: Weekday) => weekdays.findIndex(item => item.id === day)
export const weekdayLabel = (day: Weekday) => weekdays.find(item => item.id === day)?.label ?? day
export const weekdayShort = (day: Weekday) => weekdays.find(item => item.id === day)?.short ?? day
