import React, { useState, useMemo, useContext, createContext } from 'react'
import { format, parseISO } from 'date-fns'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../../lib/firebase'
import { useAuth } from '../../hooks/useAuth'
import { useSubcontractors } from '../../hooks/useSubcontractors'
import { useSubcontractorLogs } from '../../hooks/useSubcontractorLogs'
import { formatTimeDisplay } from '../../lib/timeUtils'
import { formatINR } from '../../lib/salaryUtils'
import { Calendar as ShadcnCalendar, CalendarDayButton } from '../ui/calendar'
import Spinner from '../ui/Spinner'
import {
  CalendarDays,
  LayoutList,
  Search,
  Users,
  Building2,
  User,
  Utensils,
  Fuel,
  FileDown,
  X,
  HardHat
} from 'lucide-react'

const SubCalStatsContext = createContext(null)

function getTodayIso() {
  return new Date().toISOString().split('T')[0]
}

function getFirstDayOfCurrentMonthIso() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

function formatDateLabel(dateStr, pattern = 'dd MMM yyyy') {
  if (!dateStr) return '—'
  try {
    const parsed = parseISO(String(dateStr).slice(0, 10))
    if (!isNaN(parsed.getTime())) return format(parsed, pattern)
  } catch {
    // ignore
  }
  return String(dateStr)
}

function formatOtLabel(otStr) {
  if (!otStr || otStr === '00:00') return '—'
  const [h, m] = String(otStr).split(':').map(Number)
  const mins = (h || 0) * 60 + (m || 0)
  return mins >= 30 ? otStr : '—'
}

function isAbsentSubLog(l) {
  return l?.status === 'Absent' || Boolean(l?.isAbsent)
}

function SubcontractorCalendarDayButton({ day, modifiers, className, ...props }) {
  const dailyStats = useContext(SubCalStatsContext)
  const d = day?.date
  const dateKey = d
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    : ''
  const stat = dateKey && dailyStats ? dailyStats.get(dateKey) : null
  const manpower = stat?.manpower || 0
  const absentCount = stat?.absentCount || 0
  const count = stat?.count || 0
  const isSelected = Boolean(modifiers?.selected)
  const isToday = Boolean(modifiers?.today)
  const isOutside = Boolean(modifiers?.outside)

  const titleText = d
    ? `${format(d, 'dd MMM yyyy')}${count > 0 ? ` — ${count} entr${count === 1 ? 'y' : 'ies'} (${manpower} manpower${absentCount > 0 ? `, ${absentCount} absent` : ''})` : ' — No logs'}`
    : undefined

  return (
    <CalendarDayButton
      day={day}
      modifiers={modifiers}
      title={titleText}
      aria-current={isToday ? 'date' : undefined}
      className={`relative !aspect-auto h-12 min-h-[48px] min-w-[44px] w-full flex flex-col items-center justify-center gap-1 py-1 px-0.5 rounded-lg border transition-colors ${
        isSelected
          ? `border-blue-600 ${isToday ? 'ring-2 ring-blue-300 ring-inset' : ''}`
          : count > 0 && manpower === 0 && absentCount > 0
            ? `border-rose-200/80 bg-rose-50/45 hover:bg-rose-50 ${isToday ? 'ring-2 ring-blue-600 ring-inset' : ''}`
          : count > 0
            ? `border-blue-200/80 bg-blue-50/45 hover:bg-blue-50 ${isToday ? 'ring-2 ring-blue-600 ring-inset' : ''}`
            : isToday
              ? 'border-transparent bg-blue-50/40 hover:bg-blue-50 ring-2 ring-blue-600 ring-inset'
              : 'border-transparent hover:bg-slate-50'
      } ${className || ''}`}
      {...props}
    >
      {isToday && (
        <span
          className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-blue-600'}`}
          aria-hidden="true"
        />
      )}
      <span
        className={`text-xs font-semibold leading-tight ${
          isSelected
            ? 'text-white'
            : isToday
              ? 'text-blue-700 font-bold'
              : isOutside
                ? 'text-slate-500'
                : 'text-slate-800'
        }`}
      >
        {d?.getDate()}
      </span>
      {count > 0 ? (
        <span
          className={`text-[10px] font-body tabular-nums font-bold leading-tight truncate max-w-full ${
            isSelected ? 'text-white/95' : (manpower === 0 && absentCount > 0 ? 'text-rose-700' : 'text-blue-700')
          }`}
        >
          {manpower > 0 ? `${manpower} MP${absentCount > 0 ? ` · ${absentCount}A` : ''}` : `${absentCount} Absent`}
        </span>
      ) : (
        <span className="h-[12px]" aria-hidden="true" />
      )}
    </CalendarDayButton>
  )
}

export default function SubcontractorAttendanceReportTab() {
  const { user } = useAuth()
  const { subcontractors, subcontractorNames } = useSubcontractors(user?.orgId, user)
  const { logs, loading: logsLoading } = useSubcontractorLogs(user?.orgId, user)

  const [viewMode, setViewMode] = useState('table') // 'table' | 'calendar'
  const [fromDate, setFromDate] = useState(getFirstDayOfCurrentMonthIso)
  const [toDate, setToDate] = useState(getTodayIso)
  const [selectedMonthPreset, setSelectedMonthPreset] = useState(() => new Date().toISOString().slice(0, 7))
  const [contractorFilter, setContractorFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all') // 'all' | 'company' | 'individual'
  const [siteFilter, setSiteFilter] = useState('')
  const [siteOptions, setSiteOptions] = useState([])

  // Calendar states
  const [calendarMonth, setCalendarMonth] = useState(() => new Date())
  const [calendarSelectedDate, setCalendarSelectedDate] = useState(() => new Date())

  // Load site dropdown options once
  React.useEffect(() => {
    if (!user?.orgId) return
    getDoc(doc(db, 'organisations', user.orgId))
      .then((snap) => {
        if (!snap.exists()) return
        const data = snap.data()
        const reg = Array.isArray(data?.siteConfig?.regular) ? data.siteConfig.regular : []
        const rare = Array.isArray(data?.siteConfig?.rare) ? data.siteConfig.rare : []
        const rem = Array.isArray(data?.remarksOptions) ? data.remarksOptions : []
        setSiteOptions([...new Set([...reg, ...rare, ...rem].filter(Boolean))])
      })
      .catch(() => {})
  }, [user?.orgId])

  const handleMonthPick = (monthStr) => {
    setSelectedMonthPreset(monthStr)
    if (!monthStr) return
    const [y, m] = monthStr.split('-').map(Number)
    const lastDay = new Date(y, m, 0).getDate()
    setFromDate(`${monthStr}-01`)
    setToDate(`${monthStr}-${String(lastDay).padStart(2, '0')}`)
    setCalendarMonth(new Date(y, m - 1, 1))
    setCalendarSelectedDate(new Date(y, m - 1, 1))
  }

  // All contractors present in profiles or logs
  const contractorOptions = useMemo(() => {
    const names = new Set()
    subcontractors.forEach((s) => s.name?.trim() && names.add(s.name.trim()))
    subcontractorNames.forEach((n) => n && names.add(n))
    logs.forEach((l) => l.subcontractorName?.trim() && names.add(l.subcontractorName.trim()))
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [subcontractors, subcontractorNames, logs])

  // Common attribute filter (contractor, type, site/remarks)
  const matchesNonDateFilters = React.useCallback(
    (log) => {
      if (contractorFilter !== 'all') {
        if (String(log.subcontractorName || '').trim().toLowerCase() !== contractorFilter.toLowerCase()) {
          return false
        }
      }
      if (typeFilter !== 'all') {
        const logType = log.contractorType === 'company' ? 'company' : 'individual'
        if (logType !== typeFilter) return false
      }
      if (siteFilter.trim()) {
        const q = siteFilter.toLowerCase()
        const hay = [
          log.remarks,
          log.subcontractorName,
          ...(Array.isArray(log.selectedWorkers) ? log.selectedWorkers : [])
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    },
    [contractorFilter, typeFilter, siteFilter]
  )

  // Table filtered rows (by From -> To date range + attribute filters)
  const rangeFilteredLogs = useMemo(() => {
    return logs
      .filter((l) => {
        const d = String(l.date || '').slice(0, 10)
        if (!d) return false
        if (fromDate && d < fromDate) return false
        if (toDate && d > toDate) return false
        return matchesNonDateFilters(l)
      })
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  }, [logs, fromDate, toDate, matchesNonDateFilters])

  // Date-grouped rows for Table View
  const dateGroups = useMemo(() => {
    const groups = []
    const map = new Map()
    rangeFilteredLogs.forEach((l) => {
      const dateKey = String(l.date || '').slice(0, 10)
      if (!map.has(dateKey)) {
        const g = {
          dateKey,
          label: formatDateLabel(dateKey, 'EEE, dd MMM yyyy'),
          manpower: 0,
          absentCount: 0,
          foodTotal: 0,
          petrolTotal: 0,
          items: []
        }
        map.set(dateKey, g)
        groups.push(g)
      }
      const g = map.get(dateKey)
      const absent = isAbsentSubLog(l)
      const mp = absent ? 0 : (l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
      g.manpower += mp
      if (absent) g.absentCount += 1
      g.foodTotal += absent ? 0 : (l.foodAllowance ? Number(l.foodAllowanceAmount || 0) : 0)
      g.petrolTotal += absent ? 0 : (l.petrolAllowance ? Number(l.petrolAllowanceAmount || 0) : 0)
      g.items.push(l)
    })
    return groups
  }, [rangeFilteredLogs])

  // Contractor-wise summary for filtered range
  const contractorSummaryRows = useMemo(() => {
    const map = new Map()
    rangeFilteredLogs.forEach((l) => {
      const name = String(l.subcontractorName || 'Unspecified').trim()
      if (!map.has(name)) {
        map.set(name, {
          name,
          contractorType: l.contractorType === 'company' ? 'company' : 'individual',
          dates: new Set(),
          absentDates: new Set(),
          entries: 0,
          manpowerDays: 0,
          foodTotal: 0,
          petrolTotal: 0
        })
      }
      const rec = map.get(name)
      const absent = isAbsentSubLog(l)
      if (l.date) {
        if (absent) rec.absentDates.add(l.date)
        else rec.dates.add(l.date)
      }
      rec.entries += 1
      rec.manpowerDays += absent ? 0 : (l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
      rec.foodTotal += absent ? 0 : (l.foodAllowance ? Number(l.foodAllowanceAmount || 0) : 0)
      rec.petrolTotal += absent ? 0 : (l.petrolAllowance ? Number(l.petrolAllowanceAmount || 0) : 0)
    })
    return Array.from(map.values())
      .map((r) => ({ ...r, daysWorked: r.dates.size, absentDays: r.absentDates.size, totalAllowance: r.foodTotal + r.petrolTotal }))
      .sort((a, b) => b.manpowerDays - a.manpowerDays || a.name.localeCompare(b.name))
  }, [rangeFilteredLogs])

  // KPI metrics for Table View
  const rangeTotals = useMemo(() => {
    const uniqueDates = new Set()
    let totalManpower = 0
    let totalAbsent = 0
    let totalFood = 0
    let totalPetrol = 0
    rangeFilteredLogs.forEach((l) => {
      const absent = isAbsentSubLog(l)
      if (l.date && !absent) uniqueDates.add(l.date)
      if (absent) totalAbsent += 1
      totalManpower += absent ? 0 : (l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
      totalFood += absent ? 0 : (l.foodAllowance ? Number(l.foodAllowanceAmount || 0) : 0)
      totalPetrol += absent ? 0 : (l.petrolAllowance ? Number(l.petrolAllowanceAmount || 0) : 0)
    })
    return {
      daysLogged: uniqueDates.size,
      entries: rangeFilteredLogs.length,
      totalManpower,
      totalAbsent,
      totalFood,
      totalPetrol,
      totalAllowance: totalFood + totalPetrol
    }
  }, [rangeFilteredLogs])

  // Calendar monthly dataset (filtered by non-date filters)
  const calendarMonthPrefix = useMemo(() => {
    const d = calendarMonth instanceof Date && !isNaN(calendarMonth.getTime()) ? calendarMonth : new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  }, [calendarMonth])

  const calendarDailyStats = useMemo(() => {
    const map = new Map()
    logs
      .filter((l) => String(l.date || '').startsWith(calendarMonthPrefix) && matchesNonDateFilters(l))
      .forEach((l) => {
        const key = String(l.date).slice(0, 10)
        if (!map.has(key)) {
          map.set(key, { count: 0, manpower: 0, absentCount: 0, food: 0, petrol: 0, items: [] })
        }
        const bucket = map.get(key)
        const absent = isAbsentSubLog(l)
        bucket.count += 1
        if (absent) bucket.absentCount += 1
        bucket.manpower += absent ? 0 : (l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
        bucket.food += absent ? 0 : (l.foodAllowance ? Number(l.foodAllowanceAmount || 0) : 0)
        bucket.petrol += absent ? 0 : (l.petrolAllowance ? Number(l.petrolAllowanceAmount || 0) : 0)
        bucket.items.push(l)
      })
    return map
  }, [logs, calendarMonthPrefix, matchesNonDateFilters])

  const calendarMonthSummary = useMemo(() => {
    let days = 0
    let manpower = 0
    let allowance = 0
    calendarDailyStats.forEach((s) => {
      if (s.manpower > 0) days += 1
      manpower += s.manpower
      allowance += s.food + s.petrol
    })
    return { days, manpower, allowance }
  }, [calendarDailyStats])

  const selectedCalendarDateKey = useMemo(() => {
    const d = calendarSelectedDate instanceof Date && !isNaN(calendarSelectedDate.getTime())
      ? calendarSelectedDate
      : new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }, [calendarSelectedDate])

  const selectedDayLogs = useMemo(() => {
    return calendarDailyStats.get(selectedCalendarDateKey) || { count: 0, manpower: 0, absentCount: 0, food: 0, petrol: 0, items: [] }
  }, [calendarDailyStats, selectedCalendarDateKey])

  const handleExportCSV = () => {
    if (rangeFilteredLogs.length === 0) return
    const header = ['Date', 'Sub-Contractor', 'Type', 'Status', 'Manpower', 'Workers', 'In Time', 'Out Time', 'OT', 'Site / Remarks', 'Food Allowance', 'Petrol Allowance']
    const csvRows = [
      header.join(','),
      ...rangeFilteredLogs.map((l) => {
        const absent = isAbsentSubLog(l)
        const cells = [
          l.date || '',
          l.subcontractorName || '',
          l.contractorType === 'company' ? 'Company' : 'Individual',
          absent ? 'Absent' : (l.status || 'Present'),
          absent ? 0 : (l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1),
          absent ? '' : (Array.isArray(l.selectedWorkers) ? l.selectedWorkers.join('; ') : ''),
          absent ? '' : (formatTimeDisplay(l.inTime) || ''),
          absent ? '' : (formatTimeDisplay(l.outTime) || ''),
          absent ? '' : formatOtLabel(l.otHours),
          l.remarks || '',
          absent ? 0 : (l.foodAllowance ? Number(l.foodAllowanceAmount || 0) : 0),
          absent ? 0 : (l.petrolAllowance ? Number(l.petrolAllowanceAmount || 0) : 0)
        ]
        return cells.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')
      })
    ]
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `subcontractor-attendance-${fromDate}-to-${toDate}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const clearFilters = () => {
    setSelectedMonthPreset(new Date().toISOString().slice(0, 7))
    setFromDate(getFirstDayOfCurrentMonthIso())
    setToDate(getTodayIso())
    setContractorFilter('all')
    setTypeFilter('all')
    setSiteFilter('')
  }

  return (
    <div className="flex flex-col h-full bg-white font-body p-4 sm:p-6 space-y-5 overflow-auto">
      {/* Header + View Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 bg-white">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading tracking-tight">
              Sub-Contractor Attendance Report
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 font-mono">
              {viewMode === 'table' ? `${rangeFilteredLogs.length} logs` : `${calendarMonthSummary.manpower} MP`}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Review monthly and date-range sub-contractor attendance, manpower counts, In/Out/OT, sites, and allowances
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {viewMode === 'table' && (
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={rangeFilteredLogs.length === 0}
              className="h-9 px-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold font-heading flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <FileDown size={14} className="text-emerald-600" />
              <span>Export CSV</span>
            </button>
          )}

          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-all font-heading cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <LayoutList size={13} />
              Table View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-all font-heading cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <CalendarDays size={13} />
              Calendar View
            </button>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          {viewMode === 'table' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Month Preset</label>
                <input
                  type="month"
                  value={selectedMonthPreset}
                  onChange={(e) => handleMonthPick(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">From Date</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setSelectedMonthPreset('')
                    setFromDate(e.target.value)
                  }}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-mono text-slate-800 outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">To Date</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setSelectedMonthPreset('')
                    setToDate(e.target.value)
                  }}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-mono text-slate-800 outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>
            </>
          )}

          <div className={viewMode === 'calendar' ? 'lg:col-span-2' : ''}>
            <label className="block text-xs font-medium text-slate-700 mb-1">Sub-Contractor</label>
            <select
              value={contractorFilter}
              onChange={(e) => setContractorFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Sub-Contractors ({contractorOptions.length})</option>
              {contractorOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Types</option>
              <option value="company">Company / Firm</option>
              <option value="individual">Individual</option>
            </select>
          </div>

          <div className={`flex items-end gap-2 ${viewMode === 'calendar' ? 'lg:col-span-3' : ''}`}>
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-medium text-slate-700 mb-1">Site / Remarks / Worker</label>
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  list="subcontractor-report-sites"
                  value={siteFilter}
                  onChange={(e) => setSiteFilter(e.target.value)}
                  placeholder="Filter by site or worker..."
                  className="h-9 w-full rounded-md border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:ring-1 focus:ring-blue-600"
                />
                <datalist id="subcontractor-report-sites">
                  {siteOptions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
            </div>

            {(contractorFilter !== 'all' || typeFilter !== 'all' || siteFilter) && (
              <button
                type="button"
                onClick={clearFilters}
                className="h-9 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-red-600 flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <X size={13} />
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {logsLoading ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-12">
          <Spinner size="lg" />
          <span className="text-xs text-slate-500 mt-2">Loading sub-contractor attendance logs...</span>
        </div>
      ) : viewMode === 'table' ? (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Days Logged</div>
              <div className="text-xl font-bold text-slate-900 font-mono mt-1">{rangeTotals.daysLogged}</div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-[11px] font-semibold text-blue-600 uppercase tracking-wider">Total Manpower-Days</div>
              <div className="text-xl font-bold text-blue-700 font-mono mt-1">{rangeTotals.totalManpower}</div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-[11px] font-semibold text-amber-600 uppercase tracking-wider">Food Allowance</div>
              <div className="text-xl font-bold text-amber-700 font-mono mt-1">{formatINR(rangeTotals.totalFood)}</div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-[11px] font-semibold text-emerald-600 uppercase tracking-wider">Petrol Allowance</div>
              <div className="text-xl font-bold text-emerald-700 font-mono mt-1">{formatINR(rangeTotals.totalPetrol)}</div>
            </div>
          </div>

          {/* Sub-Contractor Summary Table (when multiple logs exist) */}
          {contractorSummaryRows.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              <div className="px-3.5 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 font-heading">
                  Contractor-Wise Attendance Summary ({formatDateLabel(fromDate, 'dd MMM')} – {formatDateLabel(toDate, 'dd MMM yyyy')})
                </span>
                <span className="text-xs font-semibold text-slate-600 font-mono">
                  {contractorSummaryRows.length} {contractorSummaryRows.length === 1 ? 'Contractor' : 'Contractors'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="px-3 py-2">Sub-Contractor</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2 text-right">Days Present</th>
                      <th className="px-3 py-2 text-right">Absent</th>
                      <th className="px-3 py-2 text-right">Manpower-Days</th>
                      <th className="px-3 py-2 text-right">Food</th>
                      <th className="px-3 py-2 text-right">Petrol</th>
                      <th className="px-3 py-2 text-right">Total Allowances</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {contractorSummaryRows.map((c) => (
                      <tr key={c.name} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-semibold text-slate-900">{c.name}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                            c.contractorType === 'company'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : 'bg-purple-50 text-purple-700 border-purple-200'
                          }`}>
                            {c.contractorType === 'company' ? 'Company' : 'Individual'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{c.daysWorked}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-rose-700">{c.absentDays || 0}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-blue-700">{c.manpowerDays}</td>
                        <td className="px-3 py-2 text-right font-mono text-amber-700">{formatINR(c.foodTotal)}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700">{formatINR(c.petrolTotal)}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{formatINR(c.totalAllowance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Detailed Date-Grouped Attendance Log Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
            <div className="overflow-auto max-h-[60vh]">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200">
                  <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="px-3 py-2.5">Sub-Contractor</th>
                    <th className="px-2.5 py-2.5 text-center">Manpower</th>
                    <th className="px-2.5 py-2.5 text-center">In Time</th>
                    <th className="px-2.5 py-2.5 text-center">Out Time</th>
                    <th className="px-2.5 py-2.5 text-center">OT</th>
                    <th className="px-3 py-2.5 min-w-[200px]">Site / Remarks</th>
                    <th className="px-2.5 py-2.5 text-right">Food</th>
                    <th className="px-2.5 py-2.5 text-right">Petrol</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {dateGroups.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-500">
                        <HardHat size={24} className="mx-auto text-slate-300 mb-2" />
                        No sub-contractor attendance logs match the selected dates and filters.
                      </td>
                    </tr>
                  ) : (
                    dateGroups.map((group) => (
                      <React.Fragment key={group.dateKey}>
                        {/* Quiet Date-Group Divider */}
                        <tr className="bg-slate-50 border-y border-slate-200/80 text-[11px] text-slate-600">
                          <td className="px-3 py-1.5 font-bold text-red-600 font-heading">
                            {group.label}
                            <span className="ml-2 font-normal text-slate-500 font-body">
                              · {group.items.length} {group.items.length === 1 ? 'entry' : 'entries'}
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5 text-center font-mono font-semibold text-slate-700">
                            {group.manpower} MP
                          </td>
                          <td colSpan={4} />
                          <td className="px-2.5 py-1.5 text-right font-mono text-slate-600">
                            {group.foodTotal > 0 ? formatINR(group.foodTotal) : '—'}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-slate-600">
                            {group.petrolTotal > 0 ? formatINR(group.petrolTotal) : '—'}
                          </td>
                        </tr>

                        {group.items.map((l) => {
                          const isCompany = l.contractorType === 'company'
                          const absent = isAbsentSubLog(l)
                          const halfDay = l.status === 'Half-Day'
                          const mp = absent ? 0 : (isCompany ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
                          const workers = Array.isArray(l.selectedWorkers) ? l.selectedWorkers : []
                          return (
                            <tr key={l.id} className={`border-b border-slate-100 hover:bg-slate-50/70 ${absent ? 'bg-rose-50/35' : 'bg-white'}`}>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-slate-900">{l.subcontractorName || '—'}</span>
                                  <span className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.2 text-[10px] font-bold border ${
                                    isCompany
                                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                                      : 'bg-purple-50 text-purple-700 border-purple-200'
                                  }`}>
                                    {isCompany ? <Building2 size={9} /> : <User size={9} />}
                                    {isCompany ? 'Firm' : 'Indiv.'}
                                  </span>
                                  {absent && (
                                    <span className="inline-flex items-center rounded px-1.5 py-0.2 text-[10px] font-bold border bg-rose-50 text-rose-700 border-rose-200">
                                      Absent
                                    </span>
                                  )}
                                  {!absent && halfDay && (
                                    <span className="inline-flex items-center rounded px-1.5 py-0.2 text-[10px] font-bold border bg-amber-50 text-amber-700 border-amber-200">
                                      Half-Day
                                    </span>
                                  )}
                                </div>
                                {!absent && workers.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {workers.map((w) => (
                                      <span key={w} className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.2 text-[10px] text-slate-700">
                                        {w}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className={`px-2.5 py-2 text-center font-mono font-bold ${absent ? 'text-rose-600' : 'text-blue-700'}`}>
                                {mp}
                              </td>
                              <td className="px-2.5 py-2 text-center font-mono text-slate-700 whitespace-nowrap">
                                {!absent && l.inTime ? formatTimeDisplay(l.inTime) : '—'}
                              </td>
                              <td className="px-2.5 py-2 text-center font-mono text-slate-700 whitespace-nowrap">
                                {!absent && l.outTime ? formatTimeDisplay(l.outTime) : '—'}
                              </td>
                              <td className="px-2.5 py-2 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                                {absent ? '—' : formatOtLabel(l.otHours)}
                              </td>
                              <td className="px-3 py-2 text-slate-700 break-words">
                                {l.remarks || '—'}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono text-amber-700 whitespace-nowrap">
                                {!absent && l.foodAllowance ? formatINR(l.foodAllowanceAmount || 0) : '—'}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono text-emerald-700 whitespace-nowrap">
                                {!absent && l.petrolAllowance ? formatINR(l.petrolAllowanceAmount || 0) : '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
                {rangeFilteredLogs.length > 0 && (
                  <tfoot className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100 text-xs font-bold">
                    <tr>
                      <td className="px-3 py-2 text-slate-800">
                        Total ({rangeFilteredLogs.length} {rangeFilteredLogs.length === 1 ? 'log' : 'logs'})
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono text-blue-700">{rangeTotals.totalManpower} MP</td>
                      <td colSpan={4} />
                      <td className="px-2.5 py-2 text-right font-mono text-amber-700">{formatINR(rangeTotals.totalFood)}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-emerald-700">{formatINR(rangeTotals.totalPetrol)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </>
      ) : (
        /* CALENDAR VIEW */
        <div className="flex flex-col lg:flex-row gap-4 items-start w-full">
          {/* Left Column: Compact Shadcn Monthly Calendar */}
          <div className="w-full lg:w-[368px] shrink-0 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 font-heading">
                  {format(calendarMonth, 'MMMM yyyy')}
                </h3>
                <p className="text-xs text-slate-600 font-body">
                  {calendarMonthSummary.days} logged {calendarMonthSummary.days === 1 ? 'day' : 'days'}
                </p>
              </div>
              <div className="text-right">
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600">Manpower-Days</span>
                <span className="text-sm font-bold font-mono text-blue-700">
                  {calendarMonthSummary.manpower} MP
                </span>
              </div>
            </div>

            <SubCalStatsContext.Provider value={calendarDailyStats}>
              <div className="flex justify-center">
                <ShadcnCalendar
                  mode="single"
                  selected={calendarSelectedDate}
                  onSelect={(date) => {
                    if (date) {
                      setCalendarSelectedDate(date)
                      if (
                        date.getMonth() !== calendarMonth.getMonth() ||
                        date.getFullYear() !== calendarMonth.getFullYear()
                      ) {
                        setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1))
                      }
                    }
                  }}
                  month={calendarMonth}
                  onMonthChange={(m) => {
                    if (m) setCalendarMonth(m)
                  }}
                  captionLayout="dropdown"
                  startMonth={new Date(2022, 0)}
                  endMonth={new Date(2032, 11)}
                  components={{ DayButton: SubcontractorCalendarDayButton }}
                  className="p-0 w-full [--cell-size:2.65rem]"
                />
              </div>
            </SubCalStatsContext.Provider>

            <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between text-xs font-medium text-slate-700">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                  <span>Logged Day</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full ring-2 ring-blue-600 bg-white" />
                  <span>Today</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const now = new Date()
                  setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1))
                  setCalendarSelectedDate(now)
                }}
                className="font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                Today
              </button>
            </div>
          </div>

          {/* Right Column: Selected Day Sub-Contractor Attendance Panel */}
          <div className="flex-1 min-w-0 w-full rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 font-heading">
                  {format(calendarSelectedDate, 'EEE, dd MMM yyyy')}
                </h3>
                <p className="text-xs text-slate-600">
                  {selectedDayLogs.count} {selectedDayLogs.count === 1 ? 'entry' : 'entries'} · {selectedDayLogs.manpower} total manpower
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1 text-xs font-mono font-semibold text-amber-800 inline-flex items-center gap-1">
                  <Utensils size={12} /> {formatINR(selectedDayLogs.food)}
                </span>
                <span className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs font-mono font-semibold text-emerald-800 inline-flex items-center gap-1">
                  <Fuel size={12} /> {formatINR(selectedDayLogs.petrol)}
                </span>
              </div>
            </div>

            <div className="p-4">
              {selectedDayLogs.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-white py-12 text-center">
                  <Users size={26} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-xs font-semibold text-slate-700">
                    No sub-contractor attendance logs on {format(calendarSelectedDate, 'EEE, dd MMM yyyy')}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Select a highlighted date on the calendar or adjust filters above.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700 divide-x divide-slate-200/50">
                        <th className="px-3 py-2">Sub-Contractor</th>
                        <th className="px-2.5 py-2 text-center">Manpower</th>
                        <th className="px-2.5 py-2 text-center">In / Out</th>
                        <th className="px-2.5 py-2 text-center">OT</th>
                        <th className="px-3 py-2 min-w-[190px]">Site / Remarks</th>
                        <th className="px-2.5 py-2 text-right">Allowances</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedDayLogs.items.map((l) => {
                        const isCompany = l.contractorType === 'company'
                        const absent = isAbsentSubLog(l)
                        const halfDay = l.status === 'Half-Day'
                        const mp = absent ? 0 : (isCompany ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
                        const workers = Array.isArray(l.selectedWorkers) ? l.selectedWorkers : []
                        const dayAllow = absent ? 0 : ((l.foodAllowance ? Number(l.foodAllowanceAmount || 0) : 0) +
                          (l.petrolAllowance ? Number(l.petrolAllowanceAmount || 0) : 0))
                        return (
                          <tr key={l.id} className={`hover:bg-slate-50/70 divide-x divide-slate-200/50 align-top ${absent ? 'bg-rose-50/35' : ''}`}>
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-900">{l.subcontractorName}</span>
                                {absent && (
                                  <span className="inline-flex items-center rounded px-1.5 py-0.2 text-[10px] font-bold border bg-rose-50 text-rose-700 border-rose-200">
                                    Absent
                                  </span>
                                )}
                                {!absent && halfDay && (
                                  <span className="inline-flex items-center rounded px-1.5 py-0.2 text-[10px] font-bold border bg-amber-50 text-amber-700 border-amber-200">
                                    Half-Day
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-500">
                                {isCompany ? 'Company / Firm' : 'Individual'}
                              </span>
                              {!absent && workers.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {workers.map((w) => (
                                    <span key={w} className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.2 text-[10px] text-slate-700">
                                      {w}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className={`px-2.5 py-2 text-center font-mono font-bold ${absent ? 'text-rose-600' : 'text-blue-700'}`}>
                              {mp}
                            </td>
                            <td className="px-2.5 py-2 text-center font-mono text-slate-700 whitespace-nowrap">
                              <div>{!absent && l.inTime ? formatTimeDisplay(l.inTime) : '—'}</div>
                              <div className="text-slate-500">{!absent && l.outTime ? formatTimeDisplay(l.outTime) : '—'}</div>
                            </td>
                            <td className="px-2.5 py-2 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {absent ? '—' : formatOtLabel(l.otHours)}
                            </td>
                            <td className="px-3 py-2 text-slate-700 break-words">
                              {l.remarks || '—'}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono whitespace-nowrap">
                              {dayAllow > 0 ? (
                                <span className="font-bold text-slate-900">{formatINR(dayAllow)}</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
