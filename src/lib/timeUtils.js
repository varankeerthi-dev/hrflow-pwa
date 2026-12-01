export function formatTimeDisplay(time24) {
  if (!time24) return ''
  const [h, m] = time24.split(':').map(Number)
  const p = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, '0')} ${p}`
}

export function convertShorthand(val, period) {
  const digits = val.replace(/\D/g, '')
  let h
  let m
  if (digits.length === 3) {
    h = parseInt(digits[0], 10)
    m = parseInt(digits.slice(1), 10)
  } else if (digits.length === 4) {
    h = parseInt(digits.slice(0, 2), 10)
    m = parseInt(digits.slice(2), 10)
    if (h >= 13 && h <= 23 && m <= 59 && !period) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
  } else if (digits.length === 2) {
    const num = parseInt(digits, 10)
    if (num <= 12) {
      h = num
      m = 0
    } else if (num <= 23 && !period) {
      return `${String(num).padStart(2, '0')}:00`
    } else {
      h = new Date().getHours() % 12 || 12
      m = num > 59 ? 50 : num
    }
  } else if (digits.length === 1) {
    h = parseInt(digits, 10)
    m = 0
  } else {
    return null
  }

  if (h > 12) h = 12
  if (m > 59) m = 59

  let h24 = h
  if (period === 'PM' && h24 !== 12) h24 += 12
  if (period === 'AM' && h24 === 12) h24 = 0

  return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function parseFlexibleTime(val) {
  if (!val || typeof val !== 'string') return null
  const clean = val.trim()
  if (!clean) return null
  const lower = clean.toLowerCase()

  const isPM = lower.includes('p') || lower.includes('pm')
  const isAM = lower.includes('a') || lower.includes('am')

  const colonMatch = lower.match(/^(\d{1,2}):(\d{2})/)
  if (colonMatch) {
    let h = parseInt(colonMatch[1], 10)
    let m = parseInt(colonMatch[2], 10)
    if (m > 59) m = 59
    if (isPM && h < 12) h += 12
    else if (isAM && h === 12) h = 0
    if (h > 23) h = 23
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  }

  const period = isPM ? 'PM' : (isAM ? 'AM' : null)
  const digits = lower.replace(/\D/g, '')
  if (!digits) return null
  return convertShorthand(digits, period || (parseInt(digits, 10) >= 12 ? null : 'AM'))
}
