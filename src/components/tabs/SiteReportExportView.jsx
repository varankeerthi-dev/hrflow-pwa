import React, { useState, useEffect, useMemo, useRef } from 'react'
import { format, parseISO } from 'date-fns'
import { jsPDF } from 'jspdf'
import { useAttendance } from '../../hooks/useAttendance'
import { formatTimeDisplay } from '../../lib/timeUtils'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  Filter,
  Loader2,
  Search
} from 'lucide-react'

function parseLocalIsoDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null
  const parts = dateStr.slice(0, 10).split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null
  const [y, m, d] = parts
  return new Date(y, m - 1, d)
}

function normalizeRecordIsoDate(raw) {
  if (!raw) return ''
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10)
    const parts = trimmed.split(/[-/]/)
    if (parts.length === 3) {
      if (parts[0].length === 4) {
        return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`
      }
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
    }
  }
  if (raw?.seconds) {
    const d = new Date(raw.seconds * 1000)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  return ''
}

function formatDateText(dateStr) {
  if (!dateStr) return '—'
  try {
    const parsed = parseISO(String(dateStr).slice(0, 10))
    if (!isNaN(parsed.getTime())) return format(parsed, 'dd MMM yyyy')
  } catch {
    // fallback
  }
  return String(dateStr)
}

function formatShortDate(dateStr) {
  if (!dateStr) return '—'
  try {
    const parsed = parseISO(String(dateStr).slice(0, 10))
    if (!isNaN(parsed.getTime())) return format(parsed, 'dd MMM yy')
  } catch {
    // fallback
  }
  return String(dateStr)
}

function formatMonthLabel(monthStr) {
  if (!monthStr) return ''
  try {
    const [y, m] = monthStr.split('-').map(Number)
    return format(new Date(y, m - 1, 1), 'MMMM yyyy')
  } catch {
    return monthStr
  }
}

function isFullMonthSpan(start, end) {
  if (!start || !end || start.slice(8, 10) !== '01') return false
  const d = parseLocalIsoDate(start)
  if (!d) return false
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const lastDay = String(new Date(y, d.getMonth() + 1, 0).getDate()).padStart(2, '0')
  return end === `${y}-${m}-${lastDay}`
}

function buildPdfFromCanvas(canvas, quality) {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  })

  const pageWidth = 210
  const pageHeight = 297
  const imgWidth = pageWidth
  const imgHeight = (canvas.height * imgWidth) / canvas.width
  const imgData = canvas.toDataURL('image/jpeg', quality)

  let heightLeft = imgHeight
  let position = 0

  pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight, undefined, 'FAST')
  heightLeft -= pageHeight

  while (heightLeft > 1) {
    position = heightLeft - imgHeight
    pdf.addPage()
    pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight, undefined, 'FAST')
    heightLeft -= pageHeight
  }

  return pdf
}

const SHEET_STYLE = {
  width: '210mm',
  minHeight: '297mm',
  padding: '9mm 10mm',
  backgroundColor: '#ffffff',
  color: 'rgba(0, 0, 0, 0.92)',
  fontFamily: "'Roboto', sans-serif"
}

const EXCEL_CELL_BORDER = '1px solid rgba(0, 0, 0, 0.22)'
const EXCEL_HEAD_BORDER = '1px solid rgba(37, 99, 235, 0.45)'
const MAX_PDF_BYTES = 1950 * 1024 // Guarantee strictly under 2 MB

export default function SiteReportExportView({
  onBack,
  orgName = 'Organisation',
  orgId,
  employees = [],
  subcontractorLogs = [],
  enableSubcontractor = true,
  orgSiteOptions = [],
  initialRange,
  initialSiteFilter = '',
  initialNameFilter = '',
  initialRecords = []
}) {
  const sheetRef = useRef(null)
  const { fetchRange } = useAttendance(orgId)

  const defaultMonth = (initialRange?.start || new Date().toISOString().slice(0, 10)).slice(0, 7)
  const initialIsMonth = isFullMonthSpan(initialRange?.start, initialRange?.end)
  const initialIsSingle = Boolean(initialRange?.start && initialRange?.end && initialRange.start === initialRange.end)

  const [dateMode, setDateMode] = useState(
    initialIsMonth ? 'monthly' : initialIsSingle ? 'single' : 'custom'
  )
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth)
  const [fromDate, setFromDate] = useState(initialRange?.start || `${defaultMonth}-01`)
  const [toDate, setToDate] = useState(initialRange?.end || new Date().toISOString().slice(0, 10))
  const [singleDate, setSingleDate] = useState(initialRange?.start || new Date().toISOString().slice(0, 10))

  // Site Scope: 'all' | 'custom'
  const [siteMode, setSiteMode] = useState(initialSiteFilter ? 'custom' : 'all')
  const [selectedSites, setSelectedSites] = useState(() => (initialSiteFilter ? [initialSiteFilter] : []))
  const [siteSearch, setSiteSearch] = useState('')

  // Staff Scope: 'all' | 'employee' | 'subcontractor'
  const initialPersonMode = (() => {
    if (!initialNameFilter) return 'all'
    const lower = initialNameFilter.toLowerCase()
    const isEmp = (employees || []).some((e) => String(e.name || '').toLowerCase() === lower)
    if (isEmp) return 'employee'
    const isSub = (subcontractorLogs || []).some((l) => String(l.subcontractorName || '').toLowerCase() === lower)
    return isSub ? 'subcontractor' : 'employee'
  })()

  const [personMode, setPersonMode] = useState(initialPersonMode)
  const [selectedEmployeeName, setSelectedEmployeeName] = useState(
    initialPersonMode === 'employee' ? initialNameFilter : ''
  )
  const [selectedSubcontractorName, setSelectedSubcontractorName] = useState(
    initialPersonMode === 'subcontractor' ? initialNameFilter : ''
  )

  const [includeNonWorking, setIncludeNonWorking] = useState(false)
  const [sections, setSections] = useState({
    metrics: true,
    siteSummary: true,
    dailyBreakdown: true,
    detailedRegister: initialPersonMode === 'employee',
    subcontractors: Boolean(enableSubcontractor)
  })

  const [records, setRecords] = useState(initialRecords || [])
  const [loadingRecords, setLoadingRecords] = useState(false)
  const [printingState, setPrintingState] = useState(null) // null | 'pdf' | 'print'
  const [lastPdfSizeKb, setLastPdfSizeKb] = useState(null)

  const activeRange = useMemo(() => {
    if (dateMode === 'monthly') {
      const [y, m] = (selectedMonth || new Date().toISOString().slice(0, 7)).split('-').map(Number)
      const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0')
      const mStr = String(m).padStart(2, '0')
      return { start: `${y}-${mStr}-01`, end: `${y}-${mStr}-${lastDay}` }
    }
    if (dateMode === 'single') {
      const d = singleDate || new Date().toISOString().slice(0, 10)
      return { start: d, end: d }
    }
    const s = fromDate || ''
    const e = toDate || ''
    if (s && e && s > e) return { start: e, end: s }
    return { start: s, end: e }
  }, [dateMode, selectedMonth, singleDate, fromDate, toDate])

  useEffect(() => {
    if (!orgId || !activeRange.start || !activeRange.end) return
    let cancelled = false
    setLoadingRecords(true)
    fetchRange(activeRange.start, activeRange.end)
      .then((data) => {
        if (!cancelled) setRecords(data || [])
      })
      .catch((err) => console.error('SiteReportExportView fetchRange error:', err))
      .finally(() => {
        if (!cancelled) setLoadingRecords(false)
      })
    return () => { cancelled = true }
  }, [orgId, activeRange.start, activeRange.end, fetchRange])

  const empMap = useMemo(() => {
    const map = {}
    ;(employees || []).forEach((e) => { map[e.id] = e })
    return map
  }, [employees])

  const allAvailableSites = useMemo(() => {
    const set = new Set(orgSiteOptions || [])
    records.forEach((r) => {
      if (r.isAbsent) {
        if (includeNonWorking) set.add('Leave / Absent')
        return
      }
      if (r.sundayHoliday && !r.sundayWorked) {
        if (includeNonWorking) set.add('Sunday / Holiday')
        return
      }
      const raw = r.remarks?.trim() ? r.remarks : 'Unassigned'
      if (raw === 'Unassigned') set.add('Unassigned')
      else raw.split(/[,/&+]|\s+and\s+/i).map((t) => t.trim()).filter(Boolean).forEach((t) => set.add(t))
    })
    if (enableSubcontractor) {
      ;(subcontractorLogs || []).forEach((l) => {
        const d = String(l.date || '').slice(0, 10)
        if (activeRange.start && d < activeRange.start) return
        if (activeRange.end && d > activeRange.end) return
        const raw = l.remarks?.trim()
        if (raw) raw.split(/[,/&+]|\s+and\s+/i).map((t) => t.trim()).filter(Boolean).forEach((t) => set.add(t))
      })
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [orgSiteOptions, records, includeNonWorking, enableSubcontractor, subcontractorLogs, activeRange.start, activeRange.end])

  const filteredSiteChecklist = useMemo(() => {
    const q = siteSearch.trim().toLowerCase()
    if (!q) return allAvailableSites
    return allAvailableSites.filter((s) => s.toLowerCase().includes(q))
  }, [allAvailableSites, siteSearch])

  const employeeNameOptions = useMemo(() => {
    const set = new Set()
    records.forEach((r) => {
      const n = empMap[r.employeeId]?.name
      if (n) set.add(n)
    })
    ;(employees || []).forEach((e) => {
      if (e.name && String(e.status || 'Active').toLowerCase() !== 'inactive') set.add(e.name)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [records, employees, empMap])

  const subcontractorNameOptions = useMemo(() => {
    const set = new Set()
    ;(subcontractorLogs || []).forEach((l) => {
      if (l.subcontractorName) set.add(l.subcontractorName)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [subcontractorLogs])

  const selectedSiteSet = useMemo(() => {
    if (siteMode !== 'custom') return null
    return new Set(selectedSites.map((s) => s.toLowerCase()))
  }, [siteMode, selectedSites])

  const { siteSummaryRows, detailedEmployeeRows, totalEmployeeMp } = useMemo(() => {
    const sitesMap = {}
    const logRows = []
    let mpTotal = 0

    const targetEmpLower = personMode === 'employee' && selectedEmployeeName
      ? selectedEmployeeName.toLowerCase()
      : ''

    records.forEach((r) => {
      const recDate = normalizeRecordIsoDate(r.date || r.inDate)
      if (!recDate) return
      if (activeRange.start && recDate < activeRange.start) return
      if (activeRange.end && recDate > activeRange.end) return
      if (personMode === 'subcontractor') return

      const emp = empMap[r.employeeId]
      const empName = emp?.name || 'Unknown'
      if (targetEmpLower && empName.toLowerCase() !== targetEmpLower) return

      const isNonWorking = Boolean(r.isAbsent || (r.sundayHoliday && !r.sundayWorked))
      if (isNonWorking && !includeNonWorking) return

      let tokens = []
      if (r.isAbsent) {
        tokens = ['Leave / Absent']
      } else if (r.sundayHoliday && !r.sundayWorked) {
        tokens = ['Sunday / Holiday']
      } else {
        const raw = r.remarks?.trim() ? r.remarks : 'Unassigned'
        tokens = raw === 'Unassigned'
          ? ['Unassigned']
          : raw.split(/[,/&+]|\s+and\s+/i).map((t) => t.trim()).filter(Boolean)
        if (tokens.length === 0) tokens = ['Unassigned']
      }

      if (selectedSiteSet) {
        tokens = tokens.filter((t) => selectedSiteSet.has(t.toLowerCase()))
        if (tokens.length === 0) return
      }

      logRows.push({
        id: r.id || `${recDate}-${r.employeeId}`,
        date: recDate,
        employeeName: empName,
        sitesLabel: tokens.join(', '),
        inTime: r.inTime || '',
        outTime: r.outTime || '',
        otHours: r.otHours || '',
        status: r.isAbsent ? 'Absent' : (r.status || (r.sundayWorked ? 'Sun Worked' : 'Present'))
      })

      tokens.forEach((site) => {
        if (!sitesMap[site]) {
          sitesMap[site] = {
            siteName: site,
            uniqueDates: new Set(),
            uniqueEmployees: new Set(),
            totalManpower: 0,
            daily: {},
            employeeDates: {}
          }
        }
        sitesMap[site].uniqueDates.add(recDate)
        if (site !== 'Leave / Absent' && site !== 'Sunday / Holiday') {
          sitesMap[site].totalManpower += 1
          sitesMap[site].uniqueEmployees.add(empName)
          mpTotal += 1
        }
        if (!sitesMap[site].daily[recDate]) {
          sitesMap[site].daily[recDate] = []
        }
        sitesMap[site].daily[recDate].push(empName)
        if (!sitesMap[site].employeeDates[empName]) {
          sitesMap[site].employeeDates[empName] = new Set()
        }
        sitesMap[site].employeeDates[empName].add(recDate)
      })
    })

    const summaryList = Object.values(sitesMap)
      .map((s) => ({
        siteName: s.siteName,
        totalDays: s.uniqueDates.size,
        uniqueEmployeesCount: s.uniqueEmployees.size,
        totalManpower: s.totalManpower,
        employeeDayCounts: Object.entries(s.employeeDates)
          .map(([name, dates]) => ({ name, days: dates.size }))
          .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name)),
        details: Object.keys(s.daily)
          .sort()
          .map((date) => ({
            date,
            employees: s.daily[date],
            manpower: s.daily[date].length
          }))
      }))
      .sort((a, b) => {
        if (a.siteName === 'Leave / Absent') return 1
        if (b.siteName === 'Leave / Absent') return -1
        if (a.siteName === 'Sunday / Holiday') return 1
        if (b.siteName === 'Sunday / Holiday') return -1
        if (a.siteName === 'Unassigned') return 1
        if (b.siteName === 'Unassigned') return -1
        return a.siteName.localeCompare(b.siteName)
      })

    logRows.sort((a, b) => a.date.localeCompare(b.date) || a.employeeName.localeCompare(b.employeeName))

    return {
      siteSummaryRows: summaryList,
      detailedEmployeeRows: logRows,
      totalEmployeeMp: mpTotal
    }
  }, [records, activeRange.start, activeRange.end, personMode, selectedEmployeeName, empMap, includeNonWorking, selectedSiteSet])

  const filteredSubLogs = useMemo(() => {
    if (!enableSubcontractor || personMode === 'employee') return []
    const targetSubLower = personMode === 'subcontractor' && selectedSubcontractorName
      ? selectedSubcontractorName.toLowerCase()
      : ''

    return (subcontractorLogs || [])
      .filter((l) => {
        const d = String(l.date || '').slice(0, 10)
        if (!d) return false
        if (activeRange.start && d < activeRange.start) return false
        if (activeRange.end && d > activeRange.end) return false
        if (targetSubLower && String(l.subcontractorName || '').toLowerCase() !== targetSubLower) return false

        const isAbsent = l.status === 'Absent' || Boolean(l.isAbsent)
        if (isAbsent && !includeNonWorking) return false

        if (selectedSiteSet) {
          const tokens = String(l.remarks || 'Unassigned')
            .split(/[,/&+]|\s+and\s+/i)
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
          const matchesSite = tokens.some((t) => selectedSiteSet.has(t)) ||
            selectedSiteSet.has(String(l.remarks || 'Unassigned').trim().toLowerCase())
          if (!matchesSite) return false
        }
        return true
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.subcontractorName || '').localeCompare(String(b.subcontractorName || '')))
  }, [enableSubcontractor, personMode, selectedSubcontractorName, subcontractorLogs, activeRange.start, activeRange.end, includeNonWorking, selectedSiteSet])

  const totalSubMp = useMemo(() => {
    return filteredSubLogs.reduce((sum, l) => {
      if (l.status === 'Absent' || l.isAbsent) return sum
      return sum + (l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
    }, 0)
  }, [filteredSubLogs])

  const periodTitle = useMemo(() => {
    if (dateMode === 'monthly') return `Month: ${formatMonthLabel(selectedMonth)}`
    if (dateMode === 'single') return `Date: ${formatDateText(singleDate)}`
    return `${formatDateText(activeRange.start)} to ${formatDateText(activeRange.end)}`
  }, [dateMode, selectedMonth, singleDate, activeRange.start, activeRange.end])

  const siteScopeTitle = useMemo(() => {
    if (siteMode === 'all') return `All Sites (${siteSummaryRows.length})`
    if (selectedSites.length === 0) return 'No Sites Selected'
    if (selectedSites.length <= 2) return selectedSites.join(', ')
    return `${selectedSites.slice(0, 2).join(', ')} +${selectedSites.length - 2} more`
  }, [siteMode, siteSummaryRows.length, selectedSites])

  const staffScopeTitle = useMemo(() => {
    if (personMode === 'employee') return selectedEmployeeName ? `Employee: ${selectedEmployeeName}` : 'All Employees'
    if (personMode === 'subcontractor') return selectedSubcontractorName ? `Sub-Contractor: ${selectedSubcontractorName}` : 'All Sub-Contractors'
    return enableSubcontractor && sections.subcontractors ? 'All Staff & Sub-Contractors' : 'All Employees'
  }, [personMode, selectedEmployeeName, selectedSubcontractorName, enableSubcontractor, sections.subcontractors])

  const stepMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number)
    const d = new Date(y, m - 1 + delta, 1)
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  const toggleSiteSelection = (siteName) => {
    setSelectedSites((prev) =>
      prev.includes(siteName) ? prev.filter((s) => s !== siteName) : [...prev, siteName]
    )
  }

  const toggleSection = (key) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleDownloadPdf = async () => {
    if (!sheetRef.current) return
    setPrintingState('pdf')
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready
      }
      const { default: html2canvas } = await import('html2canvas-pro')

      const renderAtScale = async (scale) => {
        return html2canvas(sheetRef.current, {
          backgroundColor: '#ffffff',
          scale,
          useCORS: true,
          allowTaint: true,
          logging: false
        })
      }

      let canvas = await renderAtScale(1.8)
      const qualities = [0.88, 0.74, 0.6, 0.48]
      let finalPdf = null
      let finalSize = Infinity

      for (const q of qualities) {
        const candidate = buildPdfFromCanvas(canvas, q)
        const byteLen = candidate.output('arraybuffer').byteLength
        finalPdf = candidate
        finalSize = byteLen
        if (byteLen <= MAX_PDF_BYTES) break
      }

      if (finalSize > MAX_PDF_BYTES) {
        canvas = await renderAtScale(1.25)
        for (const q of [0.7, 0.55, 0.42]) {
          const candidate = buildPdfFromCanvas(canvas, q)
          const byteLen = candidate.output('arraybuffer').byteLength
          finalPdf = candidate
          finalSize = byteLen
          if (byteLen <= MAX_PDF_BYTES) break
        }
      }

      setLastPdfSizeKb(Math.max(1, Math.round(finalSize / 1024)))

      const safeSite = (siteMode === 'all' ? 'All_Sites' : selectedSites.join('_') || 'Filtered_Sites')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 40)
      const safeStaff = (personMode === 'employee' && selectedEmployeeName
        ? `_${selectedEmployeeName}`
        : personMode === 'subcontractor' && selectedSubcontractorName
          ? `_${selectedSubcontractorName}`
          : '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
      const safePeriod = dateMode === 'monthly'
        ? selectedMonth
        : dateMode === 'single'
          ? singleDate
          : `${activeRange.start}_to_${activeRange.end}`

      finalPdf.save(`Site_Report_${safeSite}${safeStaff}_${safePeriod}.pdf`)
    } catch (err) {
      console.error('Failed to generate Site Report A4 PDF:', err)
      alert(err.message || 'Failed to generate A4 PDF')
    } finally {
      setPrintingState(null)
    }
  }

  const handlePrintWindow = async () => {
    setPrintingState('print')
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
      window.print()
    } finally {
      setPrintingState(null)
    }
  }

  const totalUniqueDays = useMemo(() => {
    const s = new Set()
    detailedEmployeeRows.forEach((r) => s.add(r.date))
    if (sections.subcontractors) {
      filteredSubLogs.forEach((l) => l.date && s.add(String(l.date).slice(0, 10)))
    }
    return s.size
  }, [detailedEmployeeRows, filteredSubLogs, sections.subcontractors])

  return (
    <div className="flex flex-col lg:flex-row h-full bg-white overflow-y-auto lg:overflow-hidden">
      <style>{`@media print { @page { size: A4 portrait; margin: 7mm; } }`}</style>

      {/* LEFT SIDEBAR: Flexible Report Controls */}
      <aside className="no-print w-full lg:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white p-3.5 sm:p-4 space-y-3.5 lg:overflow-y-auto font-body">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
          <div className="flex items-center gap-2">
            <Filter size={15} className="text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900 font-heading">Site Report PDF Studio</h2>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="h-8 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft size={13} />
            <span>Back</span>
          </button>
        </div>

        {/* 1. Date / Period Filter */}
        <div className="space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 font-heading">
            1. Date / Period
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { id: 'monthly', label: 'Monthly' },
              { id: 'custom', label: 'Custom' },
              { id: 'single', label: 'Single Day' }
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setDateMode(m.id)}
                className={`h-8 rounded-md border text-xs font-bold font-heading cursor-pointer ${
                  dateMode === m.id
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {dateMode === 'monthly' && (
            <div className="flex items-center justify-between rounded-md border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => stepMonth(-1)}
                className="p-1.5 hover:bg-slate-50 rounded text-slate-700 cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft size={14} />
              </button>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                className="h-7 px-1 text-xs font-bold text-slate-900 bg-white outline-none cursor-pointer"
              />
              <button
                type="button"
                onClick={() => stepMonth(1)}
                className="p-1.5 hover:bg-slate-50 rounded text-slate-700 cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}

          {dateMode === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[11px] font-medium text-slate-600 mb-1">From</span>
                <input
                  type="date"
                  value={activeRange.start}
                  onChange={(e) => {
                    const val = e.target.value
                    if (!val) return
                    setFromDate(val)
                    if (toDate && val > toDate) setToDate(val)
                  }}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none"
                />
              </div>
              <div>
                <span className="block text-[11px] font-medium text-slate-600 mb-1">To</span>
                <input
                  type="date"
                  value={activeRange.end}
                  onChange={(e) => {
                    const val = e.target.value
                    if (!val) return
                    setToDate(val)
                    if (fromDate && val < fromDate) setFromDate(val)
                  }}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none"
                />
              </div>
            </div>
          )}

          {dateMode === 'single' && (
            <input
              type="date"
              value={singleDate}
              onChange={(e) => e.target.value && setSingleDate(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-mono text-slate-800 outline-none"
            />
          )}
        </div>

        {/* 2. Site Scope: All Sites vs Filtered/Picked Sites */}
        <div className="border-t border-slate-200 pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-700 font-heading">
              2. Site Scope
            </label>
            <span className="text-[11px] font-mono text-blue-700 font-semibold">
              {siteMode === 'all' ? `${allAvailableSites.length} all` : `${selectedSites.length} picked`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setSiteMode('all')}
              className={`h-8 rounded-md border text-xs font-bold font-heading cursor-pointer ${
                siteMode === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              All Sites
            </button>
            <button
              type="button"
              onClick={() => {
                setSiteMode('custom')
                if (selectedSites.length === 0 && allAvailableSites.length > 0) {
                  setSelectedSites([allAvailableSites[0]])
                }
              }}
              className={`h-8 rounded-md border text-xs font-bold font-heading cursor-pointer ${
                siteMode === 'custom'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Filtered / Pick Sites
            </button>
          </div>

          {siteMode === 'custom' && (
            <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-2">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={siteSearch}
                    onChange={(e) => setSiteSearch(e.target.value)}
                    placeholder="Find site..."
                    className="h-7 w-full rounded border border-slate-200 bg-white pl-6 pr-2 text-xs text-slate-800 outline-none focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSites(allAvailableSites)}
                  className="h-7 px-2 rounded border border-slate-200 text-[10px] font-bold text-blue-700 hover:bg-blue-50 cursor-pointer"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSites([])}
                  className="h-7 px-2 rounded border border-slate-200 text-[10px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-100">
                {filteredSiteChecklist.length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-slate-400">No matching sites</div>
                ) : (
                  filteredSiteChecklist.map((site) => {
                    const checked = selectedSites.includes(site)
                    return (
                      <label
                        key={site}
                        className="flex items-center gap-2 py-1.5 px-1 text-xs text-slate-800 cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSiteSelection(site)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                        />
                        <span className="truncate font-medium">{site}</span>
                      </label>
                    )
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* 3. Single Employee + Site Filter */}
        <div className="border-t border-slate-200 pt-3 space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 font-heading">
            3. Staff / Single Employee
          </label>
          <div className={`grid ${enableSubcontractor ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5`}>
            {[
              { id: 'all', label: 'All Staff' },
              { id: 'employee', label: 'Single Emp' },
              ...(enableSubcontractor ? [{ id: 'subcontractor', label: 'Single Sub' }] : [])
            ].map((pm) => (
              <button
                key={pm.id}
                type="button"
                onClick={() => {
                  setPersonMode(pm.id)
                  if (pm.id === 'employee') {
                    setSections((prev) => ({ ...prev, detailedRegister: true }))
                  }
                }}
                className={`h-8 rounded-md border text-[11px] font-bold font-heading cursor-pointer ${
                  personMode === pm.id
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {pm.label}
              </button>
            ))}
          </div>

          {personMode === 'employee' && (
            <select
              value={selectedEmployeeName}
              onChange={(e) => setSelectedEmployeeName(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
            >
              <option value="">All Employees ({employeeNameOptions.length})</option>
              {employeeNameOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}

          {personMode === 'subcontractor' && enableSubcontractor && (
            <select
              value={selectedSubcontractorName}
              onChange={(e) => setSelectedSubcontractorName(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
            >
              <option value="">All Sub-Contractors ({subcontractorNameOptions.length})</option>
              {subcontractorNameOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}
        </div>

        {/* 4. Report Sections & Options */}
        <div className="border-t border-slate-200 pt-3 space-y-1.5">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 font-heading mb-1">
            4. PDF Sections (Check to Show)
          </label>
          {[
            { key: 'metrics', label: 'Summary Metrics Strip' },
            { key: 'siteSummary', label: 'Site Summary Excel Table' },
            { key: 'dailyBreakdown', label: 'Daily Site-Wise Breakdown' },
            { key: 'detailedRegister', label: 'Employee Attendance Grid' },
            ...(enableSubcontractor ? [{ key: 'subcontractors', label: 'Sub-Contractor Attendance' }] : [])
          ].map((item) => (
            <label key={item.key} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer py-0.5">
              <input
                type="checkbox"
                checked={sections[item.key]}
                onChange={() => toggleSection(item.key)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span className="font-medium">{item.label}</span>
            </label>
          ))}

          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1.5 border-t border-slate-100">
            <input
              type="checkbox"
              checked={includeNonWorking}
              onChange={(e) => setIncludeNonWorking(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <span>Include Leave / Absent &amp; Holidays</span>
          </label>
        </div>

        {/* 5. Export Actions */}
        <div className="border-t border-slate-200 pt-3 space-y-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={Boolean(printingState) || loadingRecords}
            className="h-9 w-full rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold font-heading flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 transition-all"
          >
            {printingState === 'pdf' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>{printingState === 'pdf' ? 'Generating Compact PDF...' : 'Download A4 PDF (< 2 MB)'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintWindow}
            disabled={Boolean(printingState) || loadingRecords}
            className="h-9 w-full rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold font-heading flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 transition-all"
          >
            {printingState === 'print' ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
            <span>{printingState === 'print' ? 'Preparing Print...' : 'Print A4 Portrait'}</span>
          </button>

          {lastPdfSizeKb !== null && (
            <div className="text-center text-[11px] font-mono text-blue-700 bg-blue-50/70 border border-blue-200 rounded py-1">
              Last PDF size: <strong>{lastPdfSizeKb} KB</strong> (under 2 MB limit)
            </div>
          )}
        </div>
      </aside>

      {/* RIGHT PANE: STRICT ROBOTO + BLACK & BLUE OPACITY + COMPACT EXCEL GRID A4 PORTRAIT */}
      <div className="flex-1 bg-slate-100 p-3 sm:p-6 overflow-x-auto lg:overflow-auto relative">
        <div className="no-print lg:hidden mb-2 flex items-center justify-between text-[11px] font-medium text-slate-600 px-1">
          <span>A4 Portrait Print Preview</span>
          <span>Swipe sideways for full width →</span>
        </div>

        {(printingState || loadingRecords) && (
          <div className="no-print sticky top-3 z-30 mx-auto mb-3 w-fit rounded-full border border-blue-700 bg-black px-4 py-1.5 text-white shadow-lg flex items-center gap-2.5 text-xs font-semibold">
            <Loader2 size={13} className="animate-spin" />
            <span>{loadingRecords ? 'Loading attendance records...' : 'Generating compact PDF (< 2 MB)...'}</span>
          </div>
        )}

        <div
          ref={sheetRef}
          id="site-report-a4-sheet"
          className="print-area mx-auto shadow-md"
          style={SHEET_STYLE}
        >
          {/* Sheet Header — Strictly Roboto + Black/Blue Opacity */}
          <div
            style={{
              borderBottom: '2px solid rgba(37, 99, 235, 0.9)',
              paddingBottom: '7px',
              marginBottom: '8px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              gap: '12px'
            }}
          >
            <div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)', letterSpacing: '-0.01em' }}>
                {orgName}
              </div>
              <div style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.9)', letterSpacing: '0.08em', textTransform: 'uppercase', marginTop: '2px' }}>
                Site Workforce &amp; Manpower Report
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.92)' }}>
                {periodTitle}
              </div>
              <div style={{ fontSize: '9px', fontWeight: 400, color: 'rgba(0, 0, 0, 0.55)', marginTop: '2px' }}>
                Generated: {format(new Date(), 'dd MMM yyyy, hh:mm a')} · A4 Portrait
              </div>
            </div>
          </div>

          {/* Scope Metadata Excel Strip */}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.8px', marginBottom: '10px' }}>
            <tbody>
              <tr>
                <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 6px', backgroundColor: 'rgba(37, 99, 235, 0.06)', fontWeight: 700, color: 'rgba(37, 99, 235, 0.9)', width: '14%', textTransform: 'uppercase' }}>
                  Site Scope
                </td>
                <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 6px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.88)', width: '36%' }}>
                  {siteScopeTitle}
                </td>
                <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 6px', backgroundColor: 'rgba(37, 99, 235, 0.06)', fontWeight: 700, color: 'rgba(37, 99, 235, 0.9)', width: '15%', textTransform: 'uppercase' }}>
                  Staff Filter
                </td>
                <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 6px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.92)', width: '35%' }}>
                  {staffScopeTitle}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Optional Summary Metrics Grid */}
          {sections.metrics && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9px', marginBottom: '10px' }}>
              <tbody>
                <tr>
                  <td style={{ border: EXCEL_CELL_BORDER, padding: '4px 6px', backgroundColor: 'rgba(37, 99, 235, 0.05)' }}>
                    <div style={{ fontSize: '7.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.55)', textTransform: 'uppercase' }}>Sites Active</div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.92)' }}>{siteSummaryRows.length}</div>
                  </td>
                  <td style={{ border: EXCEL_CELL_BORDER, padding: '4px 6px', backgroundColor: 'rgba(37, 99, 235, 0.05)' }}>
                    <div style={{ fontSize: '7.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.55)', textTransform: 'uppercase' }}>Distinct Dates</div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.92)' }}>{totalUniqueDays}</div>
                  </td>
                  <td style={{ border: EXCEL_CELL_BORDER, padding: '4px 6px', backgroundColor: 'rgba(37, 99, 235, 0.05)' }}>
                    <div style={{ fontSize: '7.5px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.85)', textTransform: 'uppercase' }}>Employee MP</div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)' }}>{totalEmployeeMp}</div>
                  </td>
                  {enableSubcontractor && sections.subcontractors && (
                    <td style={{ border: EXCEL_CELL_BORDER, padding: '4px 6px', backgroundColor: 'rgba(37, 99, 235, 0.05)' }}>
                      <div style={{ fontSize: '7.5px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.85)', textTransform: 'uppercase' }}>Sub-Contractor MP</div>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.92)' }}>{totalSubMp}</div>
                    </td>
                  )}
                </tr>
              </tbody>
            </table>
          )}

          {/* 1. SITE SUMMARY EXCEL GRID */}
          {sections.siteSummary && personMode !== 'subcontractor' && (
            <section style={{ marginBottom: '11px' }}>
              <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '3px' }}>
                Site Manpower Summary ({siteSummaryRows.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.8px' }}>
                <thead>
                  <tr style={{ backgroundColor: 'rgba(37, 99, 235, 0.09)', color: 'rgba(0, 0, 0, 0.88)', fontWeight: 700, fontSize: '8px', textTransform: 'uppercase' }}>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', textAlign: 'left' }}>Site Name</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', textAlign: 'center', width: '16%' }}>Days Active</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', textAlign: 'center', width: '16%' }}>Unique Staff</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', textAlign: 'right', width: '18%' }}>Manpower-Days</th>
                  </tr>
                </thead>
                <tbody>
                  {siteSummaryRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ border: EXCEL_CELL_BORDER, padding: '8px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.45)' }}>
                        No site summary records match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {siteSummaryRows.map((row, idx) => (
                        <tr key={row.siteName} style={{ backgroundColor: idx % 2 === 1 ? 'rgba(37, 99, 235, 0.025)' : '#ffffff' }}>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.9)' }}>
                            <div>{row.siteName}</div>
                            {row.employeeDayCounts?.length > 0 && (
                              <div style={{ fontSize: '7.4px', fontWeight: 400, color: 'rgba(0, 0, 0, 0.62)', marginTop: '1.5px', lineHeight: 1.3 }}>
                                {row.employeeDayCounts.map((e, i) => (
                                  <span key={e.name}>
                                    {i > 0 ? ' · ' : ''}
                                    {e.name}: <strong style={{ color: 'rgba(37, 99, 235, 0.9)' }}>{e.days} {e.days === 1 ? 'day' : 'days'}</strong>
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.78)' }}>{row.totalDays}</td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.78)' }}>{row.uniqueEmployeesCount}</td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '3px 5px', textAlign: 'right', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)' }}>{row.totalManpower}</td>
                        </tr>
                      ))}
                      <tr style={{ backgroundColor: 'rgba(37, 99, 235, 0.08)', fontWeight: 700 }}>
                        <td style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', color: 'rgba(0, 0, 0, 0.92)' }}>Grand Total</td>
                        <td style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.85)' }}>
                          {siteSummaryRows.reduce((s, r) => s + r.totalDays, 0)}
                        </td>
                        <td style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.6)' }}>—</td>
                        <td style={{ border: EXCEL_HEAD_BORDER, padding: '3.5px 5px', textAlign: 'right', color: 'rgba(37, 99, 235, 1)' }}>
                          {totalEmployeeMp}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* 2. DAILY SITE-WISE BREAKDOWN EXCEL GRID */}
          {sections.dailyBreakdown && siteSummaryRows.length > 0 && personMode !== 'subcontractor' && (
            <section style={{ marginBottom: '11px' }}>
              <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '3px' }}>
                Daily Site-Wise Breakdown
              </div>
              {siteSummaryRows.map((site) => (
                <div key={site.siteName} style={{ marginBottom: '7px', breakInside: 'avoid' }}>
                  <div style={{ fontSize: '8.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.88)', backgroundColor: 'rgba(0, 0, 0, 0.04)', border: EXCEL_CELL_BORDER, borderBottom: 'none', padding: '2.5px 5px', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{site.siteName}</span>
                    <span style={{ color: 'rgba(37, 99, 235, 0.92)' }}>{site.totalDays} Days · {site.totalManpower} MP</span>
                  </div>
                  {site.employeeDayCounts?.length > 0 && (
                    <div style={{ fontSize: '7.8px', color: 'rgba(0, 0, 0, 0.78)', backgroundColor: 'rgba(37, 99, 235, 0.03)', border: EXCEL_CELL_BORDER, borderBottom: 'none', padding: '2px 5px', lineHeight: 1.35 }}>
                      <strong style={{ color: 'rgba(37, 99, 235, 0.92)' }}>Employee Days: </strong>
                      {site.employeeDayCounts.map((e, i) => (
                        <span key={e.name}>
                          {i > 0 ? ' · ' : ''}
                          {e.name} (<strong style={{ color: 'rgba(0, 0, 0, 0.9)' }}>{e.days} {e.days === 1 ? 'day' : 'days'}</strong>)
                        </span>
                      ))}
                    </div>
                  )}
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.4px' }}>
                    <thead>
                      <tr style={{ backgroundColor: 'rgba(37, 99, 235, 0.06)', color: 'rgba(0, 0, 0, 0.72)', fontWeight: 700, fontSize: '7.6px', textTransform: 'uppercase' }}>
                        <th style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'left', width: '17%' }}>Date</th>
                        <th style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'left' }}>Employees</th>
                        <th style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'right', width: '12%' }}>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {site.details.map((d, i) => (
                        <tr key={d.date} style={{ backgroundColor: i % 2 === 1 ? 'rgba(37, 99, 235, 0.02)' : '#ffffff' }}>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', color: 'rgba(0, 0, 0, 0.78)', whiteSpace: 'nowrap' }}>{formatShortDate(d.date)}</td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', color: 'rgba(0, 0, 0, 0.88)' }}>{d.employees.join(', ')}</td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'right', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)' }}>{d.manpower}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </section>
          )}

          {/* 3. DETAILED EMPLOYEE ATTENDANCE EXCEL REGISTER */}
          {sections.detailedRegister && personMode !== 'subcontractor' && (
            <section style={{ marginBottom: '11px' }}>
              <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '3px' }}>
                Detailed Employee Site Attendance Grid ({detailedEmployeeRows.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.3px' }}>
                <thead>
                  <tr style={{ backgroundColor: 'rgba(37, 99, 235, 0.09)', color: 'rgba(0, 0, 0, 0.88)', fontWeight: 700, fontSize: '7.8px', textTransform: 'uppercase' }}>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'left', width: '14%' }}>Date</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'left', width: '24%' }}>Employee</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'left' }}>Site / Remarks</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'center', width: '19%' }}>In – Out</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'center', width: '9%' }}>OT</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'center', width: '11%' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {detailedEmployeeRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ border: EXCEL_CELL_BORDER, padding: '8px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.45)' }}>
                        No employee attendance rows match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    detailedEmployeeRows.map((row, idx) => (
                      <tr key={row.id} style={{ backgroundColor: idx % 2 === 1 ? 'rgba(37, 99, 235, 0.025)' : '#ffffff' }}>
                        <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', color: 'rgba(0, 0, 0, 0.78)', whiteSpace: 'nowrap' }}>{formatShortDate(row.date)}</td>
                        <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.92)' }}>{row.employeeName}</td>
                        <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', color: 'rgba(0, 0, 0, 0.82)' }}>{row.sitesLabel}</td>
                        <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.78)', whiteSpace: 'nowrap' }}>
                          {row.inTime || row.outTime
                            ? `${row.inTime ? formatTimeDisplay(row.inTime) : '—'} – ${row.outTime ? formatTimeDisplay(row.outTime) : '—'}`
                            : '—'}
                        </td>
                        <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'center', fontWeight: 700, color: 'rgba(37, 99, 235, 0.92)' }}>
                          {row.otHours && row.otHours !== '00:00' ? row.otHours : '—'}
                        </td>
                        <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.75)' }}>{row.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* 4. SUB-CONTRACTOR ATTENDANCE EXCEL REGISTER */}
          {enableSubcontractor && sections.subcontractors && personMode !== 'employee' && (
            <section style={{ marginBottom: '11px' }}>
              <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '3px' }}>
                Sub-Contractor Site Attendance ({filteredSubLogs.length} logs · {totalSubMp} MP)
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.3px' }}>
                <thead>
                  <tr style={{ backgroundColor: 'rgba(37, 99, 235, 0.09)', color: 'rgba(0, 0, 0, 0.88)', fontWeight: 700, fontSize: '7.8px', textTransform: 'uppercase' }}>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'left', width: '14%' }}>Date</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'left', width: '26%' }}>Sub-Contractor</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'left' }}>Site / Remarks</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'center', width: '19%' }}>In – Out</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'center', width: '9%' }}>OT</th>
                    <th style={{ border: EXCEL_HEAD_BORDER, padding: '3px 5px', textAlign: 'center', width: '9%' }}>MP</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ border: EXCEL_CELL_BORDER, padding: '8px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.45)' }}>
                        No sub-contractor logs match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredSubLogs.map((l, idx) => {
                      const isAbsent = l.status === 'Absent' || Boolean(l.isAbsent)
                      const mp = isAbsent ? 0 : (l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1)
                      const workers = !isAbsent && Array.isArray(l.selectedWorkers) && l.selectedWorkers.length > 0
                        ? ` (${l.selectedWorkers.join(', ')})`
                        : ''
                      return (
                        <tr key={l.id} style={{ backgroundColor: idx % 2 === 1 ? 'rgba(37, 99, 235, 0.025)' : '#ffffff' }}>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', color: 'rgba(0, 0, 0, 0.78)', whiteSpace: 'nowrap' }}>{formatShortDate(l.date)}</td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.92)' }}>
                            {l.subcontractorName || '—'}{workers}
                            {isAbsent ? ' [Absent]' : l.status === 'Half-Day' ? ' [Half-Day]' : ''}
                          </td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', color: 'rgba(0, 0, 0, 0.82)' }}>{l.remarks || '—'}</td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.78)', whiteSpace: 'nowrap' }}>
                            {!isAbsent && (l.inTime || l.outTime)
                              ? `${l.inTime ? formatTimeDisplay(l.inTime) : '—'} – ${l.outTime ? formatTimeDisplay(l.outTime) : '—'}`
                              : '—'}
                          </td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.78)' }}>
                            {!isAbsent && l.otHours && l.otHours !== '00:00' ? l.otHours : '—'}
                          </td>
                          <td style={{ border: EXCEL_CELL_BORDER, padding: '2.5px 5px', textAlign: 'center', fontWeight: 700, color: 'rgba(37, 99, 235, 0.95)' }}>{mp}</td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* Compact Footer Sign-off */}
          <div
            style={{
              marginTop: '14px',
              paddingTop: '8px',
              borderTop: '1px solid rgba(37, 99, 235, 0.35)',
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '8px',
              color: 'rgba(0, 0, 0, 0.55)'
            }}
          >
            <span>Prepared By: __________________</span>
            <span>Verified By (Site Engineer / HR): __________________</span>
            <span>Approved By: __________________</span>
          </div>
        </div>
      </div>
    </div>
  )
}
