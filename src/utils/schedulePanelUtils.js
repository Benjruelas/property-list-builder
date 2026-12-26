export function timeOfDayFraction(date) {
  return (date.getHours() + date.getMinutes() / 60) / 24
}

export function formatHourLabel(h) {
  if (h === 0) return '12 AM'
  if (h === 12) return '12 PM'
  return h < 12 ? `${h} AM` : `${h - 12} PM`
}

export function formatSchedulePeriodLabel(viewMode, { weekDays, dayViewDate, viewYear, viewMonth }) {
  if (viewMode === 'week' && weekDays.length) {
    const start = weekDays[0]
    const end = weekDays[6]
    const startMonth = start.toLocaleDateString('en-US', { month: 'short' })
    if (start.getMonth() === end.getMonth()) {
      return `${startMonth} ${start.getDate()} – ${end.getDate()}`
    }
    return `${startMonth} ${start.getDate()} – ${end.toLocaleDateString('en-US', { month: 'short' })} ${end.getDate()}`
  }
  if (viewMode === 'day' && dayViewDate) {
    return dayViewDate.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
  }
  return `${new Date(viewYear, viewMonth).toLocaleString('default', { month: 'long' })} ${viewYear}`
}
