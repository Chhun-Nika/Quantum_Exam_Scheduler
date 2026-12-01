import type { SolverRun } from '@/models/results'
import type { Draft } from '@/models/scheduling'
import { methodDetails, timetableSessions, weekdayNames } from './result-view'

const palette = [
  { fill: '#edf3fa', accent: '#6689b8' },
  { fill: '#f0edf8', accent: '#7e6ab0' },
  { fill: '#fbf3e6', accent: '#b88a43' },
  { fill: '#eaf5ef', accent: '#4d8d6d' },
  { fill: '#faedf0', accent: '#b66d79' },
  { fill: '#eaf5f4', accent: '#4f9292' },
]

function rgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

export async function exportTimetablePdf(run: SolverRun, draft: Draft) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const margin = 14
  const tableWidth = pageWidth - margin * 2
  const timeWidth = 27
  const dayWidth = (tableWidth - timeWidth) / draft.availability.length
  const headerTop = 25
  const headerHeight = 13
  const sessions = timetableSessions(run, draft)
  const subjects = [...new Map(sessions.map(session => [session.subjectId, {
    id: session.subjectId,
    name: session.name,
  }])).values()]
  const times = [...new Map(draft.availability.flatMap(day => day.timeslots.map(slot =>
    [`${slot.start}-${slot.end}`, { start: slot.start, end: slot.end }] as const))).values()]
    .sort((a, b) => a.start.localeCompare(b.start))

  pdf.setTextColor(...rgb('#1c2b25'))
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(18)
  pdf.text('Examination schedule', pageWidth / 2, 16, { align: 'center' })

  pdf.setDrawColor(...rgb('#e4e8e5'))
  pdf.setLineWidth(0.3)
  pdf.setFillColor(...rgb('#f1f4f2'))
  pdf.rect(margin, headerTop, timeWidth, headerHeight, 'FD')
  pdf.setTextColor(...rgb('#1c2b25'))
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(9)
  pdf.text('Time', margin + 4, headerTop + 8)
  draft.availability.forEach((day, index) => {
    const x = margin + timeWidth + dayWidth * index
    pdf.setFillColor(...rgb('#f1f4f2'))
    pdf.setDrawColor(...rgb('#e4e8e5'))
    pdf.rect(x, headerTop, dayWidth, headerHeight, 'FD')
    pdf.setTextColor(...rgb('#1c2b25'))
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(9)
    pdf.text(weekdayNames[day.day], x + dayWidth / 2, headerTop + 8, { align: 'center' })
  })

  let rowTop = headerTop + headerHeight
  times.forEach(time => {
    const maximumSessions = Math.max(1, ...draft.availability.map(day =>
      sessions.filter(session => session.day === day.day && session.start === time.start && session.end === time.end).length))
    const rowHeight = Math.max(31, maximumSessions * 27 + 6)

    pdf.setFillColor(...rgb('#fafbfa'))
    pdf.rect(margin, rowTop, timeWidth, rowHeight, 'FD')
    pdf.setTextColor(...rgb('#1c2b25'))
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(10)
    pdf.text(time.start, margin + 4, rowTop + 10)
    pdf.setTextColor(...rgb('#8a978f'))
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    pdf.text(time.end, margin + 4, rowTop + 16)

    draft.availability.forEach((day, dayIndex) => {
      const cellX = margin + timeWidth + dayWidth * dayIndex
      pdf.setFillColor(...rgb('#fafbfa'))
      pdf.rect(cellX, rowTop, dayWidth, rowHeight, 'FD')
      const cellSessions = sessions.filter(session =>
        session.day === day.day && session.start === time.start && session.end === time.end)

      cellSessions.forEach((session, sessionIndex) => {
        const subjectIndex = Math.max(0, draft.subjects.findIndex(subject => subject.id === session.subjectId))
        const colors = palette[subjectIndex % palette.length]
        const blockX = cellX + 3
        const blockY = rowTop + 3 + sessionIndex * 27
        const blockWidth = dayWidth - 6
        const blockHeight = 24
        pdf.setDrawColor(...rgb(colors.fill))
        pdf.setFillColor(...rgb(colors.fill))
        pdf.roundedRect(blockX, blockY, blockWidth, blockHeight, 2, 2, 'FD')
        pdf.setFillColor(...rgb(colors.accent))
        pdf.roundedRect(blockX, blockY, 1.5, blockHeight, 0.7, 0.7, 'F')

        const textX = blockX + 4
        pdf.setTextColor(...rgb('#6b7a72'))
        pdf.setFont('helvetica', 'normal')
        pdf.setFontSize(6.8)
        pdf.text(session.code, textX, blockY + 5)
        pdf.setTextColor(...rgb('#1c2b25'))
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(8.5)
        pdf.text(session.name, textX, blockY + 10, { maxWidth: blockWidth - 7 })
        pdf.setFont('helvetica', 'normal')
        pdf.setFontSize(7.2)
        pdf.text(session.group, textX, blockY + 15)
        pdf.setTextColor(...rgb('#6b7a72'))
        pdf.setFontSize(6.7)
        pdf.text(`${session.room}  ·  ${session.teacher}`, textX, blockY + 20, { maxWidth: blockWidth - 7 })
      })
    })
    rowTop += rowHeight
  })

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7.5)
  let legendX = margin
  const legendY = rowTop + 8
  subjects.forEach(subject => {
    const subjectIndex = Math.max(0, draft.subjects.findIndex(item => item.id === subject.id))
    const colors = palette[subjectIndex % palette.length]
    pdf.setFillColor(...rgb(colors.accent))
    pdf.circle(legendX + 1.6, legendY - 1, 1.6, 'F')
    pdf.setTextColor(...rgb('#5c6b64'))
    pdf.text(subject.name, legendX + 5, legendY)
    legendX += pdf.getTextWidth(subject.name) + 13
  })

  const method = methodDetails[run.method].name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  pdf.save(`examination-schedule-${method}.pdf`)
}
