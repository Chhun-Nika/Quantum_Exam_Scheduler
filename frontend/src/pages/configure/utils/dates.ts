const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const calendar = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const timestamp = (date: string) => Date.parse(date + 'T00:00:00Z')

export const dayName = (date: string) => weekdays[new Date(timestamp(date)).getUTCDay()] ?? 'Choose a date'
export const formatDate = (date: string) => Number.isFinite(timestamp(date))
  ? calendar.format(timestamp(date)) : 'Choose a date'
export const nextDate = (date: string) => new Date(timestamp(date) + 86_400_000).toISOString().slice(0, 10)
export const isDate = (date: string) => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(timestamp(date))
export const isTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
export const dateTimestamp = timestamp
