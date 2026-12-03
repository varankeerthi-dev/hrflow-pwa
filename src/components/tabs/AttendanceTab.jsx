import React, { useState, useEffect, useMemo, useRef } from 'react'
import DatePicker from 'react-datepicker'
import 'react-datepicker/dist/react-datepicker.css'
import { format, parseISO } from 'date-fns'
import { useAuth } from '../../hooks/useAuth'
import { useEmployees } from '../../hooks/useEmployees'
import { useAttendance, calcOT } from '../../hooks/useAttendance'
import { db } from '../../lib/firebase'
import { collection, doc, getDoc, getDocs, query, updateDoc, arrayUnion, where } from 'firebase/firestore'
import Spinner from '../ui/Spinner'
import Modal from '../ui/Modal'
import TimePicker from '../ui/TimePicker'
import TimeEditableCell from '../ui/TimeEditableCell'
import { formatTimeDisplay, convertShorthand, parseFlexibleTime } from '../../lib/timeUtils'
import RemarksDropdown from '../ui/RemarksDropdown'
import { isEmployeeActiveStatus } from '../../lib/employeeStatus'
import { getEligibleAllowanceCategories, getAllowanceAmount } from '../../lib/allowanceRules'
import { useAllowanceCategories, useAllowanceClaims, fetchAllowanceApprovalMode } from '../../hooks/useAllowances'
import SummaryTab from './SummaryTab'
import SalarySlipTab from './SalarySlipTab'
import SubcontractorAttendanceLog from './SubcontractorAttendanceLog'
import { SubTabsNav } from '../ui/SubTabsNav'
import { ChevronLeft, ChevronRight, Check, Copy, X, Plus, ArrowRight, RefreshCw, Trash2, Calendar, FileText, Search, Download, AlertCircle, AlertTriangle, CalendarX, LayoutGrid, List, MapPin, Clock, MoreVertical, CalendarOff, UserX } from 'lucide-react'
import { logActivity } from '../../hooks/useActivityLog'
import { leaveCoverageCol } from '../../lib/firestore'
import { DEFAULT_ATTENDANCE_POLICY, normalizeAttendancePolicy, calculateChargeableLateMinutes } from '../../lib/attendancePolicy'
import { Document, Page, Text, View, StyleSheet, PDFDownloadLink } from '@react-pdf/renderer'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import ShareAction from '../ui/ShareAction'
import { buildSiteVisitReportPayload, canShareModule, sanitizeShareFileName } from '../../lib/share'

const fingerprintReportContent = (data) => {
  const serialized = JSON.stringify(data)
  let hash = 2166136261
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `${serialized.length}:${(hash >>> 0).toString(36)}`
}

// PDF Styles
const pdfStyles = StyleSheet.create({
  page: { padding: 30, fontSize: 10, fontFamily: 'Helvetica' },
  header: { marginBottom: 20, textAlign: 'center' },
  title: { fontSize: 18, fontWeight: 'bold', marginBottom: 5 },
  subtitle: { fontSize: 12, color: '#666', marginBottom: 15 },
  table: { display: 'table', width: 'auto', borderStyle: 'solid', borderWidth: 1, borderRightWidth: 0, borderBottomWidth: 0 },
  tableRow: { margin: 'auto', flexDirection: 'row' },
  tableColHeader: { width: '16.6%', borderStyle: 'solid', borderWidth: 1, borderLeftWidth: 0, borderTopWidth: 0, backgroundColor: '#f3f4f6', padding: 5 },
  tableCol: { width: '16.6%', borderStyle: 'solid', borderWidth: 1, borderLeftWidth: 0, borderTopWidth: 0, padding: 5 },
  tableCellHeader: { fontWeight: 'bold' },
  tableCell: { margin: 'auto', marginTop: 5, fontSize: 8 }
})

// PDF Component
const AttendancePDF = ({ data, startDate, endDate, orgName }) => (
  <Document>
    <Page size="A4" style={pdfStyles.page}>
      <View style={pdfStyles.header}>
        <Text style={pdfStyles.title}>{orgName || 'Attendance Report'}</Text>
        <Text style={pdfStyles.subtitle}>Period: {displayDate(startDate)} to {displayDate(endDate)}</Text>
      </View>
      <View style={pdfStyles.table}>
        <View style={pdfStyles.tableRow}>
          <View style={pdfStyles.tableColHeader}><Text style={pdfStyles.tableCellHeader}>Date</Text></View>
          <View style={pdfStyles.tableColHeader}><Text style={pdfStyles.tableCellHeader}>Name</Text></View>
          <View style={pdfStyles.tableColHeader}><Text style={pdfStyles.tableCellHeader}>Shift</Text></View>
          <View style={pdfStyles.tableColHeader}><Text style={pdfStyles.tableCellHeader}>In</Text></View>
          <View style={pdfStyles.tableColHeader}><Text style={pdfStyles.tableCellHeader}>Out</Text></View>
          <View style={pdfStyles.tableColHeader}><Text style={pdfStyles.tableCellHeader}>Status</Text></View>
        </View>
        {data.map((row, i) => (
          <View key={i} style={pdfStyles.tableRow}>
            <View style={pdfStyles.tableCol}><Text style={pdfStyles.tableCell}>{displayDate(row.date)}</Text></View>
            <View style={pdfStyles.tableCol}><Text style={pdfStyles.tableCell}>{row.name}</Text></View>
            <View style={pdfStyles.tableCol}><Text style={pdfStyles.tableCell}>{row.shiftType}</Text></View>
            <View style={pdfStyles.tableCol}><Text style={pdfStyles.tableCell}>{row.inTime || '-'}</Text></View>
            <View style={pdfStyles.tableCol}><Text style={pdfStyles.tableCell}>{row.outTime || '-'}</Text></View>
            <View style={pdfStyles.tableCol}><Text style={pdfStyles.tableCell}>{row.status}</Text></View>
          </View>
        ))}
      </View>
    </Page>
  </Document>
)

// Excel PDF Styles
const pdfExcelStyles = StyleSheet.create({
  page: { padding: 20, fontSize: 8, fontFamily: 'Helvetica' },
  header: { marginBottom: 15, textAlign: 'center' },
  title: { fontSize: 16, fontWeight: 'bold', marginBottom: 5 },
  subtitle: { fontSize: 10, color: '#666', marginBottom: 10 },
  table: { display: 'table', width: 'auto', borderStyle: 'solid', borderWidth: 1, borderColor: '#cbd5e1', borderRightWidth: 0, borderBottomWidth: 0 },
  tableRow: { margin: 'auto', flexDirection: 'row' },
  tableColHeaderName: { width: '16%', borderStyle: 'solid', borderWidth: 1, borderColor: '#cbd5e1', borderLeftWidth: 0, borderTopWidth: 0, backgroundColor: '#f1f5f9', padding: 4 },
  tableColHeaderDate: { width: '10%', borderStyle: 'solid', borderWidth: 1, borderColor: '#cbd5e1', borderLeftWidth: 0, borderTopWidth: 0, backgroundColor: '#f1f5f9', padding: 4 },
  tableColHeader: { width: '10.57%', borderStyle: 'solid', borderWidth: 1, borderColor: '#cbd5e1', borderLeftWidth: 0, borderTopWidth: 0, backgroundColor: '#f1f5f9', padding: 4 },
  tableColName: { width: '16%', borderStyle: 'solid', borderWidth: 1, borderColor: '#cbd5e1', borderLeftWidth: 0, borderTopWidth: 0, padding: 4 },
  tableColDate: { width: '10%', borderStyle: 'solid', borderWidth: 1, borderColor: '#cbd5e1', borderLeftWidth: 0, borderTopWidth: 0, padding: 4 },
  tableCol: { width: '10.57%', borderStyle: 'solid', borderWidth: 1, borderColor: '#cbd5e1', borderLeftWidth: 0, borderTopWidth: 0, padding: 4 },
  tableCellHeader: { fontWeight: 'bold', fontSize: 7, textAlign: 'center' },
  tableCell: { margin: 'auto', marginTop: 2, fontSize: 7, textAlign: 'center' }
})

// Detailed Excel PDF Component
const AttendanceExcelPDF = ({ data, startDate, endDate, orgName, employees }) => {
  const parseTimeToMinutes = (time24) => {
    if (!time24 || !time24.includes(':')) return null
    const [h, m] = time24.split(':').map(Number)
    if (Number.isNaN(h) || Number.isNaN(m)) return null
    return (h * 60) + m
  }
  const displayDate = (isoDate) => {
    if (!isoDate) return ''
    const parts = isoDate.split('-')
    if (parts.length < 3) return isoDate
    const [y, m, d] = parts.map(Number)
    const dObj = new Date(y, m - 1, d)
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
    return `${String(d).padStart(2, '0')}-${months[dObj.getMonth()]}`
  }

  const pdfRows = data.map(row => {
    const emp = employees.find(e => e.id === row.employeeId) || {}
    const minHours = Number(row.minDailyHours || emp.minDailyHours || 8)
    const inM = parseTimeToMinutes(row.inTime)
    const outM = parseTimeToMinutes(row.outTime)
    
    let totalWorkingMins = 0
    if (inM != null && outM != null) {
      let endM = outM
      if (endM < inM) endM += 24 * 60
      totalWorkingMins = Math.max(0, endM - inM)
    }
    const totalWorkingHrs = totalWorkingMins / 60
    
    const shift = row.shiftType || 'Day'
    let stdInM = 9 * 60 + 30
    if (shift === 'Night') stdInM = 21 * 60 + 30
    const stdOutM = stdInM + (minHours * 60)
    
    let lateInHrs = 0
    let earlyInHrs = 0
    if (inM != null) {
      if (inM > stdInM) lateInHrs = (inM - stdInM) / 60
      else earlyInHrs = (stdInM - inM) / 60
    }
    
    let lateOutHrs = 0
    let earlyOutHrs = 0
    if (outM != null) {
      let actualOutM = outM
      let targetOutM = stdOutM
      if (shift === 'Night' && actualOutM < 12 * 60) actualOutM += 24 * 60
      if (actualOutM > targetOutM) lateOutHrs = (actualOutM - targetOutM) / 60
      else earlyOutHrs = (targetOutM - actualOutM) / 60
    }
    
    const isAbsent = row.isAbsent || (row.status || '').toLowerCase() === 'absent'

    return {
      date: displayDate(row.date),
      name: row.name || emp.name || '-',
      inTime: isAbsent ? 'Absent' : (row.inTime || '-'),
      outTime: isAbsent ? 'Absent' : (row.outTime || '-'),
      lateInHrs: isAbsent ? '0.00' : lateInHrs.toFixed(2),
      lateOutHrs: isAbsent ? '0.00' : lateOutHrs.toFixed(2),
      earlyInHrs: isAbsent ? '0.00' : earlyInHrs.toFixed(2),
      earlyOutHrs: isAbsent ? '0.00' : earlyOutHrs.toFixed(2),
      actualWorkedHrs: isAbsent ? '0.00' : totalWorkingHrs.toFixed(2)
    }
  })

  return (
    <Document>
      <Page size="A4" orientation="landscape" style={pdfExcelStyles.page}>
        <View style={pdfExcelStyles.header}>
          <Text style={pdfExcelStyles.title}>{orgName || 'Attendance Report'} - Detailed Excel Sheet</Text>
          <Text style={pdfExcelStyles.subtitle}>Period: {displayDate(startDate)} to {displayDate(endDate)}</Text>
        </View>
        <View style={pdfExcelStyles.table}>
          <View style={pdfExcelStyles.tableRow}>
            <View style={pdfExcelStyles.tableColHeaderDate}><Text style={pdfExcelStyles.tableCellHeader}>Date</Text></View>
            <View style={pdfExcelStyles.tableColHeaderName}><Text style={pdfExcelStyles.tableCellHeader}>Employee Name</Text></View>
            <View style={pdfExcelStyles.tableColHeader}><Text style={pdfExcelStyles.tableCellHeader}>In Time</Text></View>
            <View style={pdfExcelStyles.tableColHeader}><Text style={pdfExcelStyles.tableCellHeader}>Out Time</Text></View>
            <View style={pdfExcelStyles.tableColHeader}><Text style={pdfExcelStyles.tableCellHeader}>Late In (h)</Text></View>
            <View style={pdfExcelStyles.tableColHeader}><Text style={pdfExcelStyles.tableCellHeader}>Late Out (h)</Text></View>
            <View style={pdfExcelStyles.tableColHeader}><Text style={pdfExcelStyles.tableCellHeader}>Early In (h)</Text></View>
            <View style={pdfExcelStyles.tableColHeader}><Text style={pdfExcelStyles.tableCellHeader}>Early Out (h)</Text></View>
            <View style={pdfExcelStyles.tableColHeader}><Text style={pdfExcelStyles.tableCellHeader}>Worked Hrs</Text></View>
          </View>
          {pdfRows.map((row, i) => (
            <View key={i} style={pdfExcelStyles.tableRow}>
              <View style={pdfExcelStyles.tableColDate}><Text style={pdfExcelStyles.tableCell}>{row.date}</Text></View>
              <View style={pdfExcelStyles.tableColName}><Text style={pdfExcelStyles.tableCell}>{row.name}</Text></View>
              <View style={pdfExcelStyles.tableCol}><Text style={pdfExcelStyles.tableCell}>{row.inTime}</Text></View>
              <View style={pdfExcelStyles.tableCol}><Text style={pdfExcelStyles.tableCell}>{row.outTime}</Text></View>
              <View style={pdfExcelStyles.tableCol}><Text style={pdfExcelStyles.tableCell}>{row.lateInHrs}</Text></View>
              <View style={pdfExcelStyles.tableCol}><Text style={pdfExcelStyles.tableCell}>{row.lateOutHrs}</Text></View>
              <View style={pdfExcelStyles.tableCol}><Text style={pdfExcelStyles.tableCell}>{row.earlyInHrs}</Text></View>
              <View style={pdfExcelStyles.tableCol}><Text style={pdfExcelStyles.tableCell}>{row.earlyOutHrs}</Text></View>
              <View style={pdfExcelStyles.tableCol}><Text style={pdfExcelStyles.tableCell}>{row.actualWorkedHrs}</Text></View>
            </View>
          ))}
        </View>
      </Page>
    </Document>
  )
}

function getInitials(name) {
  return name?.split(' ').map(n => n[0]).join('').toUpperCase() || '??'
}

function getAvatarColor(id) {
  let hash = 0
  for (let i = 0; i < (id || '').length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash)
  const h = hash % 360
  return `hsl(${h}, 70%, 50%)`
}

function formatDate(date) {
  const d = new Date(date)
  const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  return `${days[d.getDay()]} ${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`
}

function formatDateForInput(date) {
  if (!date) return ''
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) return date.trim()
  const d = new Date(date)
  if (isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// Display date as DD-MM-YYYY
function displayDate(isoDate) {
  if (!isoDate) return ''
  const [y, m, d] = isoDate.split('-')
  return `${d}-${m}-${y}`
}

function displayDateDDMMMM(isoDate) {
  if (!isoDate) return ''
  const parts = isoDate.split('-')
  if (parts.length < 3) return isoDate
  const [y, m, d] = parts.map(Number)
  const dObj = new Date(y, m - 1, d)
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${String(d).padStart(2, '0')}-${months[dObj.getMonth()]}`
}

// Display date as Mmm Dd (e.g., "Mar 10")
function displayShortDate(isoDate) {
  if (!isoDate) return ''
  const dateStr = String(isoDate).split('T')[0]
  const parts = dateStr.split('-')
  if (parts.length === 3) {
    const [, m, d] = parts.map(Number)
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    if (m >= 1 && m <= 12) {
      return `${months[m - 1]} ${d}`
    }
  }
  const d = new Date(isoDate)
  if (isNaN(d.getTime())) return ''
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${months[d.getMonth()]} ${d.getDate()}`
}

function getNextDateStr(dateStr) {
  if (!dateStr) return dateStr
  const clean = String(dateStr).split('T')[0]
  const [y, m, d] = clean.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  const dt = new Date(y, m - 1, d + 1)
  const year = dt.getFullYear()
  const month = String(dt.getMonth() + 1).padStart(2, '0')
  const day = String(dt.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getDateRange(start, end) {
  if (!start || !end) return []
  let s = new Date(`${start}T00:00:00`)
  let e = new Date(`${end}T00:00:00`)
  if (s > e) [s, e] = [e, s]
  const days = []
  while (s <= e) {
    days.push(s.toISOString().split('T')[0])
    s.setDate(s.getDate() + 1)
  }
  return days
}

function parseTimeToMinutes(time24) {
  if (!time24 || !time24.includes(':')) return null
  const [h, m] = time24.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return (h * 60) + m
}

function calcWorkMinutes(row) {
  if (!row?.inTime || !row?.outTime) return 0
  const inM = parseTimeToMinutes(row.inTime)
  const outM = parseTimeToMinutes(row.outTime)
  if (inM == null || outM == null) return 0
  let end = outM
  if (end < inM) end += 24 * 60
  return Math.max(0, end - inM)
}

function classifyAttendanceRow(row, empObj = {}) {
  if (!row) return 'none'
  const status = (row.status || '').toLowerCase()
  if (status === 'absent') return 'absent'
  if (status === 'late') return 'late'
  const remarks = row.remarks || ''
  if (/\b(remote|wfh|work from home)\b/i.test(remarks)) return 'remote'
  if (row.otHours) {
    const [h, m] = row.otHours.split(':').map(Number)
    if (((h || 0) * 60 + (m || 0)) >= 60) return 'overtime'
  }
  const inM = parseTimeToMinutes(row.inTime)
  
  let stdInM = 9 * 60 + 30
  if (empObj.regularInTime && empObj.regularInTime.includes(':')) {
    const [h, m] = empObj.regularInTime.split(':').map(Number)
    if (!Number.isNaN(h) && !Number.isNaN(m)) stdInM = (h * 60) + m
  } else if ((row.shiftType || 'Day') === 'Night') {
    stdInM = 21 * 60 + 30
  }
  
  if (inM != null && inM >= stdInM) return 'late'
  return 'present'
}

function calculateExcelMetrics(row, employees) {
  const emp = employees?.find(e => e.id === row.employeeId) || {}
  const minHours = Number(row.minDailyHours || emp.minDailyHours || 8)
  
  const inM = parseTimeToMinutes(row.inTime)
  const outM = parseTimeToMinutes(row.outTime)
  
  let totalWorkingMins = 0
  if (inM != null && outM != null) {
    let endM = outM
    if (endM < inM) endM += 24 * 60
    totalWorkingMins = Math.max(0, endM - inM)
  }
  const totalWorkingHrs = totalWorkingMins / 60
  
  const shift = row.shiftType || 'Day'
  let stdInM = 9 * 60 + 30
  if (emp.regularInTime && emp.regularInTime.includes(':')) {
    const [h, m] = emp.regularInTime.split(':').map(Number)
    if (!Number.isNaN(h) && !Number.isNaN(m)) stdInM = (h * 60) + m
  } else if (shift === 'Night') {
    stdInM = 21 * 60 + 30
  }
  
  let stdOutM = stdInM + (minHours * 60)
  if (emp.regularOutTime && emp.regularOutTime.includes(':')) {
    const [h, m] = emp.regularOutTime.split(':').map(Number)
    if (!Number.isNaN(h) && !Number.isNaN(m)) stdOutM = (h * 60) + m
  }
  
  let lateInHrs = 0
  let earlyInHrs = 0
  if (inM != null) {
    if (inM > stdInM) {
      lateInHrs = (inM - stdInM) / 60
    } else {
      earlyInHrs = (stdInM - inM) / 60
    }
  }
  
  let lateOutHrs = 0
  let earlyOutHrs = 0
  if (outM != null) {
    let actualOutM = outM
    let targetOutM = stdOutM
    if (shift === 'Night' && actualOutM < 12 * 60) {
      actualOutM += 24 * 60
    }
    
    if (actualOutM > targetOutM) {
      lateOutHrs = (actualOutM - targetOutM) / 60
    } else {
      earlyOutHrs = (targetOutM - actualOutM) / 60
    }
  }
  
  const actualWorkedHrs = totalWorkingHrs
  const isShortOfStandard = actualWorkedHrs < minHours && inM != null && outM != null

  return {
    totalWorkingHrs,
    lateInHrs,
    lateOutHrs,
    earlyInHrs,
    earlyOutHrs,
    actualWorkedHrs,
    isShortOfStandard,
    minHours
  }
}

function getStatusColor(status) {
  switch (status) {
    case 'present':
      return 'bg-emerald-500'
    case 'late':
      return 'bg-amber-400'
    case 'absent':
      return 'bg-gray-300'
    case 'remote':
      return 'bg-blue-500'
    case 'overtime':
      return 'bg-violet-500'
    default:
      return 'bg-gray-100'
  }
}

function ShiftToggle({ value, onChange, disabled, employeeName }) {
  const shift = value === 'Night' || value === 'DN' ? value : 'Day'
  const options = [
    { value: 'Day', title: 'Day shift', zone: 'left-0' },
    { value: 'DN', title: 'Day-night shift', zone: 'left-[28px]' },
    { value: 'Night', title: 'Night shift', zone: 'left-[56px]' },
  ]
  const tone = shift === 'DN' ? 'bg-indigo-600' : shift === 'Night' ? 'bg-slate-700' : 'bg-emerald-500'
  const knobPosition = shift === 'DN' ? 'left-[29px]' : shift === 'Night' ? 'left-[57px]' : 'left-0.5'
  const labelPosition = shift === 'DN' || shift === 'Night' ? 'left-2.5' : 'right-2.5'

  return (
    <div className={`relative h-7 w-[84px] shrink-0 rounded-full p-0.5 shadow-sm transition-colors ${tone} ${disabled ? 'opacity-50' : ''}`} role="radiogroup" aria-label={`${employeeName} shift`}>
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={shift === option.value} aria-label={option.title} title={option.title} disabled={disabled} onClick={() => onChange(option.value)} className={`absolute top-0 z-20 h-full w-[28px] cursor-pointer disabled:cursor-not-allowed ${option.zone}`} />
      ))}
      <span className={`pointer-events-none absolute top-0.5 z-10 h-6 w-[26px] rounded-full bg-white shadow-sm transition-all duration-200 ${knobPosition}`} />
      <span className={`pointer-events-none absolute top-[7px] z-10 text-[8px] font-black tracking-tight text-white ${labelPosition}`}>{shift === 'Night' ? 'NIGHT' : shift === 'DN' ? 'D+N' : 'DAY'}</span>
    </div>
  )
}

function CompactAttendanceRow({ row, idx, employees, rows, handleEmployeeSelect, handleClearRow, updateRow, showInTimePicker, setShowInTimePicker, showOutTimePicker, setShowOutTimePicker, validationErrors, allowanceCategories, allowanceSelections, toggleAllowance, remarksOptions, siteConfig, onOpenSiteTimings, handleAddRemarkOption, handleStatusChange, isSunday, isConfiguredHoliday, onOpenStatusModal, onOpenRemarksCopy, onOpenTimeCopy }) {
  const isLeaveActive = row?.leaveCoverage?.state === 'active'
  const eligible = row.employeeId && !row.isAbsent ? getEligibleAllowanceCategories(allowanceCategories, { employeeId: row.employeeId, outTime: row.outTime }) : []
  const selectedAllowances = allowanceSelections[row.employeeId] || []
  const statusOptions = [
    { id: 'Present', label: 'Present' },
    { id: 'Absent', label: 'Absent' },
    ...((row.status === 'Half-Day' || row.isHalfDay) ? [{ id: 'Half-Day', label: 'Half-Day' }] : []),
    ...(row.status === 'Off Day' ? [{ id: 'Off Day', label: 'Off Day' }] : []),
    ...(isSunday ? [{ id: 'SunWorked', label: 'Worked' }, { id: 'SunHoliday', label: 'Holiday' }] : []),
    ...(isConfiguredHoliday ? [{ id: 'Worked', label: 'Worked' }, { id: 'Holiday', label: 'Holiday' }] : []),
    ...((row.status && !['Present', 'Absent', 'Half-Day', 'Off Day', 'SunWorked', 'SunHoliday', 'Worked', 'Holiday'].includes(row.status)) ? [{ id: row.status, label: row.status }] : [])
  ]
  const disabled = row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day'

  if (!row.employeeId) {
    return (
      <div className="flex items-center gap-2 px-1 py-2">
        <select value="" onChange={(e) => handleEmployeeSelect(idx, e.target.value)} className="h-9 min-w-0 flex-1 rounded-md bg-gray-50 px-2 text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500">
          <option value="">Select employee…</option>
          {employees.filter(e => isEmployeeActiveStatus(e.status) && !e.hideInAttendance && !rows.some(r => r.employeeId === e.id)).sort((a, b) => (a.name || '').localeCompare(b.name || '')).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <button onClick={() => handleClearRow(row.employeeId)} disabled={!row.employeeId} className="h-8 w-8 shrink-0 text-gray-400 disabled:opacity-30" aria-label="Clear attendance row"><X size={15} /></button>
      </div>
    )
  }

	  return (
	    <div className={`px-1 py-2 ${row.isAbsent ? 'bg-red-50/40' : (row.status === 'Half-Day' || row.isHalfDay) ? 'bg-amber-50/30' : row.status === 'Off Day' ? 'bg-blue-50/30' : ''}`}>
	              <div className="relative flex items-center gap-1.5 min-w-0">
	        <div className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900 flex items-center gap-1.5">
	          <span className="truncate">{row.name}</span>
	          {isLeaveActive && (
	            <span className="inline-flex items-center gap-0.5 rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700 shrink-0" title={`Approved ${row.leaveCoverage?.leaveType || 'Leave'}`}>
	              🔒 {row.leaveCoverage?.leaveType || 'Leave'}
	            </span>
	          )}
	        </div>
	        <ShiftToggle value={row.shiftType} onChange={(shiftType) => updateRow(row.employeeId, 'shiftType', shiftType)} disabled={disabled} employeeName={row.name} />
	        <select aria-label={`${row.name} attendance status`} value={row.status || 'Present'} onChange={(e) => { if (e.target.value === 'Half-Day') { onOpenStatusModal?.(row, 'Half-Day') } else if (e.target.value === 'Off Day') { onOpenStatusModal?.(row, 'Off Day') } else { handleStatusChange(row.employeeId, e.target.value) } }} className={`h-8 w-[72px] shrink-0 rounded-md px-1.5 text-[10px] font-semibold outline-none ${row.status === 'Absent' ? 'bg-red-50 text-red-700' : (row.status === 'Half-Day' || row.isHalfDay) ? 'bg-amber-50 text-amber-700 font-bold' : row.status === 'Off Day' ? 'bg-blue-50 text-blue-700 font-bold' : row.status === 'SunHoliday' || row.status === 'Holiday' ? 'bg-indigo-50 text-indigo-700' : row.status === 'SunWorked' || row.status === 'Worked' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
          {statusOptions.map(st => <option key={st.id} value={st.id}>{st.label}</option>)}
        </select>
        <button type="button" onClick={() => onOpenStatusModal?.(row, 'Half-Day')} className="h-8 w-6 shrink-0 text-gray-400 hover:text-amber-600 flex items-center justify-center active:bg-amber-50" title="More actions" aria-label="More actions"><MoreVertical size={14} /></button>
        <button onClick={() => handleClearRow(row.employeeId)} className="h-8 w-7 shrink-0 text-gray-400 active:text-red-500" aria-label="Clear attendance row"><X size={14} /></button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1.4fr)] items-start gap-1.5 pt-1.5">
        <div className="relative min-w-0"><TimeEditableCell value={row.inTime} onChange={(time) => updateRow(row.employeeId, 'inTime', time)} onShowPicker={() => setShowInTimePicker(showInTimePicker === row.employeeId ? null : row.employeeId)} disabled={disabled} backgroundColor="#e8f4f8" rowIdx={idx} field="inTime" scope="compact-mobile" error={validationErrors[row.employeeId]} />{showInTimePicker === row.employeeId && <TimePicker variant="attendance" value={row.inTime || '09:00'} onChange={(time) => updateRow(row.employeeId, 'inTime', time)} onClose={() => setShowInTimePicker(null)} />}</div>
        <div className="relative min-w-0 flex items-center gap-1">
          <div className="flex-1 min-w-0">
            <TimeEditableCell value={row.outTime} onChange={(time) => updateRow(row.employeeId, 'outTime', time)} onShowPicker={() => setShowOutTimePicker(showOutTimePicker === row.employeeId ? null : row.employeeId)} disabled={disabled} backgroundColor="#fff4e8" rowIdx={idx} field="outTime" scope="compact-mobile" placeholder="09:00 PM" error={validationErrors[row.employeeId]} />
            {showOutTimePicker === row.employeeId && <TimePicker variant="attendance" value={row.outTime || '21:00'} onChange={(time) => updateRow(row.employeeId, 'outTime', time)} onClose={() => setShowOutTimePicker(null)} />}
          </div>
          {(row.inTime || row.outTime) && !disabled && (
            <button
              type="button"
              onClick={() => onOpenTimeCopy?.(row)}
              className="h-7 w-7 shrink-0 rounded text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 flex items-center justify-center transition-colors"
              title="Copy time to other employees"
              aria-label="Copy time to other employees"
            >
              <Copy size={12} />
            </button>
          )}
        </div>
        <div className="relative min-w-0 flex items-center gap-1">
          <div className="flex-1 min-w-0">
            <RemarksDropdown
              value={row.remarks || ''}
              onChange={val => updateRow(row.employeeId, 'remarks', val)}
              onAddOption={handleAddRemarkOption}
              options={siteConfig || remarksOptions}
              disabled={row.isAbsent}
              siteVisits={row.siteVisits || []}
              onSiteClick={(siteName) => onOpenSiteTimings?.(row, siteName)}
              onEnter={() => onOpenRemarksCopy?.(row)}
              onOpenCopy={() => onOpenRemarksCopy?.(row)}
              className="w-full"
            />
          </div>
          {row.remarks && !row.isAbsent && (
            <button
              type="button"
              onClick={() => onOpenRemarksCopy?.(row)}
              className="h-7 w-7 shrink-0 rounded text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 flex items-center justify-center transition-colors"
              title="Copy site(s) to other employees"
              aria-label="Copy site to other employees"
            >
              <Copy size={12} />
            </button>
          )}
        </div>
      </div>
      {eligible.length > 0 && <div className="flex items-center gap-1.5 overflow-x-auto pt-1.5 pb-0.5">{eligible.map(cat => <label key={cat.id} className="inline-flex min-h-6 shrink-0 items-center gap-1 bg-emerald-50 px-1.5 text-[10px] text-emerald-800"><input type="checkbox" checked={selectedAllowances.includes(cat.id)} onChange={() => toggleAllowance(row.employeeId, cat.id)} className="h-3 w-3 rounded border-gray-300 text-indigo-600" /><span>{cat.name}</span><span className="font-semibold">₹{getAllowanceAmount(cat)}</span></label>)}</div>}
    </div>
  )
}

// ─── Dropdown Copy Picker ───────────────────────────────────────────────────
function CopyToDropdown({ activeEmployees, copyConfig, setCopyConfig, selectedEmps, setSelectedEmps, onApply, onClose }) {
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (!dropdownRef.current || dropdownRef.current.offsetParent === null) return;
      if (!dropdownRef.current.contains(event.target)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  return (
    <div
      ref={dropdownRef}
      className="absolute top-0 left-full ml-2 z-[1000] bg-white rounded-[10px] shadow-[0_8px_24px_rgba(0,0,0,0.12)] border border-gray-100 p-2.5 w-[210px] font-inter animate-in fade-in slide-in-from-left-2 duration-200"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="pb-1.5 border-b border-gray-100 mb-2">
        <p className="text-[10px] font-black text-indigo-600 uppercase tracking-[0.08em]">Copy to</p>
      </div>

      <div className="flex gap-2 mb-2 bg-indigo-50/50 p-1.5 rounded-lg border border-indigo-100">
        <label className="flex items-center gap-1.5 cursor-pointer flex-1">
          <input type="checkbox" checked={copyConfig.inTime} onChange={e => setCopyConfig(c => ({ ...c, inTime: e.target.checked }))} className="w-3 h-3 rounded text-indigo-600" />
          <span className="text-[9px] font-bold text-indigo-700 uppercase">In Time</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer flex-1">
          <input type="checkbox" checked={copyConfig.outTime} onChange={e => setCopyConfig(c => ({ ...c, outTime: e.target.checked }))} className="w-3 h-3 rounded text-indigo-600" />
          <span className="text-[9px] font-bold text-indigo-700 uppercase">Out Time</span>
        </label>
      </div>

      <div className="max-h-[150px] overflow-y-auto border border-gray-100 rounded-lg mb-2.5 bg-gray-50/30">
        {activeEmployees.map(emp => (
          <label key={emp.id} className="flex items-center gap-2 px-3 py-1.5 hover:bg-white cursor-pointer border-b border-gray-100 last:border-0 transition-colors group">
            <input
              type="checkbox"
              checked={selectedEmps.includes(emp.id)}
              onChange={e => {
                if (e.target.checked) setSelectedEmps(p => [...p, emp.id])
                else setSelectedEmps(p => p.filter(id => id !== emp.id))
              }}
              className="w-3 h-3 rounded text-indigo-600"
            />
            <span className="text-[10px] font-semibold text-gray-600 uppercase truncate group-hover:text-gray-900">{emp.name}</span>
          </label>
        ))}
      </div>

      <button
        onClick={onApply}
        className="h-[28px] w-full bg-indigo-600 text-white font-bold rounded-lg text-[10px] shadow-sm uppercase tracking-widest hover:bg-indigo-700 transition-all flex items-center justify-center gap-1.5"
      >
        <Copy size={12} /> Apply
      </button>
    </div>
  );
}

// ─── Dropdown Remarks / Sites Copy Picker ──────────────────────────────────
function CopyToRemarksDropdown({ activeEmployees, sourceRow, selectedEmps, setSelectedEmps, onApply, onClose }) {
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (!dropdownRef.current || dropdownRef.current.offsetParent === null) return;
      if (!dropdownRef.current.contains(event.target)) {
        if (event.target.closest && event.target.closest('.copy-remarks-dropdown-container')) {
          return;
        }
        onClose();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  const sites = (sourceRow?.remarks || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  const isEmpSelected = (empId) => {
    return Array.isArray(selectedEmps) && selectedEmps.some(id => String(id) === String(empId));
  };

  const handleToggleEmp = (empId) => {
    setSelectedEmps(prev => {
      const arr = Array.isArray(prev) ? prev : [];
      if (arr.some(id => String(id) === String(empId))) {
        return arr.filter(id => String(id) !== String(empId));
      } else {
        return [...arr, empId];
      }
    });
  };

  const allSelected = activeEmployees.length > 0 && activeEmployees.every(e => isEmpSelected(e.id));

  const handleToggleAll = (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (allSelected) {
      setSelectedEmps([]);
    } else {
      setSelectedEmps(activeEmployees.map(e => e.id));
    }
  };

  return (
    <div
      ref={dropdownRef}
      className="copy-remarks-dropdown-container absolute top-0 right-0 sm:left-full sm:right-auto ml-2 z-[1000] bg-white rounded-xl shadow-[0_10px_25px_rgba(0,0,0,0.15)] border border-slate-200 p-3 w-[250px] font-body animate-in fade-in slide-in-from-left-2 duration-200"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 mb-2">
        <div>
          <p className="text-[10px] font-black text-indigo-600 uppercase tracking-[0.08em] font-heading">
            Copy Site(s) To
          </p>
          <p className="text-[10px] text-slate-400 font-medium truncate max-w-[180px]" title={sourceRow?.remarks}>
            From: {sourceRow?.name}
          </p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="text-slate-400 hover:text-slate-600 p-0.5 rounded transition-colors"
          title="Close"
          aria-label="Close copy dropdown"
        >
          <X size={13} />
        </button>
      </div>

      <div className="mb-2 bg-indigo-50/60 p-2 rounded-lg border border-indigo-100/70">
        <p className="text-[9px] font-bold text-indigo-700 uppercase mb-1">Sites to copy:</p>
        <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
          {sites.length === 0 ? (
            <span className="text-[10px] text-slate-400 italic">No sites selected</span>
          ) : (
            sites.map((site, i) => (
              <span
                key={i}
                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-white text-indigo-900 border border-indigo-200 shadow-2xs"
              >
                {site}
              </span>
            ))
          )}
        </div>
      </div>

      <div className="flex items-center justify-between px-1 mb-1.5">
        <span className="text-[10px] font-bold text-slate-500 uppercase">Select Employees</span>
        <button
          type="button"
          onClick={handleToggleAll}
          className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 transition-colors"
        >
          {allSelected ? 'Deselect All' : 'Select All'}
        </button>
      </div>

      <div className="max-h-[160px] overflow-y-auto border border-slate-200 rounded-lg mb-2.5 bg-slate-50/40">
        {activeEmployees.length === 0 ? (
          <div className="p-3 text-center text-xs text-slate-400 italic">No other employees in table</div>
        ) : (
          activeEmployees.map(emp => {
            const selected = isEmpSelected(emp.id);
            return (
              <div
                key={emp.id}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleEmp(emp.id);
                }}
                className={`flex items-center gap-2 px-2.5 py-1.5 cursor-pointer border-b border-slate-100 last:border-0 transition-colors select-none ${
                  selected ? 'bg-indigo-50/90 font-medium' : 'hover:bg-white'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected}
                  readOnly
                  className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer pointer-events-none"
                />
                <span className="text-[11px] text-slate-700 truncate flex-1 cursor-pointer">
                  {emp.name}
                </span>
              </div>
            );
          })
        )}
      </div>

      <button
        type="button"
        disabled={!selectedEmps || selectedEmps.length === 0}
        onClick={(e) => {
          e.stopPropagation();
          onApply();
        }}
        className="h-8 w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-lg text-[10px] shadow-sm uppercase tracking-widest transition-all flex items-center justify-center gap-1.5 font-heading active:scale-[0.98]"
      >
        <Copy size={12} /> Apply ({selectedEmps ? selectedEmps.length : 0})
      </button>
    </div>
  );
}

// ─── Mobile Remarks / Sites Copy Modal ──────────────────────────────────────
function MobileRemarksCopyModal({ sourceRow, targetEmployees, selectedEmps, setSelectedEmps, onApply, onClose }) {
  const sites = (sourceRow?.remarks || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  const isEmpSelected = (empId) => {
    return Array.isArray(selectedEmps) && selectedEmps.some(id => String(id) === String(empId));
  };

  const handleToggleEmp = (empId) => {
    setSelectedEmps(prev => {
      const arr = Array.isArray(prev) ? prev : [];
      if (arr.some(id => String(id) === String(empId))) {
        return arr.filter(id => String(id) !== String(empId));
      } else {
        return [...arr, empId];
      }
    });
  };

  const allSelected = targetEmployees.length > 0 && targetEmployees.every(e => isEmpSelected(e.id));

  const handleToggleAll = (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (allSelected) {
      setSelectedEmps([]);
    } else {
      setSelectedEmps(targetEmployees.map(e => e.id));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 font-heading">Copy Site(s) / Remarks To</h3>
            <p className="text-xs text-slate-500 font-body">From: <span className="font-semibold text-slate-800">{sourceRow?.name}</span></p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-3 font-body">
          {/* Sites preview */}
          <div className="bg-indigo-50/70 p-2.5 rounded-xl border border-indigo-100">
            <p className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider mb-1.5 font-heading">
              Sites / Remarks to copy
            </p>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {sites.length === 0 ? (
                <span className="text-xs text-slate-400 italic">No remarks/sites</span>
              ) : (
                sites.map((site, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-white text-indigo-900 border border-indigo-200 shadow-2xs"
                  >
                    {site}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Employee checklist header */}
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-bold text-slate-700 font-heading">
              Select Employees ({selectedEmps?.length || 0}/{targetEmployees.length})
            </span>
            <button
              type="button"
              onClick={handleToggleAll}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>

          {/* Target employee list */}
          <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/30">
            {targetEmployees.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 italic">
                No other employees in attendance table
              </div>
            ) : (
              targetEmployees.map(emp => {
                const selected = isEmpSelected(emp.id);
                return (
                  <div
                    key={emp.id}
                    onClick={() => handleToggleEmp(emp.id)}
                    className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors select-none ${
                      selected ? 'bg-indigo-50/70' : 'hover:bg-white active:bg-slate-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      readOnly
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 pointer-events-none"
                    />
                    <span className={`text-xs truncate flex-1 ${selected ? 'font-semibold text-indigo-950' : 'font-medium text-slate-700'}`}>
                      {emp.name}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 p-3 bg-slate-50/70 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold font-body"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedEmps || selectedEmps.length === 0}
            onClick={onApply}
            className="h-9 px-5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-lg text-xs font-heading shadow-sm active:scale-[0.98] flex items-center gap-1.5 transition-all"
          >
            <Copy size={13} /> Apply ({selectedEmps ? selectedEmps.length : 0})
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Mobile Time Copy Modal ────────────────────────────────────────────────
function MobileTimeCopyModal({ sourceRow, copyData, copyConfig, setCopyConfig, targetEmployees, selectedEmps, setSelectedEmps, onApply, onClose }) {
  const inTimeVal = copyData?.inTime || sourceRow?.inTime || '';
  const outTimeVal = copyData?.outTime || sourceRow?.outTime || '';

  const isEmpSelected = (empId) => {
    return Array.isArray(selectedEmps) && selectedEmps.some(id => String(id) === String(empId));
  };

  const handleToggleEmp = (empId) => {
    setSelectedEmps(prev => {
      const arr = Array.isArray(prev) ? prev : [];
      if (arr.some(id => String(id) === String(empId))) {
        return arr.filter(id => String(id) !== String(empId));
      } else {
        return [...arr, empId];
      }
    });
  };

  const allSelected = targetEmployees.length > 0 && targetEmployees.every(e => isEmpSelected(e.id));

  const handleToggleAll = (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (allSelected) {
      setSelectedEmps([]);
    } else {
      setSelectedEmps(targetEmployees.map(e => e.id));
    }
  };

  const canApply = Boolean(selectedEmps && selectedEmps.length > 0 && (copyConfig.inTime || copyConfig.outTime));

  return (
    <div
      className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 font-heading">Copy Time To</h3>
            <p className="text-xs text-slate-500 font-body">From: <span className="font-semibold text-slate-800">{sourceRow?.name || copyData?.sourceName}</span></p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-3 font-body">
          {/* Time Fields Selection */}
          <div className="bg-indigo-50/70 p-2.5 rounded-xl border border-indigo-100">
            <p className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider mb-2 font-heading">
              Select Time to Copy
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                copyConfig.inTime ? 'bg-white border-indigo-300 shadow-2xs' : 'bg-slate-50/60 border-slate-200 opacity-60'
              }`}>
                <input
                  type="checkbox"
                  checked={Boolean(copyConfig.inTime)}
                  onChange={e => setCopyConfig(c => ({ ...c, inTime: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <div className="min-w-0">
                  <span className="block text-[10px] font-bold uppercase text-indigo-700">In Time</span>
                  <span className="block text-xs font-semibold text-slate-800 truncate">{inTimeVal || '--:--'}</span>
                </div>
              </label>

              <label className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                copyConfig.outTime ? 'bg-white border-indigo-300 shadow-2xs' : 'bg-slate-50/60 border-slate-200 opacity-60'
              }`}>
                <input
                  type="checkbox"
                  checked={Boolean(copyConfig.outTime)}
                  onChange={e => setCopyConfig(c => ({ ...c, outTime: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <div className="min-w-0">
                  <span className="block text-[10px] font-bold uppercase text-indigo-700">Out Time</span>
                  <span className="block text-xs font-semibold text-slate-800 truncate">{outTimeVal || '--:--'}</span>
                </div>
              </label>
            </div>
            {!copyConfig.inTime && !copyConfig.outTime && (
              <p className="text-[10px] text-amber-600 font-medium mt-1.5">Please check at least In Time or Out Time.</p>
            )}
          </div>

          {/* Employee checklist header */}
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-bold text-slate-700 font-heading">
              Select Employees ({selectedEmps?.length || 0}/{targetEmployees.length})
            </span>
            <button
              type="button"
              onClick={handleToggleAll}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>

          {/* Target employee list */}
          <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/30">
            {targetEmployees.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 italic">
                No other employees in attendance table
              </div>
            ) : (
              targetEmployees.map(emp => {
                const selected = isEmpSelected(emp.id);
                return (
                  <div
                    key={emp.id}
                    onClick={() => handleToggleEmp(emp.id)}
                    className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors select-none ${
                      selected ? 'bg-indigo-50/70' : 'hover:bg-white active:bg-slate-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      readOnly
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 pointer-events-none"
                    />
                    <span className={`text-xs truncate flex-1 ${selected ? 'font-semibold text-indigo-950' : 'font-medium text-slate-700'}`}>
                      {emp.name}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 p-3 bg-slate-50/70 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold font-body"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canApply}
            onClick={onApply}
            className="h-9 px-5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-lg text-xs font-heading shadow-sm active:scale-[0.98] flex items-center gap-1.5 transition-all"
          >
            <Copy size={13} /> Apply ({selectedEmps ? selectedEmps.length : 0})
          </button>
        </div>
      </div>
    </div>
  );
}

export const calcVisitDurationHours = (inTime, outTime, isOvernight = false) => {
  if (!inTime || !outTime) return 0
  const [inH, inM] = inTime.split(':').map(Number)
  const [outH, outM] = outTime.split(':').map(Number)
  if (isNaN(inH) || isNaN(inM) || isNaN(outH) || isNaN(outM)) return 0
  let inMin = inH * 60 + inM
  let outMin = outH * 60 + outM
  if (isOvernight || outMin < inMin) {
    outMin += 24 * 60
  }
  const diffMin = outMin - inMin
  return parseFloat((diffMin / 60).toFixed(2))
}

function ModalTimeInput({ value, onChange, placeholder = "09:00 AM", backgroundColor = "#ffffff", field = "inTime" }) {
  const [showPicker, setShowPicker] = useState(false)
  const [tempValue, setTempValue] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [isHovered, setIsHovered] = useState(false)
  const tempRef = useRef('')
  const isEditingRef = useRef(false)
  const skipNextBlurRef = useRef(false)

  useEffect(() => {
    if (!isEditing) {
      const formatted = value ? formatTimeDisplay(value) : ''
      tempRef.current = formatted
      setTempValue(formatted)
    }
  }, [value, isEditing])

  const applyTime24 = (time24) => {
    skipNextBlurRef.current = true
    isEditingRef.current = false
    const formatted = formatTimeDisplay(time24)
    tempRef.current = formatted
    setTempValue(formatted)
    onChange(time24)
    setIsEditing(false)
  }

  const handleKeyDown = (e) => {
    const key = e.key.toLowerCase()
    if (key === 'a' || key === 'p') {
      e.preventDefault()
      const period = key === 'a' ? 'AM' : 'PM'
      const time24 = convertShorthand(tempRef.current || tempValue, period)
      if (time24) {
        applyTime24(time24)
      }
    } else if (key === 'enter') {
      e.preventDefault()
      skipNextBlurRef.current = true
      commitInput()
    }
  }

  const handleChange = (e) => {
    const raw = e.target.value
    skipNextBlurRef.current = false
    isEditingRef.current = true
    tempRef.current = raw
    setTempValue(raw)
    setIsEditing(true)
    const lower = raw.trim().toLowerCase()
    if (e.nativeEvent?.inputType !== 'deleteContentBackward' && (lower.endsWith('a') || lower.endsWith('p'))) {
      const period = lower.endsWith('a') ? 'AM' : 'PM'
      const digitsOnly = lower.replace(/[^\d]/g, '')
      if (digitsOnly) {
        const time24 = convertShorthand(digitsOnly, period)
        if (time24) {
          applyTime24(time24)
        }
      }
    }
  }

  const commitInput = () => {
    const raw = tempRef.current
    isEditingRef.current = false
    setIsEditing(false)
    if (!raw || !raw.trim()) {
      tempRef.current = ''
      setTempValue('')
      onChange('')
      return
    }
    const parsed = parseFlexibleTime(raw)
    if (parsed) {
      const formatted = formatTimeDisplay(parsed)
      tempRef.current = formatted
      setTempValue(formatted)
      onChange(parsed)
      return
    }
    const fallback = value ? formatTimeDisplay(value) : ''
    tempRef.current = fallback
    setTempValue(fallback)
  }

  return (
    <div className="relative flex flex-col w-full">
      <div
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className="relative flex items-center rounded-md border border-gray-200 min-h-[34px] transition-all"
        style={{
          backgroundColor: isHovered && !isEditing ? '#f3f4f6' : backgroundColor
        }}
      >
        <div className="flex-1 flex items-center justify-center min-w-0 py-0.5 cursor-text">
          <input
            type="text"
            value={tempValue}
            onChange={handleChange}
            onFocus={(e) => {
              skipNextBlurRef.current = false
              isEditingRef.current = true
              tempRef.current = value ? formatTimeDisplay(value) : ''
              setIsEditing(true)
              e.target.select()
            }}
            onBlur={() => setTimeout(() => {
              if (skipNextBlurRef.current || !isEditingRef.current) {
                skipNextBlurRef.current = false
                isEditingRef.current = false
                setIsEditing(false)
                return
              }
              commitInput()
            }, 150)}
            onKeyDown={handleKeyDown}
            className="w-full bg-transparent border-none outline-none px-2 text-[13px] font-medium text-center tabular-nums text-gray-800 placeholder-gray-400/40 h-7 cursor-text font-body"
            placeholder={placeholder}
          />
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setShowPicker(!showPicker)
          }}
          className="pr-2 text-gray-400 hover:text-indigo-600 cursor-pointer text-xs shrink-0"
          title="Open attendance time picker"
        >
          🕐
        </button>
      </div>

      {showPicker && (
        <div className="relative z-[1100]">
          <TimePicker
            variant="attendance"
            value={value || (field === 'inTime' ? '09:00' : '18:00')}
            onChange={(time) => {
              onChange(time)
            }}
            onClose={() => setShowPicker(false)}
          />
        </div>
      )}
    </div>
  )
}

export default function AttendanceTab({ defaultSubTab, onSubTabChange, onConfigAllowance, onDirtyChange, enableSubcontractor: enableSubcontractorProp }) {
  const { user } = useAuth()
  const { employees, loading: empLoading } = useEmployees(user?.orgId, false)
  const { fetchByDate, upsertAttendance, deleteByDate, loading: attLoading, fetchRange, deleteIndividualAttendance } = useAttendance(user?.orgId)

  const [enableSubcontractorOrg, setEnableSubcontractorOrg] = useState(true)
  const isSubcontractorEnabled = enableSubcontractorProp !== undefined ? enableSubcontractorProp !== false : enableSubcontractorOrg

  const [activeSubTab, setActiveSubTab] = useState(
    defaultSubTab === 'reports' || defaultSubTab === 'grid' || defaultSubTab === 'monthly-summary' || (defaultSubTab === 'subcontractor-log' && isSubcontractorEnabled)
      ? defaultSubTab
      : 'attendance'
  ) // 'attendance' | 'grid' | 'monthly-summary' | 'subcontractor-log' | 'reports'
  const resolvedSubTab = (!isSubcontractorEnabled && activeSubTab === 'subcontractor-log') ? 'attendance' : activeSubTab

  useEffect(() => {
    if (defaultSubTab && (defaultSubTab === 'reports' || defaultSubTab === 'grid' || defaultSubTab === 'monthly-summary' || defaultSubTab === 'attendance' || (defaultSubTab === 'subcontractor-log' && isSubcontractorEnabled))) {
      setActiveSubTab(defaultSubTab)
    } else if (defaultSubTab === 'subcontractor-log' && !isSubcontractorEnabled) {
      setActiveSubTab('attendance')
    }
  }, [defaultSubTab, isSubcontractorEnabled])

  useEffect(() => {
    if (onSubTabChange) {
      onSubTabChange(resolvedSubTab)
    }
  }, [resolvedSubTab, onSubTabChange])
  const [reportsView, setReportsView] = useState('timeline') // 'timeline' or 'excel'
  const [compactMode, setCompactMode] = useState(false)
  const [selectedDate, setSelectedDate] = useState(formatDateForInput(new Date()))
  const [attendancePolicy, setAttendancePolicy] = useState(() => normalizeAttendancePolicy(DEFAULT_ATTENDANCE_POLICY))
  const [remarksOptions, setRemarksOptions] = useState([])
  const [siteConfig, setSiteConfig] = useState({ regular: [], rare: [] })
  const [enableSiteVisits, setEnableSiteVisits] = useState(true)
  const [remarksLabel, setRemarksLabel] = useState('Site / Remarks')
  const [siteTimingsModalRow, setSiteTimingsModalRow] = useState(null)
  const [siteVisitsDraft, setSiteVisitsDraft] = useState([])
  const [activeModalSite, setActiveModalSite] = useState(null)
  const [siteReportSearch, setSiteReportSearch] = useState('')
  const [selectedSiteReportSite, setSelectedSiteReportSite] = useState(null)

  const handleOpenSiteTimings = (row, initialSite = null) => {
    const sites = (row.remarks || '').split(',').map(s => s.trim()).filter(Boolean)
    const existingVisits = Array.isArray(row.siteVisits) ? row.siteVisits : []
    const draft = sites.map((siteName, i) => {
      const existing = existingVisits.find(v => v.siteName?.trim().toLowerCase() === siteName.trim().toLowerCase())
      if (existing) {
        return {
          ...existing,
          siteName,
          isOvernight: !!existing.isOvernight,
          hours: existing.hours || calcVisitDurationHours(existing.inTime, existing.outTime, existing.isOvernight)
        }
      }
      return {
        siteName,
        inTime: i === 0 ? (row.inTime || '09:00') : '',
        outTime: i === sites.length - 1 ? (row.outTime || '18:00') : '',
        isOvernight: false,
        hours: 0
      }
    })
    setSiteTimingsModalRow(row)
    setSiteVisitsDraft(draft)
    setActiveModalSite(initialSite || sites[0] || null)
  }

  const handleDraftTimeChange = (index, field, value) => {
    setSiteVisitsDraft(prev => prev.map((item, i) => {
      if (i !== index) return item
      const updated = { ...item, [field]: value }
      let isOvernight = updated.isOvernight
      if (updated.inTime && updated.outTime) {
        const [inH, inM] = updated.inTime.split(':').map(Number)
        const [outH, outM] = updated.outTime.split(':').map(Number)
        if (!isNaN(inH) && !isNaN(inM) && !isNaN(outH) && !isNaN(outM)) {
          const inMin = inH * 60 + inM
          const outMin = outH * 60 + outM
          if (outMin < inMin) {
            isOvernight = true
          }
        }
      }
      updated.isOvernight = isOvernight
      updated.hours = calcVisitDurationHours(updated.inTime, updated.outTime, isOvernight)
      return updated
    }))
  }

  const handleToggleOvernight = (index, isOvernight) => {
    setSiteVisitsDraft(prev => prev.map((item, i) => {
      if (i !== index) return item
      const updated = { ...item, isOvernight }
      updated.hours = calcVisitDurationHours(updated.inTime, updated.outTime, isOvernight)
      return updated
    }))
  }

  const handleSaveSiteTimings = () => {
    if (!siteTimingsModalRow) return
    const finalVisits = siteVisitsDraft.map(v => ({
      ...v,
      isOvernight: !!v.isOvernight,
      hours: calcVisitDurationHours(v.inTime, v.outTime, v.isOvernight)
    }))
    updateRow(siteTimingsModalRow.employeeId, 'siteVisits', finalVisits)
    setSiteTimingsModalRow(null)
  }

  const handleAddRemarkOption = async (newOption) => {
    if (!user?.orgId) return
    const trimmed = newOption.trim()
    if (!trimmed) return
    if ((siteConfig.regular || []).includes(trimmed) || (siteConfig.rare || []).includes(trimmed)) return
    
    const updatedRegular = [...(siteConfig.regular || []), trimmed]
    const updatedSiteConfig = { regular: updatedRegular, rare: siteConfig.rare || [] }
    const updatedRemarks = [...new Set([...updatedRegular, ...(siteConfig.rare || [])])]

    // Optimistic update
    setRemarksOptions(updatedRemarks)
    setSiteConfig(updatedSiteConfig)
    
    try {
      await updateDoc(doc(db, 'organisations', user.orgId), {
        remarksOptions: arrayUnion(trimmed),
        siteConfig: updatedSiteConfig
      })
    } catch (err) {
      console.error('Error adding remark option:', err)
      // Rollback optimistic update
      setRemarksOptions(prev => prev.filter(o => o !== trimmed))
      setSiteConfig(prev => ({ ...prev, regular: prev.regular.filter(o => o !== trimmed) }))
    }
  }

  useEffect(() => {
    const fetchOrgSettings = async () => {
      if (!user?.orgId) return
      const snap = await getDoc(doc(db, 'organisations', user.orgId))
      if (snap.exists()) {
        const data = snap.data()
        setAttendancePolicy(normalizeAttendancePolicy(data.attendancePolicy))
        const rawRemarks = Array.isArray(data.remarksOptions) ? data.remarksOptions.filter(Boolean) : []
        const rawSiteConfig = data.siteConfig || {}
        const regular = Array.isArray(rawSiteConfig.regular) ? rawSiteConfig.regular.filter(Boolean) : []
        const rare = Array.isArray(rawSiteConfig.rare) ? rawSiteConfig.rare.filter(Boolean) : []

        // Fallback: if siteConfig has no regular or rare, hydrate regular from remarksOptions
        const finalRegular = regular.length > 0 || rare.length > 0 ? regular : rawRemarks
        const finalRare = rare
        const finalRemarks = [...new Set([...finalRegular, ...finalRare])]

        setRemarksOptions(finalRemarks)
        setSiteConfig({ regular: finalRegular, rare: finalRare })
        setEnableSiteVisits(data.enableSiteVisits !== false)
        setEnableSubcontractorOrg(data.enableSubcontractor !== false)
        setRemarksLabel(data.remarksLabel || 'Site / Remarks')
      }
    }
    fetchOrgSettings()
  }, [user?.orgId])
  
  // Reports Filter States
  const [filterStartDate, setFilterStartDate] = useState(formatDateForInput(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [filterEndDate, setFilterEndDate] = useState(formatDateForInput(new Date()))
  const [filterMonth, setFilterMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })

  const handleMonthChange = (monthStr) => {
    if (!monthStr) return
    const [y, m] = monthStr.split('-').map(Number)
    const lastDay = new Date(y, m, 0).getDate()
    setFilterStartDate(`${monthStr}-01`)
    setFilterEndDate(`${monthStr}-${String(lastDay).padStart(2, '0')}`)
  }
  
  const [filterCategory, setFilterCategory] = useState('')
  const [filterName, setFilterName] = useState('')
  const [reportData, setFilterReportData] = useState([])
  const [reportLoading, setReportLoading] = useState(false)

  const reportDays = useMemo(() => getDateRange(filterStartDate, filterEndDate), [filterStartDate, filterEndDate])

  const reportByEmployee = useMemo(() => {
    const map = new Map()
    reportData.forEach((row, idx) => {
      const key = row.employeeId || row.name || `row-${idx}`
      
      // Filter out hidden employees from reports
      const emp = employees.find(e => e.id === row.employeeId)
      if (emp?.hideInAttendance) return

      if (!map.has(key)) {
        map.set(key, {
          id: row.employeeId || key,
          name: row.name || 'Unknown',
          department: row.department || row.designation || row.role || row.site || 'General',
          regularInTime: emp?.regularInTime || '',
          regularOutTime: emp?.regularOutTime || '',
          rows: {}
        })
      }
      map.get(key).rows[row.date] = row
    })
    return Array.from(map.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  }, [reportData, employees])

  const reportSummaryRows = useMemo(() => {
    return reportByEmployee.map(emp => {
      let present = 0
      let absent = 0
      let late = 0
      let totalMinutes = 0
      reportDays.forEach(day => {
        const row = emp.rows[day]
        if (!row) return
        const status = classifyAttendanceRow(row, emp)
        if (status === 'absent') absent += 1
        else present += 1
        if (status === 'late') late += 1
        totalMinutes += calcWorkMinutes(row)
      })
      const totalCount = present + absent
      const attendancePct = totalCount ? Math.round((present / totalCount) * 1000) / 10 : 0
      return {
        id: emp.id,
        name: emp.name,
        department: emp.department,
        present,
        absent,
        late,
        totalHours: totalMinutes ? `${(totalMinutes / 60).toFixed(1)}h` : '0h',
        attendancePct
      }
    })
  }, [reportByEmployee, reportDays])

  const reportTotals = useMemo(() => {
    const todayRows = reportData.filter(r => r.date === filterEndDate)
    const presentToday = todayRows.filter(r => (r.status || '').toLowerCase() !== 'absent').length
    const absentToday = todayRows.filter(r => (r.status || '').toLowerCase() === 'absent').length
    const totalMinutes = todayRows.reduce((sum, row) => sum + calcWorkMinutes(row), 0)
    const avgWorkingHours = todayRows.length ? (totalMinutes / 60 / todayRows.length) : 0
    return {
      totalEmployees: reportByEmployee.length,
      presentToday,
      absentToday,
      avgWorkingHours
    }
  }, [reportByEmployee.length, reportData, filterEndDate])

  const sortedReportRows = useMemo(() => {
    return [...reportData].sort((a, b) => {
      const dateCompare = (b.date || '').localeCompare(a.date || '')
      if (dateCompare !== 0) return dateCompare
      return (a.name || '').localeCompare(b.name || '')
    })
  }, [reportData])

  const siteReportData = useMemo(() => {
    if (!reportData || reportData.length === 0) {
      return { sites: [], detailedLogs: [], totals: { totalSites: 0, totalVisits: 0, totalHours: 0, topSite: '—' } }
    }

    const siteMap = new Map()
    const detailedLogs = []

    reportData.forEach(row => {
      if (row.isAbsent) return

      const remarksSites = (row.remarks || '').split(',').map(s => s.trim()).filter(Boolean)
      const explicitVisits = Array.isArray(row.siteVisits) ? row.siteVisits.filter(v => v.siteName) : []

      if (explicitVisits.length > 0) {
        explicitVisits.forEach(visit => {
          const siteName = visit.siteName.trim()
          if (!siteName) return
          const hours = typeof visit.hours === 'number' && visit.hours > 0
            ? visit.hours
            : calcVisitDurationHours(visit.inTime, visit.outTime, visit.isOvernight)

          detailedLogs.push({
            id: `${row.id || row.date}_${row.employeeId}_${siteName}`,
            date: row.date || row.inDate,
            employeeId: row.employeeId,
            employeeName: row.name || 'Unknown',
            siteName,
            inTime: visit.inTime || '',
            outTime: visit.outTime || '',
            hours,
            status: row.status || 'Present'
          })

          if (!siteMap.has(siteName)) {
            siteMap.set(siteName, {
              siteName,
              totalVisits: 0,
              totalHours: 0,
              employees: new Set(),
              lastVisited: row.date || row.inDate
            })
          }
          const entry = siteMap.get(siteName)
          entry.totalVisits += 1
          entry.totalHours += hours
          if (row.employeeId) entry.employees.add(row.employeeId)
          if ((row.date || row.inDate) > entry.lastVisited) {
            entry.lastVisited = row.date || row.inDate
          }
        })
      } else if (remarksSites.length > 0) {
        // Fallback for older records or single-site rows with no explicit siteVisits
        const rowTotalHours = calcVisitDurationHours(row.inTime, row.outTime)
        const hoursPerSite = remarksSites.length > 0 ? parseFloat((rowTotalHours / remarksSites.length).toFixed(2)) : 0

        remarksSites.forEach(siteName => {
          detailedLogs.push({
            id: `${row.id || row.date}_${row.employeeId}_${siteName}`,
            date: row.date || row.inDate,
            employeeId: row.employeeId,
            employeeName: row.name || 'Unknown',
            siteName,
            inTime: row.inTime || '',
            outTime: row.outTime || '',
            hours: hoursPerSite,
            status: row.status || 'Present'
          })

          if (!siteMap.has(siteName)) {
            siteMap.set(siteName, {
              siteName,
              totalVisits: 0,
              totalHours: 0,
              employees: new Set(),
              lastVisited: row.date || row.inDate
            })
          }
          const entry = siteMap.get(siteName)
          entry.totalVisits += 1
          entry.totalHours += hoursPerSite
          if (row.employeeId) entry.employees.add(row.employeeId)
          if ((row.date || row.inDate) > entry.lastVisited) {
            entry.lastVisited = row.date || row.inDate
          }
        })
      }
    })

    const sites = Array.from(siteMap.values()).map(s => ({
      ...s,
      uniqueEmployeesCount: s.employees.size,
      avgHours: s.totalVisits > 0 ? parseFloat((s.totalHours / s.totalVisits).toFixed(2)) : 0,
      isRare: (siteConfig?.rare || []).includes(s.siteName)
    })).sort((a, b) => b.totalVisits - a.totalVisits)

    const totalSites = sites.length
    const totalVisits = sites.reduce((sum, s) => sum + s.totalVisits, 0)
    const totalHours = sites.reduce((sum, s) => sum + s.totalHours, 0)
    const topSite = sites[0]?.siteName || '—'

    detailedLogs.sort((a, b) => (b.date || '').localeCompare(a.date || ''))

    return {
      sites,
      detailedLogs,
      totals: {
        totalSites,
        totalVisits,
        totalHours: parseFloat(totalHours.toFixed(1)),
        topSite
      }
    }
  }, [reportData, siteConfig])

  const buildSiteReportPdf = () => {
      const doc = new jsPDF()
      doc.setFontSize(16)
      doc.text(user?.orgName || 'Organization', 14, 15)
      doc.setFontSize(12)
      doc.text(`${remarksLabel || 'Site & Field Visit'} Report`, 14, 23)
      doc.setFontSize(9)
      doc.setTextColor(100)
      doc.text(`Period: ${filterStartDate} to ${filterEndDate} | Generated: ${new Date().toLocaleDateString()}`, 14, 29)

      const filteredSites = selectedSiteReportSite
        ? siteReportData.sites.filter(s => s.siteName === selectedSiteReportSite)
        : siteReportData.sites
      const summaryTableRows = filteredSites.map(s => [
        s.siteName,
        s.isRare ? 'Completed / Rare' : 'Regular',
        String(s.totalVisits),
        String(s.uniqueEmployeesCount),
        `${s.totalHours.toFixed(1)} hrs`,
        `${s.avgHours.toFixed(1)} hrs`
      ])

      autoTable(doc, {
        startY: 34,
        head: [['Site Name', 'Status', 'Visits', 'Employees', 'Total Hours', 'Avg Hours/Visit']],
        body: summaryTableRows,
        theme: 'grid',
        headStyles: { fillColor: [79, 70, 229] },
        styles: { fontSize: 8 }
      })

      const filteredLogs = selectedSiteReportSite
        ? siteReportData.detailedLogs.filter(l => l.siteName === selectedSiteReportSite)
        : siteReportData.detailedLogs

      const logsRows = filteredLogs.slice(0, 150).map(l => [
        l.date,
        l.employeeName,
        l.siteName,
        l.inTime || '—',
        l.outTime || '—',
        `${l.hours.toFixed(1)} hrs`
      ])

      if (logsRows.length > 0) {
        const nextY = (doc.lastAutoTable?.finalY || 34) + 10
        doc.setFontSize(11)
        doc.setTextColor(30)
        doc.text(selectedSiteReportSite ? `Logs for: ${selectedSiteReportSite}` : 'Detailed Visit Logs', 14, nextY)
        autoTable(doc, {
          startY: nextY + 4,
          head: [['Date', 'Employee', 'Site', 'In Time', 'Out Time', 'Hours']],
          body: logsRows,
          theme: 'striped',
          headStyles: { fillColor: [55, 65, 81] },
          styles: { fontSize: 7 }
        })
      }

      const fileName = sanitizeShareFileName(`Site_Visit_Report_${filterStartDate}_to_${filterEndDate}.pdf`, 'site-visit-report.pdf')
      return { doc, fileName, filteredSites, filteredLogs, detailCount: logsRows.length }
  }

  const handleExportSitePDF = () => {
    try {
      const { doc, fileName } = buildSiteReportPdf()
      doc.save(fileName)
    } catch (err) {
      console.error('Error exporting site PDF:', err)
      alert('Failed to generate PDF: ' + err.message)
    }
  }

  const buildSiteReportShareFile = () => {
    const { doc, fileName } = buildSiteReportPdf()
    return new File([doc.output('blob')], fileName, { type: 'application/pdf' })
  }

  const filteredShareSites = selectedSiteReportSite
    ? siteReportData.sites.filter(site => site.siteName === selectedSiteReportSite)
    : siteReportData.sites
  const filteredShareLogs = selectedSiteReportSite
    ? siteReportData.detailedLogs.filter(log => log.siteName === selectedSiteReportSite)
    : siteReportData.detailedLogs
  const shareSiteCount = filteredShareSites.length
  const shareVisitCount = filteredShareSites.reduce((sum, site) => sum + site.totalVisits, 0)
  const shareTotalHours = filteredShareSites.reduce((sum, site) => sum + site.totalHours, 0)
  const shareDetailCount = Math.min(filteredShareLogs.length, 150)
  const shareContentRevision = fingerprintReportContent([
    filteredShareSites.map(site => [site.siteName, site.isRare, site.totalVisits, site.uniqueEmployeesCount, site.totalHours, site.avgHours]),
    filteredShareLogs.slice(0, 150).map(log => [log.date, log.employeeName, log.siteName, log.inTime, log.outTime, log.hours]),
  ])

  useEffect(() => {
    if (activeSubTab === 'reports' && reportData.length === 0 && !reportLoading) {
      handleFilterSubmit()
    }
  }, [activeSubTab])

  const [rows, setRows] = useState([])
  const [hasGenerated, setHasGenerated] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [orgData, setOrgData] = useState(null)
  const [existingRecords, setExistingRecords] = useState([])
  const [openMenuEmpId, setOpenMenuEmpId] = useState(null)
  const [statusModalTarget, setStatusModalTarget] = useState(null)
  const [modalReason, setModalReason] = useState('')
  const [modalRemarks, setModalRemarks] = useState('')
  const statusMenuRef = useRef(null)

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target)) {
        setOpenMenuEmpId(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Dirty tracking: warn user when leaving with unsaved attendance edits
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    if (!dirty) return
    const handler = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  // Allowance support: rule-based allowance claims raised from the attendance sheet
  const { categories: allowanceCategories } = useAllowanceCategories(user?.orgId)
  const { claims: allowanceClaims, upsertClaimsForAttendance, fetchClaims: fetchAllowanceClaims } = useAllowanceClaims(user?.orgId)
  // Per-employee map of selected category ids for the current date: { [employeeId]: [categoryId, ...] }
  const [allowanceSelections, setAllowanceSelections] = useState({})

  const toggleAllowance = (employeeId, categoryId) => {
    if (isFutureDate(selectedDate)) return
    setDirty(true)
    setAllowanceSelections(prev => {
      const current = prev[employeeId] || []
      const next = current.includes(categoryId)
        ? current.filter(id => id !== categoryId)
        : [...current, categoryId]
      return { ...prev, [employeeId]: next }
    })
  }

  // Initialize with 5 empty placeholder rows
  useEffect(() => {
    if (activeSubTab === 'attendance' && rows.length === 0 && !hasGenerated) {
      const emptyRows = Array(5).fill(null).map((_, idx) => ({
        employeeId: '',
        name: '',
        date: selectedDate,
        inDate: selectedDate,
        inTime: '',
        outDate: selectedDate,
        outTime: '',
        otHours: '00:00',
        remarks: '',
        isAbsent: false,
        sundayWorked: false,
        sundayHoliday: false,
        shiftType: 'Day',
        status: 'Present',
        isPlaceholder: true,
        isNew: true,
        minDailyHours: 8,
        id: `placeholder-${idx}`
      }))
      setRows(emptyRows)
    }
  }, [activeSubTab, selectedDate, hasGenerated])

  const [showWarning, setShowWarning] = useState(false)
  const [showResetWarning, setShowResetWarning] = useState(false)
  const [showBulkOtModal, setShowBulkOtModal] = useState(false)
  const [bulkOtAction, setBulkOtAction] = useState('reset') // 'reset' | 'custom' | 'recalc'
  const [bulkOtValue, setBulkOtValue] = useState('00:00')
  const [bulkOtScope, setBulkOtScope] = useState('all') // 'all' | 'selected'
  const [bulkOtEmpIds, setBulkOtEmpIds] = useState([])
  const [leaveOverrideTarget, setLeaveOverrideTarget] = useState(null)
  const [leaveOverrideReason, setLeaveOverrideReason] = useState('')
  const [pendingRemoval, setPendingRemoval] = useState(null)
  const removalTimerRef = useRef(null)
  const [copyData, setCopyData] = useState(null)
  const [showCopyModal, setShowCopyModal] = useState(false)
  const [activeCopyEmpId, setActiveCopyEmpId] = useState(null);
  const [remarksCopyData, setRemarksCopyData] = useState(null)
  const [showRemarksCopyModal, setShowRemarksCopyModal] = useState(false)
  const [activeRemarksCopyEmpId, setActiveRemarksCopyEmpId] = useState(null)
  const [selectedRemarksEmps, setSelectedRemarksEmps] = useState([])
  // Dedicated mobile copy modal state (kept separate so hidden desktop dropdown listeners never interfere)
  const [mobileTimeCopyEmpId, setMobileTimeCopyEmpId] = useState(null)
  const [mobileTimeCopyData, setMobileTimeCopyData] = useState(null)
  const [mobileTimeCopyConfig, setMobileTimeCopyConfig] = useState({ inTime: true, outTime: true })
  const [mobileSelectedTimeEmps, setMobileSelectedTimeEmps] = useState([])
  const [mobileRemarksCopyEmpId, setMobileRemarksCopyEmpId] = useState(null)
  const [mobileRemarksCopyData, setMobileRemarksCopyData] = useState(null)
  const [mobileSelectedRemarksEmps, setMobileSelectedRemarksEmps] = useState([])
  const [statusResetConfirm, setStatusResetConfirm] = useState(null)
  const [dailyCoverageByEmployee, setDailyCoverageByEmployee] = useState({})

  useEffect(() => () => {
    if (removalTimerRef.current) clearTimeout(removalTimerRef.current)
  }, [])
  const [rowOrder, setRowOrder] = useState([])

  const [copyConfig, setCopyConfig] = useState({ inTime: false, outTime: true })
  const [selectedEmps, setSelectedEmps] = useState([])
  const [showInTimePicker, setShowInTimePicker] = useState(null)
  const [showOutTimePicker, setShowOutTimePicker] = useState(null)
  const inTimeCellRef = useRef(null)
  const outTimeCellRef = useRef(null)
  const [validationErrors, setValidationErrors] = useState({})

  const isLeaveProtected = (row) => row?.leaveCoverage?.state === 'active'
  const canOverrideApprovedLeave = ['admin', 'hr'].includes(String(user?.role || '').toLowerCase())

  const [fixingHistory, setFixingHistory] = useState(false)

  const handleFixHistory = async () => {
    if (!user?.orgId || !reportData.length) return
    if (!window.confirm("This will mark all records before an employee's joining date OR after their inactive date as 'Absent' in the CURRENT report range. Continue?")) return
    
    const normalizeDate = (dateStr) => {
      if (!dateStr || dateStr === '-') return null;
      // If already YYYY-MM-DD
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
      
      const parts = dateStr.split(/[-/]/);
      if (parts.length === 3) {
        let y, m, d;
        if (parts[0].length === 4) {
          // YYYY-MM-DD or YYYY-M-D
          y = parts[0]; m = parts[1]; d = parts[2];
        } else {
          // DD-MM-YYYY or D-M-YYYY
          d = parts[0]; m = parts[1]; y = parts[2];
        }
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      }
      
      try {
        const date = new Date(dateStr);
        if (!isNaN(date.getTime())) {
          return date.toISOString().split('T')[0];
        }
      } catch (e) {}
      
      return null;
    };

    setFixingHistory(true)
    try {
      const { upsertAttendance, deleteIndividualAttendance } = useAttendance(user.orgId)
      const updates = []
      const deletes = []

      for (const row of reportData) {
        const emp = employees.find(e => e.id === row.employeeId)
        if (emp) {
          const normalizedRowDate = normalizeDate(row.date)
          const normalizedJoined = normalizeDate(emp.joinedDate)
          const normalizedInactive = normalizeDate(emp.inactiveFrom)
          
          const isBeforeJoined = normalizedJoined && normalizedRowDate < normalizedJoined
          const isAfterInactive = !isEmployeeActiveStatus(emp.status) && normalizedInactive && normalizedRowDate > normalizedInactive
          
          const shouldBeAbsent = isBeforeJoined || isAfterInactive
          
          if (shouldBeAbsent && row.status !== 'Absent') {
            updates.push({
              ...row,
              status: 'Absent',
              isAbsent: true,
              inTime: '',
              outTime: '',
              otHours: '00:00',
              checkIn: null,
              checkOut: null
            });
          } else if (!shouldBeAbsent && row.status === 'Absent') {
            // This record shouldn't be absent based on current joining/inactive dates.
            if (row.inTime || row.checkIn) {
              // If there's time data, just restore the status to Present
              updates.push({
                ...row,
                status: 'Present',
                isAbsent: false
              });
            } else {
              // If there's NO time data, this was likely created by the bug.
              // We should delete it to "undo" the mistake.
              deletes.push({ date: row.date, employeeId: row.employeeId });
            }
          }
        }
      }
      
      if (updates.length > 0) {
        await upsertAttendance(updates)
      }
      
      if (deletes.length > 0) {
        const deleteBatch = deletes.map(d => deleteIndividualAttendance(d.date, d.employeeId))
        await Promise.all(deleteBatch)
      }

      // Log activity for tracking who made the change
      if (updates.length > 0 || deletes.length > 0) {
        const affectedEmployees = new Set([
          ...updates.map(u => u.employeeId),
          ...deletes.map(d => d.employeeId)
        ])
        
        await logActivity(user.orgId, user, {
          module: 'Attendance',
          action: 'Fix Joining History',
          detail: `Fixed ${updates.length} records and cleaned up ${deletes.length} mistaken absences for ${affectedEmployees.size} employee(s). Updates: ${updates.length} marked as Absent/Restored, Deletes: ${deletes.length} removed.`,
          affectedEmployees: Array.from(affectedEmployees),
          updatesCount: updates.length,
          deletesCount: deletes.length,
          dateRange: { from: reportData[0]?.date, to: reportData[reportData.length - 1]?.date }
        })
        
        alert(`Successfully fixed ${updates.length} records and cleaned up ${deletes.length} mistaken absences.`)
        handleFilterSubmit()
      } else {
        alert("No records found that need fixing in the current report range.")
      }
    } catch (err) {
      console.error('Error fixing history:', err)
      alert("Error fixing history: " + err.message)
    } finally {
      setFixingHistory(false)
    }
  }

  const handleFixFutureAbsences = async () => {
    if (!user?.orgId) return
    if (!window.confirm("This will remove auto-created 'Absent' records for FUTURE dates (after today) for employees who are currently Active. Continue?")) return

    setFixingHistory(true)
    try {
      const today = new Date()
      const end = new Date()
      end.setDate(end.getDate() + 90)
      const from = formatDateForInput(today)
      const to = formatDateForInput(end)
      const future = await fetchRange(from, to)

      const updates = []
      const deletes = []
      for (const row of future) {
        const emp = employees.find(e => e.id === row.employeeId)
        if (!emp || !isEmployeeActiveStatus(emp.status)) continue
        if (row.status === 'Absent' || row.isAbsent) {
          if (row.inTime || row.checkIn) {
            updates.push({ ...row, status: 'Present', isAbsent: false })
          } else {
            deletes.push({ date: row.date, employeeId: row.employeeId })
          }
        }
      }

      if (updates.length > 0) {
        await upsertAttendance(updates)
      }
      if (deletes.length > 0) {
        await Promise.all(deletes.map(d => deleteIndividualAttendance(d.date, d.employeeId)))
      }

      if (updates.length > 0 || deletes.length > 0) {
        const affectedEmployees = [...new Set([
          ...updates.map(u => u.employeeId),
          ...deletes.map(d => d.employeeId)
        ])]

        await logActivity(user.orgId, user, {
          module: 'Attendance',
          action: 'Fix Future Absences',
          detail: `Restored ${updates.length} and removed ${deletes.length} future absences for ${affectedEmployees.length} active employee(s).`,
          affectedEmployees,
          updatesCount: updates.length,
          deletesCount: deletes.length,
          dateRange: { from, to }
        })

        alert(`Successfully restored ${updates.length} records and removed ${deletes.length} future absences.`)
        handleFilterSubmit()
      } else {
        alert("No future 'Absent' records found for currently-active employees.")
      }
    } catch (err) {
      console.error('Error fixing future absences:', err)
      alert("Error fixing future absences: " + err.message)
    } finally {
      setFixingHistory(false)
    }
  }

  const handleFilterSubmit = async () => {
    setReportLoading(true)
    try {
      const data = await fetchRange(filterStartDate, filterEndDate)
      let filtered = data
      if (filterCategory) {
        filtered = filtered.filter(r => r.remarks?.toLowerCase().includes(filterCategory.toLowerCase()))
      }
      if (filterName) {
        filtered = filtered.filter(r => r.name?.toLowerCase().includes(filterName.toLowerCase()))
      }
      setFilterReportData(filtered)
    } catch (error) {
      console.error('Filter error:', error)
    } finally {
      setReportLoading(false)
    }
  }

  const sortedEmployees = useMemo(() => {
    const [y, m] = selectedDate.split('-').map(Number)
    const selectedMonth = `${y}-${String(m).padStart(2, '0')}`
    
    const active = employees.filter(e => {
      if (e.hideInAttendance) return false
      
      // Basic check: is the employee status 'Active' or 'Rejoined'?
      if (isEmployeeActiveStatus(e.status)) return true
      
      // If employee is Inactive, check if they became inactive in the selected month
      // or if they were active at any point during this month.
      if (e.status === 'Inactive' && e.inactiveFrom) {
        return e.inactiveFrom.startsWith(selectedMonth) || e.inactiveFrom > selectedMonth
      }
      
      return false
    })

    if (!Array.isArray(rowOrder) || !rowOrder.length) return active
    return [...active].sort((a, b) => {
      const idxA = rowOrder.indexOf(a.id)
      const idxB = rowOrder.indexOf(b.id)
      if (idxA === -1 && idxB === -1) return 0
      if (idxA === -1) return 1
      if (idxB === -1) return -1
      return idxA - idxB
    })
  }, [employees, rowOrder, selectedDate])

  const activeEmployees = useMemo(() => sortedEmployees, [sortedEmployees])
  const copyTargetEmployees = useMemo(() => {
    const rowEmps = rows.filter(r => r.employeeId && !r.isPlaceholder).map(r => ({ id: r.employeeId, name: r.name }))
    if (rowEmps.length > 0) return rowEmps
    return activeEmployees.map(e => ({ id: e.id, name: e.name }))
  }, [rows, activeEmployees])
  const isSunday = new Date(selectedDate).getDay() === 0
  const isDayShift = orgData?.shiftStrategy === 'Day'
  
  // Check if selected date is a configured holiday from settings
  const configuredHolidays = useMemo(() => {
    const holidayList = Array.isArray(orgData?.holidays) ? orgData.holidays : []
    return new Set(
      holidayList
        .map(h => (typeof h?.date === 'string' ? h.date : ''))
        .filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date))
    )
  }, [orgData?.holidays])
  const isConfiguredHoliday = configuredHolidays.has(selectedDate) && !isSunday
  const dayTypeLabel = isSunday ? 'Sunday' : isConfiguredHoliday ? 'Holiday' : ''

  const isHolidayDate = (date) => {
    const d = new Date(date)
    const day = d.getDay()
    const dateStr = formatDateForInput(d)
    if (day === 0 && orgData?.sundayType && orgData.sundayType !== 'working') return true
    if (configuredHolidays.has(dateStr)) return true
    if (day === 6 && orgData?.saturdayType && orgData.saturdayType !== 'working') return true
    return false
  }

  const todayDateStr = formatDateForInput(new Date())

  const isFutureDate = (date) => {
    if (!date) return false
    const dateStr = formatDateForInput(date)
    return Boolean(dateStr && dateStr > todayDateStr)
  }

  const isSelectedFutureDate = isFutureDate(selectedDate)

  useEffect(() => {
    if (!user?.orgId || !selectedDate) return
    getDoc(doc(db, 'organisations', user.orgId)).then(snap => {
      if (snap.exists()) {
        const data = snap.data()
        setOrgData(data)
        if (data.employeeRowOrder) {
          setRowOrder(data.employeeRowOrder)
        }
        if (data.remarksLabel) {
          setRemarksLabel(data.remarksLabel)
        }
      }
    })
  }, [user?.orgId])

  useEffect(() => {
    if (!user?.orgId || !selectedDate) return
    Promise.all([
      fetchByDate(selectedDate),
      getDocs(query(leaveCoverageCol(user.orgId), where('date', '==', selectedDate))).catch(err => {
        console.warn('Failed to fetch leave coverage:', err)
        return { docs: [] }
      }),
      getDocs(query(
        collection(db, 'organisations', user.orgId, 'requests'),
        where('type', '==', 'Leave'),
        where('status', '==', 'Approved')
      )).catch(err => {
        console.warn('Failed to fetch approved requests:', err)
        return { docs: [] }
      }),
    ]).then(([records, coverageSnapshot, approvedRequestsSnap]) => {
      const coverageByEmployee = coverageSnapshot.docs.reduce((result, coverageDoc) => {
        const coverage = coverageDoc.data()
        if (coverage?.state === 'active' && coverage.employeeId) result[coverage.employeeId] = { id: coverageDoc.id, ...coverage }
        return result
      }, {})

      // Also ensure any approved leave in 'requests' collection covering selectedDate is recognized
      approvedRequestsSnap.docs.forEach(docSnap => {
        const req = docSnap.data()
        if (req.employeeId && req.fromDate) {
          const from = req.fromDate
          const to = req.toDate || req.fromDate
          if (selectedDate >= from && selectedDate <= to) {
            if (!coverageByEmployee[req.employeeId]) {
              coverageByEmployee[req.employeeId] = {
                id: docSnap.id,
                employeeId: req.employeeId,
                date: selectedDate,
                requestId: docSnap.id,
                leaveType: req.leaveType || 'Leave',
                classification: 'paid_leave',
                state: 'active',
                source: 'approved_request',
              }
            }
          }
        }
      })

      setDailyCoverageByEmployee(coverageByEmployee)
      setExistingRecords(records)
      if (records.length > 0 || Object.keys(coverageByEmployee).length > 0) {
        // Enrich existing records with current employee data (e.g., minDailyHours)
        const enrichedRecords = records.map(record => {
          const emp = employees.find(e => e.id === record.employeeId)
          const baseDate = record.inDate || record.date || selectedDate
          const shiftType = record.shiftType || emp?.shiftType || 'Day'
          const isOvernight = shiftType === 'Night' || shiftType === 'DN'
          const coverage = coverageByEmployee[record.employeeId] || null
          const isCoveredByLeave = coverage?.state === 'active'
          const hasWorkingPunch = Boolean(
            (record.inTime && record.inTime !== 'Absent' && record.inTime !== '-') ||
            (record.outTime && record.outTime !== 'Absent' && record.outTime !== '-')
          )

          return {
            ...record,
            inDate: record.inDate || baseDate,
            date: record.date || baseDate,
            shiftType,
            outDate: isOvernight ? (record.outDate || getNextDateStr(baseDate)) : (record.inDate || baseDate),
            minDailyHours: record.minDailyHours || emp?.minDailyHours || 8,
            leaveCoverage: coverage,
            isAbsent: isCoveredByLeave && !hasWorkingPunch ? true : record.isAbsent,
            isOnLeave: isCoveredByLeave || record.isOnLeave,
            status: isCoveredByLeave && !hasWorkingPunch ? 'Absent' : record.status,
            remarks: isCoveredByLeave && !hasWorkingPunch && (!record.remarks || record.remarks === emp?.site)
              ? (coverage.leaveType ? `${coverage.leaveType} Leave` : 'On Leave')
              : record.remarks,
          }
        })

        const leaveOnlyRows = Object.values(coverageByEmployee)
          .filter((coverage) => !records.some((record) => record.employeeId === coverage.employeeId))
          .map((coverage) => {
            const employee = employees.find((item) => item.id === coverage.employeeId)
            return {
              employeeId: coverage.employeeId,
              name: employee?.name || coverage.employeeName || 'Employee',
              date: selectedDate,
              inDate: selectedDate,
              outDate: selectedDate,
              inTime: '',
              outTime: '',
              otHours: '00:00',
              remarks: coverage.leaveType ? `${coverage.leaveType} Leave` : 'On Leave',
              isAbsent: true,
              isOnLeave: true,
              sundayWorked: false,
              sundayHoliday: false,
              shiftType: employee?.shiftType || 'Day',
              status: 'Absent',
              minDailyHours: employee?.minDailyHours || 8,
              leaveCoverage: coverage,
              isNew: true,
            }
          })

        const sortedRecords = [...enrichedRecords, ...leaveOnlyRows].sort((a, b) => {
          if (!a || !b) return 0
          if (!Array.isArray(rowOrder) || !rowOrder.length) return String(a.name || '').localeCompare(String(b.name || ''))
          const idxA = rowOrder.indexOf(a.employeeId)
          const idxB = rowOrder.indexOf(b.employeeId)
          if (idxA === -1 && idxB === -1) return String(a.name || '').localeCompare(String(b.name || ''))
          if (idxA === -1) return 1
          if (idxB === -1) return -1
          return idxA - idxB
        })
        setRows(sortedRecords)
      } else {
        setRows([])
      }
      setDirty(false)
    })
  }, [user?.orgId, selectedDate, rowOrder])

  // Pre-populate allowance selections from existing claims for the selected date,
  // and clear selections whenever the date changes.
  useEffect(() => {
    setAllowanceSelections({})
    if (!user?.orgId) return
    const dateClaims = (allowanceClaims || []).filter(c => c.date === selectedDate && c.status !== 'Rejected')
    const map = {}
    dateClaims.forEach(c => {
      if (!map[c.employeeId]) map[c.employeeId] = []
      if (!map[c.employeeId].includes(c.categoryId)) map[c.employeeId].push(c.categoryId)
    })
    setAllowanceSelections(map)
  }, [user?.orgId, selectedDate, allowanceClaims])

  // Effect to ensure Inter font
  useEffect(() => {
    document.body.style.fontFamily = "'Inter', sans-serif"
  }, [])

  if (empLoading || attLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-64">
        <Spinner size="lg" />
        <p className="mt-4 text-gray-500 font-medium">Loading attendance data...</p>
      </div>
    )
  }

  const handleGenerate = () => {
    if (isFutureDate(selectedDate)) {
      alert('Attendance cannot be generated for future dates.')
      return
    }
    if (!activeEmployees.length) return
    
    // Create a map of existing records for easy lookup
    const existingMap = new Map(existingRecords.map(r => [r.employeeId, r]))
    
    // Map through ALL active employees to ensure everyone is included
    const mergedRows = activeEmployees.map(emp => {
      const coverage = dailyCoverageByEmployee[emp.id] || null
      const isCoveredByLeave = coverage?.state === 'active'

      // If we have an existing record, use it (enriched with latest emp data)
      if (existingMap.has(emp.id)) {
        const record = existingMap.get(emp.id)
        const baseDate = record.inDate || record.date || selectedDate
        const shiftType = record.shiftType || emp?.shiftType || 'Day'
        const isOvernight = shiftType === 'Night' || shiftType === 'DN'
        const hasWorkingPunch = Boolean(
          (record.inTime && record.inTime !== 'Absent' && record.inTime !== '-') ||
          (record.outTime && record.outTime !== 'Absent' && record.outTime !== '-')
        )
        return {
          ...record,
          inDate: record.inDate || baseDate,
          date: record.date || baseDate,
          shiftType,
          outDate: isOvernight ? (record.outDate || getNextDateStr(baseDate)) : (record.inDate || baseDate),
          minDailyHours: record.minDailyHours || emp?.minDailyHours || 8,
          leaveCoverage: coverage || record.leaveCoverage || null,
          isAbsent: isCoveredByLeave && !hasWorkingPunch ? true : record.isAbsent,
          isOnLeave: isCoveredByLeave || record.isOnLeave,
          status: isCoveredByLeave && !hasWorkingPunch ? 'Absent' : record.status,
          remarks: isCoveredByLeave && !hasWorkingPunch && (!record.remarks || record.remarks === emp?.site)
            ? (coverage.leaveType ? `${coverage.leaveType} Leave` : 'On Leave')
            : record.remarks,
        }
      }
      
      // Otherwise, generate a fresh row for this active employee
      const isBeforeJoined = emp.joinedDate && selectedDate < emp.joinedDate;
      const isAfterInactive = !isEmployeeActiveStatus(emp.status) && emp.inactiveFrom && selectedDate > emp.inactiveFrom;
      const isAbsentState = isCoveredByLeave || isBeforeJoined || isAfterInactive;

      return {
        employeeId: emp.id,
        name: emp.name,
        date: selectedDate,
        inDate: selectedDate,
        inTime: '',
        outDate: selectedDate,
        outTime: '',
        otHours: '00:00',
        remarks: isCoveredByLeave ? (coverage.leaveType ? `${coverage.leaveType} Leave` : 'On Leave') : (emp.site || ''),
        isAbsent: isAbsentState,
        isOnLeave: isCoveredByLeave,
        sundayWorked: false,
        sundayHoliday: false,
        shiftType: emp.shiftType || 'Day',
        status: isAbsentState ? 'Absent' : 'Present',
        minDailyHours: emp.minDailyHours || 8,
        leaveCoverage: coverage,
        isNew: true // Mark as new so it can be saved
      };
    })

    // Sort the merged result
    const sortedRows = [...mergedRows].sort((a, b) => {
      if (!a || !b) return 0
      const idA = a.employeeId || ''
      const idB = b.employeeId || ''
      if (!Array.isArray(rowOrder) || !rowOrder.length) return String(a.name || '').localeCompare(String(b.name || ''))
      const idxA = rowOrder.indexOf(idA)
      const idxB = rowOrder.indexOf(idB)
      if (idxA === -1 && idxB === -1) return String(a.name || '').localeCompare(String(b.name || ''))
      if (idxA === -1) return 1
      if (idxB === -1) return -1
      return idxA - idxB
    })

    setRows(sortedRows)
    setHasGenerated(true)
  }

  const handleAddRow = () => {
    if (isFutureDate(selectedDate)) {
      alert('Attendance cannot be created for future dates.')
      return
    }
    const newRow = {
      employeeId: '',
      name: '',
      date: selectedDate,
      inDate: selectedDate,
      inTime: '',
      outDate: selectedDate,
      outTime: '',
      otHours: '00:00',
      remarks: '',
      isAbsent: false,
      sundayWorked: false,
      sundayHoliday: false,
      shiftType: 'Day',
      status: 'Present',
      isNew: true,
      minDailyHours: 8
    }
    setRows(prev => [...prev, newRow])
  }

  const handleClearRow = (empId) => {
    const rowIndex = rows.findIndex(row => row.employeeId === empId)
    const removedRow = rowIndex >= 0 ? rows[rowIndex] : null
    if (!removedRow) return
    if (isLeaveProtected(removedRow) && !removedRow.leaveOverride?.confirmed) {
      setLeaveOverrideTarget(removedRow)
      setLeaveOverrideReason('')
      return
    }
    if (removalTimerRef.current) clearTimeout(removalTimerRef.current)
    setDirty(true)
    setRows(prev => prev.filter(row => row.employeeId !== empId))
    setPendingRemoval({ row: removedRow, index: rowIndex })
    removalTimerRef.current = setTimeout(() => setPendingRemoval(null), 5000)
  }

  const handleUndoClearRow = () => {
    if (!pendingRemoval) return
    if (removalTimerRef.current) clearTimeout(removalTimerRef.current)
    setRows(prev => {
      const restoreIndex = Math.min(pendingRemoval.index, prev.length)
      const nextRows = [...prev]
      nextRows.splice(restoreIndex, 0, pendingRemoval.row)
      return nextRows
    })
    setPendingRemoval(null)
  }

  const handleEmployeeSelect = (rowIndex, empId) => {
    if (isFutureDate(selectedDate)) {
      alert('Attendance cannot be entered for future dates.')
      return
    }
    const emp = employees.find(e => e.id === empId)
    if (!emp) return
    setRows(prev => prev.map((r, idx) => {
      if (idx !== rowIndex) return r
      const baseDate = r.inDate || r.date || selectedDate
      const shiftType = emp.shiftType || 'Day'
      const isOvernight = shiftType === 'Night' || shiftType === 'DN'
      return {
        ...r,
        employeeId: emp.id,
        name: emp.name,
        date: baseDate,
        inDate: baseDate,
        inTime: '',
        outDate: isOvernight ? getNextDateStr(baseDate) : baseDate,
        outTime: '',
        otHours: '00:00',
        remarks: emp.site || '',
        isAbsent: false,
        sundayWorked: false,
        sundayHoliday: false,
        shiftType,
        status: 'Present',
        isNew: false,
        isPlaceholder: false,
        minDailyHours: emp.minDailyHours || 8
      }
    }))
  }

  const updateRow = (empId, field, value) => {
    if (isFutureDate(selectedDate)) return
    const currentRow = rows.find((row) => row.employeeId === empId)
    const isConflictUpdate = ((field === 'inTime' || field === 'outTime') && value && value !== 'Absent' && value !== '-')
      || (field === 'status' && ['Present', 'Worked', 'SunWorked', 'Half-Day'].includes(value))
    if (isLeaveProtected(currentRow) && !currentRow.leaveOverride?.confirmed && isConflictUpdate) {
      setLeaveOverrideTarget(currentRow)
      setLeaveOverrideReason('')
      return
    }
    setDirty(true)
    setRows(prev => prev.map(r => {
      if (r.employeeId !== empId) return r
      const baseDate = r.inDate || r.date || selectedDate
      const updated = { 
        ...r, 
        inDate: r.inDate || baseDate,
        date: r.date || baseDate,
        [field]: value 
      }
      
      const currentShift = updated.shiftType || 'Day'
      const isOvernightShift = currentShift === 'Night' || currentShift === 'DN'

      if (field === 'shiftType') {
        if (value === 'Night' || value === 'DN') {
          updated.outDate = getNextDateStr(updated.inDate)
        } else {
          updated.outDate = updated.inDate
        }
      } else if (field === 'inDate') {
        updated.inDate = value
        updated.date = value
        if (isOvernightShift) {
          updated.outDate = getNextDateStr(value)
        } else {
          updated.outDate = value
        }
      } else if (field === 'outDate') {
        updated.outDate = value
      } else {
        // Guarantee outDate stays aligned with shift type when updating other fields (e.g. outTime)
        if (!isOvernightShift) {
          updated.outDate = updated.inDate
        } else if (!updated.outDate || updated.outDate === updated.inDate) {
          updated.outDate = getNextDateStr(updated.inDate)
        }
      }

      if (field === 'remarks') {
        const sites = (value || '').split(',').map(s => s.trim()).filter(Boolean)
        const prevVisits = Array.isArray(r.siteVisits) ? r.siteVisits : []
        if (sites.length >= 2) {
          const newVisits = sites.map((siteName, i) => {
            const existing = prevVisits.find(v => v.siteName === siteName)
            if (existing) return existing
            return {
              siteName,
              inTime: i === 0 ? (r.inTime || '09:00') : '',
              outTime: i === sites.length - 1 ? (r.outTime || '18:00') : '',
              hours: 0
            }
          })
          updated.siteVisits = newVisits
          const prevSites = (r.remarks || '').split(',').map(s => s.trim()).filter(Boolean)
          if (prevSites.length < 2 && sites.length >= 2) {
            setSiteTimingsModalRow({ ...updated, employeeId: empId })
            setSiteVisitsDraft(newVisits)
          }
        } else if (sites.length === 1) {
          updated.siteVisits = [{
            siteName: sites[0],
            inTime: r.inTime || '',
            outTime: r.outTime || '',
            hours: 0
          }]
        } else {
          updated.siteVisits = []
        }
      }

      if (field === 'otHours') {
        updated.otManual = true
      }

      if (['inTime', 'outTime', 'inDate', 'outDate', 'shiftType'].includes(field)) {
        updated.otManual = false
        updated.otHours = calcOT(
          updated.inTime, 
          updated.outTime, 
          updated.inDate, 
          updated.outDate, 
          updated.minDailyHours || r.minDailyHours || 8
        )
        if (field === 'outTime' && value) {
          setCopyData({ 
            inTime: updated.inTime, 
            outTime: updated.outTime, 
            inDate: updated.inDate, 
            outDate: updated.outDate,
            shiftType: updated.shiftType 
          })
          setShowCopyModal(true)
          setActiveCopyEmpId(empId)
        }
      }
      return updated
    }))
  }

  const handleOpenStatusModal = (row, type = 'Half-Day') => {
    if (isFutureDate(selectedDate)) return
    setStatusModalTarget({
      employeeId: row.employeeId,
      employeeName: row.name,
      type
    })
    setModalReason(
      type === 'Half-Day' 
        ? (row.halfDayReason || 'First Half Off') 
        : type === 'Off Day' 
          ? (row.offDayReason || 'Weekly Off') 
          : (row.absentReason || '')
    )
    setModalRemarks(row.remarks || '')
    setOpenMenuEmpId(null)
  }

  const handleSaveStatusModal = async () => {
    if (!statusModalTarget) return
    const reasonTrimmed = modalReason.trim()
    if (!reasonTrimmed) {
      alert('Please enter or select a reason.')
      return
    }

    const { employeeId, type } = statusModalTarget
    const isHalfDay = type === 'Half-Day'
    const isOffDay = type === 'Off Day'
    const isAbsent = type === 'Absent'

    const currentRow = rows.find(r => r.employeeId === employeeId)
    if (!currentRow) return

    if (isLeaveProtected(currentRow) && !currentRow.leaveOverride?.confirmed && !isAbsent) {
      setLeaveOverrideTarget(currentRow)
      setLeaveOverrideReason('')
      setStatusModalTarget(null)
      return
    }

    const updatedRow = {
      ...currentRow,
      status: type,
      isAbsent,
      isHalfDay,
      sundayHoliday: isOffDay,
      sundayWorked: false,
      holidayWorked: false,
      inTime: (isAbsent || isOffDay) ? '' : (currentRow.inTime || ''),
      outTime: (isAbsent || isOffDay) ? '' : (currentRow.outTime || ''),
      otHours: '00:00',
      halfDayReason: isHalfDay ? reasonTrimmed : '',
      offDayReason: isOffDay ? reasonTrimmed : '',
      absentReason: isAbsent ? reasonTrimmed : '',
      remarks: modalRemarks.trim() || reasonTrimmed,
      checkIn: null,
      checkOut: null
    }

    setRows(prev => prev.map(r => r.employeeId === employeeId ? updatedRow : r))
    setDirty(true)
    setStatusModalTarget(null)
    setModalReason('')
    setModalRemarks('')

    setSaving(true)
    try {
      await upsertAttendance([updatedRow])
      await logActivity(user?.orgId, user, {
        module: 'Attendance',
        action: `Marked as ${type} for ${currentRow.name} on ${selectedDate}`,
        detail: `Reason: ${reasonTrimmed}${modalRemarks.trim() ? ` | Remarks: ${modalRemarks.trim()}` : ''}`
      })
      const updatedRecords = await fetchByDate(selectedDate)
      setExistingRecords(updatedRecords)
    } catch (err) {
      console.error('Failed to save attendance record:', err)
      alert(err?.message || 'Failed to persist attendance change.')
    } finally {
      setSaving(false)
    }
  }

  const executeStatusChange = (empId, newStatus) => {
    const currentRow = rows.find((row) => row.employeeId === empId)
    if (!currentRow) return
    const isConflictStatus = ['Present', 'Worked', 'SunWorked', 'Half-Day'].includes(newStatus)
    if (isLeaveProtected(currentRow) && !currentRow.leaveOverride?.confirmed && isConflictStatus) {
      setLeaveOverrideTarget(currentRow)
      setLeaveOverrideReason('')
      return
    }
    setDirty(true)
    setRows(prev => prev.map(r => {
      if (r.employeeId !== empId) return r
      const updated = { ...r, status: newStatus }
      updated.isAbsent = newStatus === 'Absent'
      updated.isHalfDay = newStatus === 'Half-Day'
      updated.sundayWorked = newStatus === 'SunWorked'
      updated.sundayHoliday = newStatus === 'SunHoliday' || newStatus === 'Holiday' || newStatus === 'Off Day'
      updated.holidayWorked = newStatus === 'Worked'
      if (newStatus !== 'Half-Day') {
        updated.halfDayReason = ''
      }
      if (newStatus !== 'Off Day') {
        updated.offDayReason = ''
      }
      if (newStatus !== 'Absent') {
        updated.absentReason = ''
      }
      if (updated.isAbsent || updated.sundayHoliday || updated.holidayWorked === false) {
        updated.inTime = ''; updated.outTime = ''; updated.otHours = '00:00'
        if (updated.isAbsent) {
          updated.remarks = ''
          updated.checkIn = null
          updated.checkOut = null
        }
      }
      return updated
    }))
  }

  const handleStatusChange = (empId, newStatus) => {
    if (isFutureDate(selectedDate)) return
    const currentRow = rows.find((row) => row.employeeId === empId)
    if (!currentRow) return

    // If changing to a status that wipes timings, check if timings or remarks exist
    const willClearTimes = newStatus === 'Absent' || newStatus === 'SunHoliday' || newStatus === 'Holiday' || newStatus === 'Off Day'
    const hasRecordedTimes = Boolean(
      (currentRow.inTime && String(currentRow.inTime).trim()) ||
      (currentRow.outTime && String(currentRow.outTime).trim()) ||
      (currentRow.otHours && String(currentRow.otHours).trim() !== '00:00') ||
      (newStatus === 'Absent' && currentRow.remarks && String(currentRow.remarks).trim())
    )

    if (willClearTimes && hasRecordedTimes) {
      setStatusResetConfirm({
        empId,
        newStatus,
        name: currentRow.name,
        inTime: currentRow.inTime,
        outTime: currentRow.outTime,
        otHours: currentRow.otHours,
        remarks: currentRow.remarks
      })
      return
    }

    executeStatusChange(empId, newStatus)
  }

  const confirmLeaveOverride = () => {
    if (!canOverrideApprovedLeave) return
    const reason = leaveOverrideReason.trim()
    if (!reason || !leaveOverrideTarget?.employeeId) return
    setRows((currentRows) => currentRows.map((row) => (
      row.employeeId === leaveOverrideTarget.employeeId
        ? { ...row, leaveOverride: { confirmed: true, reason } }
        : row
    )))
    setDirty(true)
    setLeaveOverrideTarget(null)
    setLeaveOverrideReason('')
  }

  const handleSubmit = async () => {
    if (!rows.length) return
    if (isFutureDate(selectedDate)) {
      alert('Attendance cannot be submitted for future dates.')
      return
    }

    // Validation: At least one time (In or Out) is mandatory for 'Present', 'SunWorked', or 'Worked' status
    const newErrors = {}
    rows.forEach(r => {
      if ((r.status === 'Present' || r.status === 'SunWorked' || r.status === 'Worked') && !r.inTime && !r.outTime) {
        newErrors[r.employeeId] = 'In or Out time is mandatory'
      }
    })

    if (Object.keys(newErrors).length > 0) {
      setValidationErrors(newErrors)
      return
    }

    setValidationErrors({}) // Clear errors if valid
    const hasOverlap = rows.some(row => existingRecords.some(ex => ex.employeeId === row.employeeId))
    if (hasOverlap && !showWarning) {
      setShowWarning(true)
      return
    }
    if (pendingRemoval) {
      if (removalTimerRef.current) clearTimeout(removalTimerRef.current)
      setPendingRemoval(null)
    }
    setSaving(true)
    try {
      const attendanceTiming = await upsertAttendance(rows)
      const activityPromise = logActivity(user?.orgId, user, {
        module: 'Attendance',
        action: `Attendance submitted for ${rows.length} employee(s) on ${selectedDate}`,
        detail: rows.map(r => r.name).join(', ')
      })

      // Raise allowance claims for any checked allowance categories
      const allowanceRows = []
      for (const row of rows) {
        if (!row.employeeId || row.isAbsent) continue
        const selected = allowanceSelections[row.employeeId] || []
        if (selected.length === 0) continue
        const emp = employees.find(e => e.id === row.employeeId)
        if (!emp) continue
        allowanceRows.push({ row, employee: emp, selectedCategoryIds: selected })
      }

      const approvalMode = allowanceRows.length ? await fetchAllowanceApprovalMode(user?.orgId) : false
      const allowanceResults = await Promise.all(allowanceRows.map(({ row, employee, selectedCategoryIds }) => upsertClaimsForAttendance({
        employee,
        date: row.date || row.inDate || selectedDate,
        outTime: row.outTime,
        selectedCategoryIds,
        user,
        autoApproved: !approvalMode,
        existingClaims: allowanceClaims,
        refreshClaims: false,
      })))
      await Promise.all([activityPromise, allowanceResults.some((claims) => claims.length > 0) ? fetchAllowanceClaims() : Promise.resolve()])
      console.info('[Attendance Submit]', {
        rows: attendanceTiming?.rows || rows.length,
        totalMs: attendanceTiming?.totalMs,
        coverageMs: attendanceTiming?.coverageMs,
        writeMs: attendanceTiming?.writeMs,
        allowanceClaims: allowanceResults.reduce((count, claims) => count + claims.length, 0),
      })
      
      // Refresh existing records after save
      const updatedRecords = await fetchByDate(selectedDate)
      setExistingRecords(updatedRecords)
      
      // Enrich updated rows to keep minDailyHours for OT calculation
      const enrichedUpdated = updatedRecords.map(record => {
        const emp = employees.find(e => e.id === record.employeeId)
        const baseDate = record.inDate || record.date || selectedDate
        const shiftType = record.shiftType || emp?.shiftType || 'Day'
        const isOvernight = shiftType === 'Night' || shiftType === 'DN'
        return {
          ...record,
          inDate: record.inDate || baseDate,
          date: record.date || baseDate,
          shiftType,
          outDate: isOvernight ? (record.outDate || getNextDateStr(baseDate)) : (record.inDate || baseDate),
          minDailyHours: record.minDailyHours || emp?.minDailyHours || 8
        }
      })
      
      // Re-sort the enriched updated records
      const sortedUpdated = [...(enrichedUpdated || [])].sort((a, b) => {
        if (!a || !b) return 0
        if (!Array.isArray(rowOrder) || !rowOrder.length) return String(a.name || '').localeCompare(String(b.name || ''))
        const idxA = rowOrder.indexOf(a.employeeId)
        const idxB = rowOrder.indexOf(b.employeeId)
        if (idxA === -1 && idxB === -1) return String(a.name || '').localeCompare(String(b.name || ''))
        if (idxA === -1) return 1
        if (idxB === -1) return -1
        return idxA - idxB
      })

      setRows(sortedUpdated)
      setSaved(true)
      setShowWarning(false)
      setDirty(false)
      setTimeout(() => setSaved(false), 3000)
    } catch (error) {
      console.error('Error saving attendance:', error)
      alert('Failed to save attendance. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const applyTimeCopy = (targetIds, sourceTimeData, timeConfig) => {
    if (!Array.isArray(targetIds) || targetIds.length === 0) return
    setDirty(true)
    setRows(prev => prev.map(r => {
      const isTarget = targetIds.some(id => String(id) === String(r.employeeId))
      if (!isTarget) return r
      const baseDate = r.inDate || r.date || selectedDate
      const isOvernight = r.shiftType === 'Night' || r.shiftType === 'DN'
      const updated = {
        ...r,
        inDate: r.inDate || baseDate,
        outDate: isOvernight ? (sourceTimeData?.outDate || getNextDateStr(baseDate)) : baseDate
      }
      if (timeConfig.inTime && sourceTimeData?.inTime) updated.inTime = sourceTimeData.inTime
      if (timeConfig.outTime && sourceTimeData?.outTime) updated.outTime = sourceTimeData.outTime
      if (updated.inTime || updated.outTime) {
        if (updated.status === 'Absent') {
          updated.status = 'Present'
          updated.isAbsent = false
        }
      }
      updated.otHours = calcOT(
        updated.inTime,
        updated.outTime,
        updated.inDate,
        updated.outDate,
        updated.minDailyHours || r.minDailyHours || 8
      )
      return updated
    }))
  }

  const handleCopySubmit = () => {
    applyTimeCopy(selectedEmps, copyData, copyConfig)
    setShowCopyModal(false); setSelectedEmps([]); setActiveCopyEmpId(null);
  }

  const handleOpenMobileTimeCopy = (row) => {
    if (!row || !row.employeeId || (!row.inTime && !row.outTime)) return
    setMobileTimeCopyEmpId(row.employeeId)
    setMobileTimeCopyData({
      inTime: row.inTime || '',
      outTime: row.outTime || '',
      inDate: row.inDate,
      outDate: row.outDate,
      shiftType: row.shiftType,
      sourceName: row.name
    })
    setMobileTimeCopyConfig({
      inTime: Boolean(row.inTime),
      outTime: Boolean(row.outTime)
    })
    setMobileSelectedTimeEmps([])
    setMobileRemarksCopyEmpId(null)
  }

  const handleMobileTimeCopySubmit = () => {
    applyTimeCopy(mobileSelectedTimeEmps, mobileTimeCopyData, mobileTimeCopyConfig)
    setMobileTimeCopyEmpId(null)
    setMobileTimeCopyData(null)
    setMobileSelectedTimeEmps([])
  }

  const handleOpenRemarksCopy = (row) => {
    if (!row || !row.employeeId || !row.remarks) return
    setActiveRemarksCopyEmpId(row.employeeId)
    setRemarksCopyData({
      remarks: row.remarks,
      siteVisits: row.siteVisits || [],
      sourceName: row.name
    })
    setSelectedRemarksEmps([])
    setShowRemarksCopyModal(true)
    setShowCopyModal(false)
    setActiveCopyEmpId(null)
  }

  const handleOpenMobileRemarksCopy = (row) => {
    if (!row || !row.employeeId || !row.remarks) return
    setMobileRemarksCopyEmpId(row.employeeId)
    setMobileRemarksCopyData({
      remarks: row.remarks,
      siteVisits: row.siteVisits || [],
      sourceName: row.name
    })
    setMobileSelectedRemarksEmps([])
    setMobileTimeCopyEmpId(null)
  }

  const applyRemarksCopy = (sourceEmpId, fallbackData, targetIds) => {
    if (!sourceEmpId || !targetIds || targetIds.length === 0) return
    setDirty(true)

    const sourceRow = rows.find(r => String(r.employeeId) === String(sourceEmpId))
    const sourceRemarks = sourceRow?.remarks || fallbackData?.remarks || ''
    if (!sourceRemarks) return

    const sourceVisits = Array.isArray(sourceRow?.siteVisits) && sourceRow.siteVisits.length > 0
      ? sourceRow.siteVisits
      : Array.isArray(fallbackData?.siteVisits)
        ? fallbackData.siteVisits
        : []

    setRows(prev => prev.map(r => {
      const isTarget = targetIds.some(id => String(id) === String(r.employeeId))
      if (isTarget) {
        if (isLeaveProtected(r) && !r.leaveOverride?.confirmed) {
          return r
        }

        const sites = sourceRemarks.split(',').map(s => s.trim()).filter(Boolean)
        let newVisits = []
        if (sites.length >= 2) {
          newVisits = sites.map((siteName, i) => {
            const existing = sourceVisits.find(v => v.siteName === siteName)
            if (existing) {
              return {
                siteName,
                inTime: existing.inTime || (i === 0 ? (r.inTime || '09:00') : ''),
                outTime: existing.outTime || (i === sites.length - 1 ? (r.outTime || '18:00') : ''),
                hours: existing.hours || 0,
                isOvernight: existing.isOvernight || false
              }
            }
            return {
              siteName,
              inTime: i === 0 ? (r.inTime || '09:00') : '',
              outTime: i === sites.length - 1 ? (r.outTime || '18:00') : '',
              hours: 0,
              isOvernight: false
            }
          })
        } else if (sites.length === 1) {
          const firstVisit = sourceVisits[0]
          newVisits = [{
            siteName: sites[0],
            inTime: firstVisit?.inTime || r.inTime || '',
            outTime: firstVisit?.outTime || r.outTime || '',
            hours: firstVisit?.hours || 0,
            isOvernight: firstVisit?.isOvernight || false
          }]
        }

        return {
          ...r,
          remarks: sourceRemarks,
          siteVisits: newVisits,
          isAbsent: false,
          status: r.status === 'Absent' ? 'Present' : (r.status || 'Present')
        }
      }
      return r
    }))
  }

  const handleRemarksCopySubmit = () => {
    applyRemarksCopy(activeRemarksCopyEmpId, remarksCopyData, selectedRemarksEmps)
    setShowRemarksCopyModal(false)
    setSelectedRemarksEmps([])
    setActiveRemarksCopyEmpId(null)
    setRemarksCopyData(null)
  }

  const handleMobileRemarksCopySubmit = () => {
    applyRemarksCopy(mobileRemarksCopyEmpId, mobileRemarksCopyData, mobileSelectedRemarksEmps)
    setMobileRemarksCopyEmpId(null)
    setMobileSelectedRemarksEmps([])
    setMobileRemarksCopyData(null)
  }

  const handleMarkAllHoliday = async () => {
    if (!rows.length) return
    if (isFutureDate(selectedDate)) {
      alert('Attendance cannot be modified for future dates.')
      return
    }
    setSaving(true)
    try {
      const status = isSunday ? 'SunHoliday' : 'Holiday'
      const updatedRows = rows.map(r => {
        if (!r.employeeId) return r;
        return {
          ...r,
          status: status,
          isAbsent: false,
          sundayWorked: false,
          sundayHoliday: true,
          holidayWorked: false,
          inTime: '',
          outTime: '',
          otHours: '00:00'
        }
      })
      
      const toUpsert = updatedRows.filter(r => r.employeeId && !r.isPlaceholder)
      if (toUpsert.length > 0) {
        await upsertAttendance(toUpsert)
        await logActivity(user?.orgId, user, {
          module: 'Attendance',
          action: `Marked all as ${status} for ${selectedDate}`,
          detail: `${toUpsert.length} records updated`
        })
      }

      const updatedRecords = await fetchByDate(selectedDate)
      setExistingRecords(updatedRecords)
      
      const enrichedUpdated = updatedRecords.map(record => {
        const emp = employees.find(e => e.id === record.employeeId)
        return {
          ...record,
          minDailyHours: record.minDailyHours || emp?.minDailyHours || 8
        }
      })
      
      const sortedUpdated = [...(enrichedUpdated || [])].sort((a, b) => {
        if (!a || !b) return 0
        if (!Array.isArray(rowOrder) || !rowOrder.length) return String(a.name || '').localeCompare(String(b.name || ''))
        const idxA = rowOrder.indexOf(a.employeeId)
        const idxB = rowOrder.indexOf(b.employeeId)
        if (idxA === -1 && idxB === -1) return String(a.name || '').localeCompare(String(b.name || ''))
        if (idxA === -1) return 1
        if (idxB === -1) return -1
        return idxA - idxB
      })

      setRows(sortedUpdated)
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (error) {
      console.error('Error marking all as holiday:', error)
    } finally {
      setSaving(false)
    }
  }

  const normalizeOtTime = (raw) => {
    const clean = String(raw || '').trim()
    if (!clean) return '00:00'
    const colonMatch = clean.match(/^(\d{1,2}):(\d{1,2})$/)
    if (colonMatch) {
      const h = Math.min(24, Math.max(0, parseInt(colonMatch[1], 10) || 0))
      const m = Math.min(59, Math.max(0, parseInt(colonMatch[2], 10) || 0))
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
    const num = Number(clean)
    if (Number.isFinite(num) && num >= 0) {
      const h = Math.min(24, Math.floor(num))
      const m = Math.round((num - h) * 60)
      return `${String(h).padStart(2, '0')}:${String(Math.min(59, m)).padStart(2, '0')}`
    }
    return '00:00'
  }

  const handleOpenBulkOtModal = () => {
    const eligible = rows.filter(
      (r) => r.employeeId && !r.isPlaceholder && !r.isAbsent && r.status !== 'SunHoliday' && r.status !== 'Off Day'
    )
    setBulkOtScope('all')
    setBulkOtAction('reset')
    setBulkOtValue('00:00')
    setBulkOtEmpIds(eligible.map((r) => r.employeeId))
    setShowBulkOtModal(true)
  }

  const handleApplyBulkOt = () => {
    const targetAll = bulkOtScope === 'all'
    const normalizedCustom = normalizeOtTime(bulkOtValue)
    setDirty(true)
    setSaved(false)
    setRows((prev) =>
      prev.map((r) => {
        if (!r.employeeId || r.isPlaceholder || r.isAbsent || r.status === 'SunHoliday' || r.status === 'Off Day') {
          return r
        }
        if (!targetAll && !bulkOtEmpIds.includes(r.employeeId)) return r
        if (bulkOtAction === 'reset') {
          return { ...r, otHours: '00:00', otManual: true }
        }
        if (bulkOtAction === 'custom') {
          return { ...r, otHours: normalizedCustom, otManual: true }
        }
        const recalc = calcOT(r.inTime, r.outTime, r.inDate, r.outDate, r.minDailyHours || 8)
        return { ...r, otHours: recalc, otManual: false }
      })
    )
    setShowBulkOtModal(false)
  }

  // Handle Reset All
  const handleResetAll = async () => {
    if (!rows.length) {
      setShowResetWarning(false)
      return
    }
    if (isFutureDate(selectedDate)) {
      alert('Attendance cannot be reset for future dates.')
      setShowResetWarning(false)
      return
    }
    setSaving(true)
    try {
      await deleteByDate(selectedDate)
      await logActivity(user?.orgId, user, {
        module: 'Attendance',
        action: `All attendance records reset for ${selectedDate}`,
        detail: `Deleted ${rows.length} records`
      })
      setRows([])
      setExistingRecords([])
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (error) {
      console.error('Error resetting attendance:', error)
      alert('Failed to reset attendance. Please try again.')
    } finally {
      setSaving(false)
      setShowResetWarning(false)
    }
  }

  return (
    <div className="module-layout-root flex flex-col h-full gap-3 pb-20" style={{ fontFamily: "'Inter', sans-serif" }}>
      {resolvedSubTab === 'monthly-summary' ? (
        <div className="flex-1 min-h-0 overflow-hidden rounded-[12px] border border-gray-100 bg-white shadow-sm">
          <SalarySlipTab attendanceMonthlySummaryOnly />
        </div>
      ) : resolvedSubTab === 'subcontractor-log' ? (
        <div className="flex-1 min-h-0 overflow-hidden rounded-[12px] border border-gray-100 bg-white p-3 sm:p-4 shadow-sm">
          <SubcontractorAttendanceLog
            siteConfig={siteConfig}
            remarksOptions={remarksOptions}
            onAddRemarkOption={handleAddRemarkOption}
            isHolidayDate={isHolidayDate}
          />
        </div>
      ) : resolvedSubTab === 'grid' ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white rounded-xl border border-gray-100 p-4">
          <SummaryTab defaultSubTab="monthlyView" hideMainTabs={true} />
        </div>
      ) : resolvedSubTab === 'attendance' ? (
        <>
          <div className="md:hidden flex flex-col gap-3">
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <div className="flex items-center gap-2">
                <button onClick={() => setSelectedDate(d => { const nd = parseISO(d); nd.setDate(nd.getDate() - 1); return formatDateForInput(nd); })} className="h-11 w-11 shrink-0 rounded-lg border border-gray-200 bg-gray-50 text-gray-500 flex items-center justify-center" aria-label="Previous day"><ChevronLeft size={18} /></button>
                <DatePicker selected={parseISO(selectedDate)} onChange={(date) => { if (date && !isFutureDate(date)) setSelectedDate(formatDateForInput(date)) }} maxDate={new Date()} dateFormat="dd MMM yyyy" popperClassName="z-[99999]" popperProps={{ strategy: 'fixed', placement: 'bottom-start' }} dayStyle={(date) => isHolidayDate(date) ? { color: '#dc2626' } : {}} customInput={<button type="button" className="h-11 flex-1 min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm font-semibold text-gray-800 text-left">{format(parseISO(selectedDate), 'dd MMM yyyy')}</button>} />
                <button onClick={() => setSelectedDate(d => { const nd = parseISO(d); nd.setDate(nd.getDate() + 1); const nextStr = formatDateForInput(nd); return isFutureDate(nextStr) ? d : nextStr; })} disabled={selectedDate >= todayDateStr} className="h-11 w-11 shrink-0 rounded-lg border border-gray-200 bg-gray-50 text-gray-500 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed" aria-label="Next day"><ChevronRight size={18} /></button>
                <span className="shrink-0 text-sm font-bold text-indigo-600">{formatDate(selectedDate).split(' ')[0]}</span>
              </div>
              {isSelectedFutureDate && <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">Attendance cannot be entered for future dates.</div>}
              {(isSunday || isConfiguredHoliday) && <div className="flex items-center justify-end gap-3 pt-3"><span className={`text-[11px] font-semibold uppercase tracking-wide ${isSunday ? 'text-orange-600' : 'text-purple-600'}`}>{isSunday ? 'Sunday' : 'Holiday'}</span><button onClick={handleMarkAllHoliday} disabled={saving || !rows.length || isSelectedFutureDate} className="min-h-10 px-3 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-semibold disabled:opacity-50">{saving ? 'Marking…' : 'Mark all holiday'}</button></div>}
            </div>
            <div className="grid grid-cols-3 gap-2"><button onClick={handleAddRow} disabled={isSelectedFutureDate} className="min-h-11 rounded-lg border border-gray-200 bg-white text-gray-700 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"><Plus size={15} /> Add row</button><button onClick={handleOpenBulkOtModal} disabled={!rows.length || isSelectedFutureDate} className="min-h-11 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"><Clock size={14} /> Reset/Set OT</button><button onClick={handleGenerate} disabled={isSelectedFutureDate} className="min-h-11 rounded-lg bg-indigo-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed">Generate active</button></div>
            <div className="grid grid-cols-3 gap-2"><div className="rounded-lg bg-green-50 px-2 py-2 text-center"><div className="text-[10px] uppercase tracking-wide text-green-700">Present</div><div className="text-lg font-bold text-green-800">{rows.filter(r => !r.isAbsent && !r.sundayHoliday && r.status !== 'Off Day' && r.status !== 'Half-Day' && !r.isHalfDay && !r.isPlaceholder).length}</div></div><div className="rounded-lg bg-red-50 px-2 py-2 text-center"><div className="text-[10px] uppercase tracking-wide text-red-700">Absent</div><div className="text-lg font-bold text-red-800">{rows.filter(r => r.isAbsent && !r.isPlaceholder).length}</div></div><div className="rounded-lg bg-gray-100 px-2 py-2 text-center"><div className="text-[10px] uppercase tracking-wide text-gray-600">Total</div><div className="text-lg font-bold text-gray-800">{rows.filter(r => !r.isPlaceholder).length}</div></div></div>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-gray-100/80 p-1"><span className="pl-2 text-[10px] font-semibold uppercase tracking-wider text-gray-500">Roster view</span><div className="flex items-center gap-1"><button type="button" onClick={() => setCompactMode(false)} className={`flex min-h-8 items-center gap-1 rounded-md px-2.5 text-[10px] font-semibold ${!compactMode ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-500'}`} aria-pressed={!compactMode}><LayoutGrid size={13} /> Cards</button><button type="button" onClick={() => setCompactMode(true)} className={`flex min-h-8 items-center gap-1 rounded-md px-2.5 text-[10px] font-semibold ${compactMode ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-500'}`} aria-pressed={compactMode}><List size={13} /> Compact</button></div></div>
            <div className={compactMode ? 'divide-y divide-gray-100' : 'flex flex-col gap-3'}>{empLoading ? <div className="bg-white rounded-xl border border-gray-200 py-16 flex justify-center"><Spinner /></div> : rows.length === 0 ? <div className="bg-white rounded-xl border border-dashed border-gray-300 py-16 text-center text-sm text-gray-400">Generate active employees to begin.</div> : rows.map((row, idx) => {
              if (compactMode) return <CompactAttendanceRow key={row.id || row.employeeId || `compact-mobile-${idx}`} row={row} idx={idx} employees={employees} rows={rows} handleEmployeeSelect={handleEmployeeSelect} handleClearRow={handleClearRow} updateRow={updateRow} showInTimePicker={showInTimePicker} setShowInTimePicker={setShowInTimePicker} showOutTimePicker={showOutTimePicker} setShowOutTimePicker={setShowOutTimePicker} validationErrors={validationErrors} allowanceCategories={allowanceCategories} allowanceSelections={allowanceSelections} toggleAllowance={toggleAllowance} remarksOptions={remarksOptions} siteConfig={siteConfig} onOpenSiteTimings={handleOpenSiteTimings} handleAddRemarkOption={handleAddRemarkOption} handleStatusChange={handleStatusChange} isSunday={isSunday} isConfiguredHoliday={isConfiguredHoliday} onOpenStatusModal={handleOpenStatusModal} onOpenRemarksCopy={handleOpenMobileRemarksCopy} onOpenTimeCopy={handleOpenMobileTimeCopy} />
              const mobileStatusOptions = [{ id: 'Present', label: 'Present', color: 'green' }, { id: 'Absent', label: 'Absent', color: 'red' }, ...((row.status === 'Half-Day' || row.isHalfDay) ? [{ id: 'Half-Day', label: 'Half-Day', color: 'amber' }] : []), ...(row.status === 'Off Day' ? [{ id: 'Off Day', label: 'Off Day', color: 'blue' }] : []), ...(isSunday ? [{ id: 'SunWorked', label: 'Worked', color: 'amber' }, { id: 'SunHoliday', label: 'Holiday', color: 'indigo' }] : []), ...(isConfiguredHoliday ? [{ id: 'Worked', label: 'Worked', color: 'amber' }, { id: 'Holiday', label: 'Holiday', color: 'indigo' }] : [])]
              const eligible = row.employeeId && !row.isAbsent ? getEligibleAllowanceCategories(allowanceCategories, { employeeId: row.employeeId, outTime: row.outTime }) : []
              const selectedAllowances = allowanceSelections[row.employeeId] || []
              return <div key={row.id || row.employeeId || `mobile-${idx}`} className={`bg-white rounded-xl border border-gray-200 p-3 shadow-sm ${row.isAbsent ? 'border-red-200 bg-red-50/30' : (row.status === 'Half-Day' || row.isHalfDay) ? 'border-amber-200 bg-amber-50/20' : row.status === 'Off Day' ? 'border-blue-200 bg-blue-50/20' : ''}`}>
                <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 flex-1 items-center gap-2">{row.employeeId ? <><div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-gray-900">{row.name}</div>{(row.status === 'Half-Day' || row.isHalfDay) && <div className="text-[10px] font-semibold text-amber-600">HD: {row.halfDayReason || 'Half Day'}</div>}{row.status === 'Off Day' && <div className="text-[10px] font-semibold text-blue-600">Off: {row.offDayReason || 'Weekly Off'}</div>}</div><ShiftToggle value={row.shiftType} onChange={(shiftType) => updateRow(row.employeeId, 'shiftType', shiftType)} disabled={row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day'} employeeName={row.name} /></> : <select value="" onChange={(e) => handleEmployeeSelect(idx, e.target.value)} className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500"><option value="">Select employee…</option>{employees.filter(e => isEmployeeActiveStatus(e.status) && !e.hideInAttendance && !rows.some(r => r.employeeId === e.id)).sort((a, b) => (a.name || '').localeCompare(b.name || '')).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}</div><div className="flex items-center gap-1"><button type="button" onClick={() => handleOpenStatusModal(row, 'Half-Day')} disabled={!row.employeeId} className="h-10 w-10 shrink-0 rounded-lg text-gray-400 hover:text-amber-600 flex items-center justify-center active:bg-amber-50 disabled:opacity-30" title="More actions" aria-label="More actions"><MoreVertical size={16} /></button><button onClick={() => handleClearRow(row.employeeId)} disabled={!row.employeeId} className="h-10 w-10 shrink-0 rounded-lg text-gray-400 flex items-center justify-center active:bg-red-50 active:text-red-500 disabled:opacity-30" aria-label="Clear attendance row"><X size={16} /></button></div></div>
                {row.employeeId && <><div className="grid grid-cols-2 gap-2 pt-3"><div><div className="pb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">In time</div><TimeEditableCell value={row.inTime} onChange={(time) => updateRow(row.employeeId, 'inTime', time)} onShowPicker={() => setShowInTimePicker(showInTimePicker === row.employeeId ? null : row.employeeId)} disabled={row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day'} backgroundColor="#e8f4f8" rowIdx={idx} field="inTime" scope="mobile" error={validationErrors[row.employeeId]} />{showInTimePicker === row.employeeId && <TimePicker variant="attendance" value={row.inTime || '09:00'} onChange={(time) => updateRow(row.employeeId, 'inTime', time)} onClose={() => setShowInTimePicker(null)} />}</div><div><div className="flex items-center justify-between pb-1"><div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Out time</div>{(row.inTime || row.outTime) && !row.isAbsent && (<button type="button" onClick={() => handleOpenMobileTimeCopy(row)} className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 active:scale-95" title="Copy time to other employees"><Copy size={11} /> Copy time</button>)}</div><TimeEditableCell value={row.outTime} onChange={(time) => updateRow(row.employeeId, 'outTime', time)} onShowPicker={() => setShowOutTimePicker(showOutTimePicker === row.employeeId ? null : row.employeeId)} disabled={row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day'} backgroundColor="#fff4e8" rowIdx={idx} field="outTime" scope="mobile" placeholder="09:00 PM" error={validationErrors[row.employeeId]} />{showOutTimePicker === row.employeeId && <TimePicker variant="attendance" value={row.outTime || '21:00'} onChange={(time) => updateRow(row.employeeId, 'outTime', time)} onClose={() => setShowOutTimePicker(null)} />}</div></div><div className="pt-3"><div className="flex items-center justify-between pb-1"><div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{remarksLabel || 'Remarks'}</div>{row.remarks && !row.isAbsent && (<button type="button" onClick={() => handleOpenMobileRemarksCopy(row)} className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 active:scale-95"><Copy size={11} /> Copy to others</button>)}</div><div className="relative"><RemarksDropdown value={row.remarks || ''} onChange={val => updateRow(row.employeeId, 'remarks', val)} onAddOption={handleAddRemarkOption} options={siteConfig || remarksOptions} disabled={!row.employeeId || row.isAbsent} siteVisits={row.siteVisits || []} onSiteClick={(siteName) => handleOpenSiteTimings(row, siteName)} onEnter={() => handleOpenMobileRemarksCopy(row)} onOpenCopy={() => handleOpenMobileRemarksCopy(row)} className="w-full" /></div></div>{eligible.length > 0 && <div className="pt-3"><div className="pb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">Allowances</div><div className="grid grid-cols-1 gap-1.5">{eligible.map(cat => <label key={cat.id} className="min-h-10 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 text-xs text-gray-700"><input type="checkbox" checked={selectedAllowances.includes(cat.id)} onChange={() => toggleAllowance(row.employeeId, cat.id)} className="h-4 w-4 rounded border-gray-300 text-indigo-600" /><span className="min-w-0 flex-1 truncate">{cat.name}</span><span className="font-semibold text-emerald-700">₹{getAllowanceAmount(cat)}</span></label>)}</div></div>}<div className="pt-3"><div className="pb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">Attendance status</div><div className="flex flex-wrap gap-2">{mobileStatusOptions.map(st => <button key={st.id} onClick={() => handleStatusChange(row.employeeId, st.id)} className={`min-h-10 rounded-lg px-3 text-xs font-semibold border ${row.status === st.id ? st.color === 'green' ? 'bg-green-100 text-green-700 border-green-200' : st.color === 'red' ? 'bg-red-100 text-red-700 border-red-200' : st.color === 'blue' ? 'bg-blue-100 text-blue-700 border-blue-200' : st.color === 'amber' ? 'bg-amber-100 text-amber-700 border-amber-200' : 'bg-indigo-100 text-indigo-700 border-indigo-200' : 'bg-gray-50 text-gray-500 border-gray-200'}`}>{row.status === st.id ? '✓ ' : ''}{st.label}</button>)}</div></div></>}
              </div>
            })}</div>
            {pendingRemoval && <div className="fixed inset-x-3 bottom-[78px] z-[90] flex items-center justify-between gap-3 rounded-lg bg-gray-900 px-3 py-2.5 text-white shadow-xl md:hidden" role="status" aria-live="polite"><span className="min-w-0 truncate text-xs">Removed {pendingRemoval.row.name || 'attendance row'}</span><button type="button" onClick={handleUndoClearRow} className="shrink-0 rounded-md bg-white/15 px-3 py-1.5 text-xs font-semibold text-white active:bg-white/25">Undo</button></div>}
            <div className="sticky bottom-2 z-30 rounded-xl border border-gray-200 bg-white/95 backdrop-blur-sm p-3 shadow-lg"><div className="flex items-center justify-between gap-3"><div className="min-w-0 text-[11px] text-gray-500 truncate">{isSelectedFutureDate ? 'Future dates cannot be marked' : hasGenerated ? 'Records ready to submit' : 'Generate active employees first'}</div>{rows.length > 0 && <button onClick={handleSubmit} disabled={saving || rows.length === 0 || isSelectedFutureDate} className="min-h-11 shrink-0 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed">{saving ? 'Processing…' : 'Submit records'}</button>}</div>{saved && <div className="flex items-center gap-1.5 pt-2 text-xs font-medium text-green-600"><Check size={14} /> Successfully submitted</div>}</div>

            {/* Mobile Copy Modals */}
            {mobileRemarksCopyEmpId && (
              <MobileRemarksCopyModal
                sourceRow={rows.find(r => String(r.employeeId) === String(mobileRemarksCopyEmpId)) || { name: mobileRemarksCopyData?.sourceName || 'Employee', remarks: mobileRemarksCopyData?.remarks }}
                targetEmployees={copyTargetEmployees.filter(e => String(e.id) !== String(mobileRemarksCopyEmpId))}
                selectedEmps={mobileSelectedRemarksEmps}
                setSelectedEmps={setMobileSelectedRemarksEmps}
                onApply={handleMobileRemarksCopySubmit}
                onClose={() => {
                  setMobileRemarksCopyEmpId(null)
                  setMobileRemarksCopyData(null)
                  setMobileSelectedRemarksEmps([])
                }}
              />
            )}

            {mobileTimeCopyEmpId && (
              <MobileTimeCopyModal
                sourceRow={rows.find(r => String(r.employeeId) === String(mobileTimeCopyEmpId)) || { name: mobileTimeCopyData?.sourceName || 'Employee', inTime: mobileTimeCopyData?.inTime, outTime: mobileTimeCopyData?.outTime }}
                copyData={mobileTimeCopyData}
                copyConfig={mobileTimeCopyConfig}
                setCopyConfig={setMobileTimeCopyConfig}
                targetEmployees={copyTargetEmployees.filter(e => String(e.id) !== String(mobileTimeCopyEmpId))}
                selectedEmps={mobileSelectedTimeEmps}
                setSelectedEmps={setMobileSelectedTimeEmps}
                onApply={handleMobileTimeCopySubmit}
                onClose={() => {
                  setMobileTimeCopyEmpId(null)
                  setMobileTimeCopyData(null)
                  setMobileSelectedTimeEmps([])
                }}
              />
            )}
          </div>
          <div className="hidden md:flex flex-1 min-h-0 flex-col gap-3">
          {/* Date & Action Bar */}
          <div className="sticky top-0 z-50 flex items-center gap-4 bg-white/95 backdrop-blur-sm">
            <div className="flex shrink-0 items-center gap-4">
              <div className="flex items-center bg-gray-50 rounded-lg p-1 pl-4 border border-gray-200">
                <button 
                  onClick={() => setSelectedDate(d => { const nd = parseISO(d); nd.setDate(nd.getDate() - 1); return formatDateForInput(nd); })} 
                  className="p-1.5 hover:bg-white hover:shadow-sm rounded-md text-gray-500 transition-all"
                  aria-label="Previous day"
                >
                  <ChevronLeft size={16} />
                </button>
                
                <DatePicker
                  selected={parseISO(selectedDate)}
                  onChange={(date) => {
                    if (date && !isFutureDate(date)) setSelectedDate(formatDateForInput(date))
                  }}
                  maxDate={new Date()}
                  dateFormat="dd MMM yyyy"
                  popperClassName="z-[99999]"
                  popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                  dayStyle={(date) => isHolidayDate(date) ? { color: '#dc2626' } : {}}
                  customInput={
                    <div className="font-semibold text-sm text-gray-700 h-[32px] flex items-center px-3 cursor-pointer select-none hover:bg-white hover:shadow-sm rounded-md transition-all relative z-50">
                      {format(parseISO(selectedDate), 'dd MMM yyyy')}
                    </div>
                  }
                />

                <button 
                  onClick={() => setSelectedDate(d => { const nd = parseISO(d); nd.setDate(nd.getDate() + 1); const nextStr = formatDateForInput(nd); return isFutureDate(nextStr) ? d : nextStr; })} 
                  disabled={selectedDate >= todayDateStr}
                  className="p-1.5 hover:bg-white hover:shadow-sm rounded-md text-gray-500 transition-all disabled:opacity-35 disabled:cursor-not-allowed"
                  aria-label="Next day"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              <div className="flex flex-col">
                <span className="text-lg font-bold leading-tight text-indigo-600">
                  {formatDate(selectedDate).split(' ')[0]}
                </span>
                {(isSunday || isConfiguredHoliday) && (
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-semibold uppercase tracking-wide flex items-center gap-1 ${isSunday ? 'text-orange-600' : 'text-purple-600'}`}>
                      {isSunday ? '★ Sunday' : '★ Holiday'}
                    </span>
                    <button
                      onClick={handleMarkAllHoliday}
                      disabled={saving || !rows.length || isSelectedFutureDate}
                      className="h-[15px] px-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 text-[9px] font-bold uppercase tracking-wider rounded border border-indigo-200 flex items-center gap-1 transition-all disabled:opacity-50"
                    >
                      {saving ? <Spinner size="w-2 h-2" color="border-t-indigo-600" /> : <Check size={10} />}
                      Mark All as Holiday
                    </button>
                  </div>
                )}
              </div>
            </div>
            
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {/* Card for Reset, Bulk OT and Add Row */}
              <div className="flex items-center gap-2 bg-[#361f1b] p-1 rounded-lg shadow-sm border border-[#4a2b26]">
                <button 
                  onClick={() => setShowResetWarning(true)} 
                  disabled={!rows.length || saving || isSelectedFutureDate}
                  className="h-8 px-3 text-red-200 font-medium rounded-md text-[11px] hover:bg-red-900/30 transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed font-body" 
                >
                  <Trash2 size={13} /> Reset All
                </button>
                <div className="w-[1px] h-4 bg-[#4a2b26]"></div>
                <button
                  type="button"
                  onClick={handleOpenBulkOtModal}
                  disabled={!rows.length || saving || isSelectedFutureDate}
                  title="Reset or set OT time for all or specific employees"
                  className="h-8 px-3 text-amber-200 font-medium rounded-md text-[11px] hover:bg-white/10 transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed font-body"
                >
                  <Clock size={13} /> Reset / Set OT
                </button>
                <div className="w-[1px] h-4 bg-[#4a2b26]"></div>
                <button 
                  onClick={handleAddRow} 
                  disabled={isSelectedFutureDate}
                  className="h-8 px-3 text-gray-200 font-medium rounded-md text-[11px] hover:bg-white/10 transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed font-body" 
                >
                  <Plus size={13} /> Add Row
                </button>
              </div>
              <button onClick={handleGenerate} disabled={isSelectedFutureDate} className="h-9 px-4 bg-indigo-600 text-white font-medium rounded-lg text-xs shadow-sm hover:bg-indigo-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed font-body">Generate Active</button>
            </div>
          </div>

          {isSelectedFutureDate && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800">
              Attendance cannot be entered for future dates. Please select today or an earlier date.
            </div>
          )}

          {/* Main Table Card */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
            <div className="min-h-0 flex-1 overflow-auto isolate">
              <table className="attendance-entry-table min-w-[960px] w-full border-separate border-spacing-0 text-left">
                <thead className="relative z-30 isolate">
                  <tr className="h-10 border-b border-gray-200 bg-orange-50">
                    <th className="w-[190px] min-w-[180px] border-b border-gray-200 bg-orange-50 px-2 text-left text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}>Employee Name</th>
                    <th className="w-[125px] min-w-[118px] border-b border-gray-200 bg-orange-50 px-2 text-center text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}>In Time</th>
                    <th className="w-[125px] min-w-[118px] border-b border-gray-200 bg-orange-50 px-2 text-center text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}>Out Time</th>
                    <th className="w-[46px] border-b border-gray-200 bg-orange-50 px-1 text-center text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}>OT</th>
                    <th className="w-[260px] min-w-[230px] border-b border-gray-200 bg-orange-50 px-2 text-center text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}>{remarksLabel}</th>
                    <th className="w-[95px] border-b border-gray-200 bg-orange-50 px-1 text-center text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}>
                      <button
                        type="button"
                        onClick={onConfigAllowance}
                        className="group relative inline-flex items-center justify-center gap-1 w-full"
                      >
                        <span>Allowance</span>
                        <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-900 text-white text-[10px] font-medium px-2 py-1 opacity-0 group-hover:opacity-100 transition-opacity z-50 shadow-lg">
                          Click to Configure
                        </span>
                      </button>
                    </th>
                    <th className="w-[115px] border-b border-gray-200 bg-orange-50 px-0 text-center text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}>Status</th>
                    <th className="w-[50px] border-b border-gray-200 bg-orange-50 px-1 text-xs font-semibold uppercase tracking-wider shadow-[0_2px_0_rgba(229,231,235,1)]" style={{ color: '#da7025' }}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {empLoading ? (
                    <tr><td colSpan={8} className="text-center py-12"><Spinner /></td></tr>
                  ) : rows.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-20 text-gray-300 font-medium text-lg">Ready to generate attendance</td></tr>
                  ) : (
                    rows.map((row, idx) => (
                      <tr key={row.id || row.employeeId || `new-${idx}`} className={`group/row transition-colors hover:bg-gray-50 ${row.isAbsent ? 'bg-red-50/30' : ''} ${(row.status === 'Half-Day' || row.isHalfDay) ? 'bg-amber-50/20' : ''} ${row.status === 'Off Day' ? 'bg-blue-50/20' : ''} ${isLeaveProtected(row) ? 'bg-indigo-50/40' : ''} ${(row.shiftType === 'Night' || row.shiftType === 'DN') && row.outTime ? 'h-[56px]' : 'h-[40px]'}`}>
                        <td className="px-3 min-w-[180px] align-middle">
                          {row.employeeId ? (
                            <div className="flex items-center gap-2">
                              <span className="min-w-0 flex-1 truncate font-medium text-gray-800 text-sm" style={{ fontFamily: "'Inter', sans-serif" }}>{row.name}</span>
                              {(row.status === 'Half-Day' || row.isHalfDay) && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-semibold text-amber-700 border border-amber-200 truncate max-w-[130px]"
                                  title={row.halfDayReason ? `Half-Day: ${row.halfDayReason}` : 'Half-Day'}
                                >
                                  HD: {row.halfDayReason || 'Half Day'}
                                </span>
                              )}
                              {row.status === 'Off Day' && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[9px] font-semibold text-blue-700 border border-blue-200 truncate max-w-[130px]"
                                  title={row.offDayReason ? `Off Day: ${row.offDayReason}` : 'Off Day'}
                                >
                                  Off: {row.offDayReason || 'Weekly Off'}
                                </span>
                              )}
                              {isLeaveProtected(row) && !row.leaveOverride?.confirmed && <button type="button" onClick={() => { setLeaveOverrideTarget(row); setLeaveOverrideReason('') }} className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2 py-1 text-[9px] font-semibold text-indigo-700" title="Approved leave is protected"><span aria-hidden="true">🔒</span>{row.leaveCoverage.leaveType || 'Leave'}</button>}
                              {row.leaveOverride?.confirmed && <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-700">Override ready</span>}
                              <ShiftToggle value={row.shiftType} onChange={(shiftType) => updateRow(row.employeeId, 'shiftType', shiftType)} disabled={row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day' || (isLeaveProtected(row) && !row.leaveOverride?.confirmed)} employeeName={row.name} />
                            </div>
                          ) : (
                            <select
                              value=""
                              onChange={(e) => handleEmployeeSelect(idx, e.target.value)}
                              className="w-full h-8 border border-gray-200 rounded-lg px-2 text-xs font-medium bg-gray-50 focus:ring-2 focus:ring-indigo-500 outline-none"
                              style={{ fontFamily: "'Inter', sans-serif" }}
                            >
                              <option value="">Select Employee...</option>
                              {employees.filter(e => isEmployeeActiveStatus(e.status) && !e.hideInAttendance && !rows.some(r => r.employeeId === e.id)).sort((a, b) => (a.name || '').localeCompare(b.name || '')).map(e => (
                                <option key={e.id} value={e.id}>{e.name}</option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="px-2 text-center align-middle">
                          <div className="flex items-center justify-center relative">
                            <TimeEditableCell
                              value={row.inTime}
                              onChange={(time) => updateRow(row.employeeId, 'inTime', time)}
                              onShowPicker={() => setShowInTimePicker(showInTimePicker === row.employeeId ? null : row.employeeId)}
                              disabled={row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day' || !row.employeeId || (isLeaveProtected(row) && !row.leaveOverride?.confirmed)}
                              backgroundColor="#e8f4f8"
                              rowIdx={idx}
                              field="inTime"
                              error={validationErrors[row.employeeId]}
                            />
                            {showInTimePicker === row.employeeId && (
                              <TimePicker
                                variant="attendance"
                                value={row.inTime || '09:00'}
                                onChange={(time) => updateRow(row.employeeId, 'inTime', time)}
                                onClose={() => setShowInTimePicker(null)}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-2 text-center align-middle">
                          <div className="flex items-center justify-center relative flex-col">
                            <TimeEditableCell
                              value={row.outTime}
                              onChange={(time) => updateRow(row.employeeId, 'outTime', time)}
                              onShowPicker={() => setShowOutTimePicker(showOutTimePicker === row.employeeId ? null : row.employeeId)}
                              disabled={row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day' || !row.employeeId || (isLeaveProtected(row) && !row.leaveOverride?.confirmed)}
                              backgroundColor="#fff4e8"
                              rowIdx={idx}
                              field="outTime"
                              placeholder="09:00 PM"
                              error={validationErrors[row.employeeId]}
                            />
                            {(row.shiftType === 'Night' || row.shiftType === 'DN') && (
                              <div className="flex items-center gap-1 text-[9px] text-orange-600/70 font-bold whitespace-nowrap mt-0.5">
                                <ArrowRight size={8} />
                                <span>{displayShortDate(row.outDate)}</span>
                              </div>
                            )}
                            {showOutTimePicker === row.employeeId && (
                              <TimePicker
                                variant="attendance"
                                value={row.outTime || '21:00'}
                                onChange={(time) => updateRow(row.employeeId, 'outTime', time)}
                                onClose={() => setShowOutTimePicker(null)}
                              />
                            )}
                            {showCopyModal && activeCopyEmpId === row.employeeId && (
                              <CopyToDropdown
                                activeEmployees={activeEmployees.filter(e => e.id !== row.employeeId)}
                                copyConfig={copyConfig}
                                setCopyConfig={setCopyConfig}
                                selectedEmps={selectedEmps}
                                setSelectedEmps={setSelectedEmps}
                                onApply={handleCopySubmit}
                                onClose={() => { setShowCopyModal(false); setActiveCopyEmpId(null); }}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-1.5 text-center align-middle font-medium text-gray-900 text-sm tabular-nums font-body">
                          <input
                            type="text"
                            value={row.otHours && row.otHours !== '00:00' ? row.otHours : ''}
                            disabled={row.isAbsent || row.status === 'SunHoliday' || row.status === 'Off Day' || !row.employeeId || (isLeaveProtected(row) && !row.leaveOverride?.confirmed)}
                            placeholder="00:00"
                            onChange={(e) => updateRow(row.employeeId, 'otHours', e.target.value)}
                            onBlur={(e) => {
                              if (row.employeeId && e.target.value.trim()) {
                                updateRow(row.employeeId, 'otHours', normalizeOtTime(e.target.value))
                              }
                            }}
                            title="Click to edit OT (HH:MM) manually"
                            className={`h-7 w-14 rounded border text-center text-xs font-mono outline-none transition-colors disabled:opacity-35 ${
                              row.otManual
                                ? 'border-amber-300 bg-amber-50/70 font-bold text-amber-800'
                                : 'border-transparent bg-transparent hover:border-slate-300 focus:border-indigo-500 focus:bg-white text-gray-900'
                            }`}
                          />
                        </td>
                        <td className="px-2 py-1 align-middle">
                          <div className="relative min-w-0 flex items-center gap-1.5">
                            <div className="flex-1 min-w-0">
                              <RemarksDropdown
                                value={row.remarks || ''}
                                onChange={val => updateRow(row.employeeId, 'remarks', val)}
                                onAddOption={handleAddRemarkOption}
                                options={siteConfig || remarksOptions}
                                disabled={!row.employeeId || row.isAbsent || (isLeaveProtected(row) && !row.leaveOverride?.confirmed)}
                                siteVisits={row.siteVisits || []}
                                onSiteClick={(siteName) => handleOpenSiteTimings(row, siteName)}
                                onEnter={() => {
                                  if (row.remarks && row.remarks.trim()) {
                                    handleOpenRemarksCopy(row)
                                  }
                                }}
                                onOpenCopy={() => handleOpenRemarksCopy(row)}
                              />
                            </div>
                            {row.remarks && !row.isAbsent && !row.isPlaceholder && (
                              <button
                                type="button"
                                onClick={() => handleOpenRemarksCopy(row)}
                                className="h-7 w-7 shrink-0 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 border border-transparent hover:border-indigo-100 flex items-center justify-center transition-all"
                                title="Copy site(s) to other employees"
                                aria-label={`Copy sites from ${row.name} to other employees`}
                              >
                                <Copy size={13} />
                              </button>
                            )}
                            {showRemarksCopyModal && activeRemarksCopyEmpId === row.employeeId && (
                              <CopyToRemarksDropdown
                                sourceRow={row}
                                activeEmployees={copyTargetEmployees.filter(e => String(e.id) !== String(row.employeeId))}
                                selectedEmps={selectedRemarksEmps}
                                setSelectedEmps={setSelectedRemarksEmps}
                                onApply={handleRemarksCopySubmit}
                                onClose={() => {
                                  setShowRemarksCopyModal(false)
                                  setActiveRemarksCopyEmpId(null)
                                  setSelectedRemarksEmps([])
                                }}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-2 align-middle">
                          {(() => {
                            if (!row.employeeId || row.isAbsent || (isLeaveProtected(row) && !row.leaveOverride?.confirmed)) return null
                            const eligible = getEligibleAllowanceCategories(allowanceCategories, {
                              employeeId: row.employeeId,
                              outTime: row.outTime,
                            })
                            if (eligible.length === 0) return (
                              <span className="text-[10px] text-gray-300 italic">—</span>
                            )
                            const selected = allowanceSelections[row.employeeId] || []
                            return (
                              <div className="flex flex-col gap-1">
                                {eligible.map(cat => {
                                  const checked = selected.includes(cat.id)
                                  const amount = getAllowanceAmount(cat)
                                  return (
                                    <label key={cat.id} className="flex items-center gap-1.5 cursor-pointer rounded px-1 py-0.5 hover:bg-indigo-50/60 transition-colors">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleAllowance(row.employeeId, cat.id)}
                                        className="w-3 h-3 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                      />
                                      <span className="text-[10px] font-medium text-gray-700 whitespace-nowrap">
                                        {cat.name}
                                      </span>
                                      <span className="text-[10px] font-bold text-emerald-600 tabular-nums">
                                        ₹{amount}
                                      </span>
                                    </label>
                                  )
                                })}
                              </div>
                            )
                          })()}
                        </td>
                        <td className="px-4 align-middle">
                          <div className="flex items-center gap-2 justify-end">
                            {(row.status === 'Half-Day' || row.isHalfDay) ? (
                              <>
                                <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-700 border border-amber-200 shadow-2xs font-heading">
                                  Half-Day
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(row.employeeId, 'Present')}
                                  className="px-3 py-1 rounded-full text-[11px] font-medium transition-all bg-gray-100 text-gray-400 border border-gray-200 hover:bg-green-50 hover:text-green-700 hover:border-green-200 font-body"
                                >
                                  Present
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(row.employeeId, 'Absent')}
                                  className="px-3 py-1 rounded-full text-[11px] font-medium transition-all bg-gray-100 text-gray-400 border border-gray-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200 font-body"
                                >
                                  Absent
                                </button>
                              </>
                            ) : row.status === 'Off Day' ? (
                              <>
                                <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-700 border border-blue-200 shadow-2xs font-heading">
                                  Off Day
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(row.employeeId, 'Present')}
                                  className="px-3 py-1 rounded-full text-[11px] font-medium transition-all bg-gray-100 text-gray-400 border border-gray-200 hover:bg-green-50 hover:text-green-700 hover:border-green-200 font-body"
                                >
                                  Present
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(row.employeeId, 'Absent')}
                                  className="px-3 py-1 rounded-full text-[11px] font-medium transition-all bg-gray-100 text-gray-400 border border-gray-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200 font-body"
                                >
                                  Absent
                                </button>
                              </>
                            ) : (
                              !row.isPlaceholder && [
                                { id: 'Present', label: 'Present', color: 'green' },
                                { id: 'Absent', label: 'Absent', color: 'red' },
                                ...(isSunday ? [
                                  { id: 'SunWorked', label: 'Worked (1x)', color: 'amber' },
                                  { id: 'SunHoliday', label: 'Holiday', color: 'indigo' }
                                ] : []),
                                ...(isConfiguredHoliday ? [
                                  { id: 'Worked', label: 'Holiday Worked (2x)', color: 'amber' },
                                  { id: 'Holiday', label: 'Holiday', color: 'indigo' }
                                ] : [])
                              ].map(st => (
                                <button
                                  key={st.id}
                                  onClick={() => handleStatusChange(row.employeeId, st.id)}
                                  className={`px-3 py-1 rounded-full text-[11px] font-medium transition-all ${
                                    row.status === st.id
                                      ? st.color === 'green' ? 'bg-green-100 text-green-700 border border-green-200'
                                        : st.color === 'red' ? 'bg-red-100 text-red-700 border border-red-200'
                                          : st.color === 'amber' ? 'bg-amber-100 text-amber-700 border border-amber-200'
                                            : 'bg-indigo-100 text-indigo-700 border border-indigo-200'
                                      : 'bg-gray-100 text-gray-400 border border-gray-200 hover:bg-gray-200'
                                  }`}
                                  style={{ fontFamily: "'Inter', sans-serif" }}
                                >
                                  {row.status === st.id && st.color === 'green' && <span className="mr-1">✓</span>}
                                  {row.status === st.id && st.color === 'red' && <span className="mr-1">✕</span>}
                                  {st.label}
                                </button>
                              ))
                            )}
                            {row.isPlaceholder && (
                              <span className="text-xs text-gray-400 italic">Select employee</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 text-center align-middle">
                          <div className="flex items-center justify-center gap-0.5">
                            {row.employeeId && !row.isPlaceholder && (
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setOpenMenuEmpId(openMenuEmpId === row.employeeId ? null : row.employeeId)
                                  }}
                                  className={`p-1.5 rounded-md hover:bg-gray-200/70 text-gray-400 hover:text-gray-700 transition-all ${
                                    openMenuEmpId === row.employeeId
                                      ? 'opacity-100 bg-gray-200/80 text-gray-800'
                                      : 'opacity-0 group-hover/row:opacity-100'
                                  }`}
                                  title="More actions"
                                  aria-label="More actions"
                                >
                                  <MoreVertical size={14} />
                                </button>
                                {openMenuEmpId === row.employeeId && (
                                  <div
                                    ref={statusMenuRef}
                                    onClick={(e) => e.stopPropagation()}
                                    className={`absolute right-0 ${
                                      idx > rows.length - 3 && rows.length > 3 ? 'bottom-full mb-1' : 'top-full mt-1'
                                    } w-44 bg-white border border-slate-200 rounded-lg shadow-xl py-1 z-50 animate-in fade-in zoom-in-95 duration-100 text-left`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleOpenStatusModal(row, 'Half-Day')}
                                      className="w-full px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                                    >
                                      <Clock size={14} className="text-amber-500" />
                                      <span>Mark as Half-Day</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenStatusModal(row, 'Off Day')}
                                      className="w-full px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                                    >
                                      <CalendarOff size={14} className="text-blue-600" />
                                      <span>Mark as Off Day</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenStatusModal(row, 'Absent')}
                                      className="w-full px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                                    >
                                      <UserX size={14} className="text-red-500" />
                                      <span>Mark as Absent</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                            <button
                              onClick={() => handleClearRow(row.employeeId)}
                              disabled={!row.employeeId}
                              className="p-1.5 rounded-md hover:bg-red-50 text-gray-300 hover:text-red-500 transition-colors disabled:opacity-30"
                              title="Clear row"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bottom Footer Card - Stats and Submit Button */}
          <div className="fixed left-1/2 bottom-4 -translate-x-1/2 bg-white border border-gray-200 shadow-lg flex justify-between items-center z-50" style={{ width: '1168px', height: '53.6px', paddingLeft: '100px', paddingRight: '16px', borderRadius: '14px' }}>
            <div className="flex gap-6">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                <span className="text-xs font-medium text-gray-600" style={{ fontFamily: "'Inter', sans-serif" }}>Present: {rows.filter(r => !r.isAbsent && !r.sundayHoliday && r.status !== 'Off Day' && r.status !== 'Half-Day' && !r.isHalfDay && !r.isPlaceholder).length}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-red-500 rounded-full"></div>
                <span className="text-xs font-medium text-gray-600" style={{ fontFamily: "'Inter', sans-serif" }}>Absent: {rows.filter(r => r.isAbsent && !r.isPlaceholder).length}</span>
              </div>
              {rows.some(r => (r.status === 'Half-Day' || r.isHalfDay) && !r.isPlaceholder) && (
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 bg-amber-500 rounded-full"></div>
                  <span className="text-xs font-medium text-gray-600" style={{ fontFamily: "'Inter', sans-serif" }}>Half-Day: {rows.filter(r => (r.status === 'Half-Day' || r.isHalfDay) && !r.isPlaceholder).length}</span>
                </div>
              )}
              {rows.some(r => r.status === 'Off Day' && !r.isPlaceholder) && (
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 bg-blue-500 rounded-full"></div>
                  <span className="text-xs font-medium text-gray-600" style={{ fontFamily: "'Inter', sans-serif" }}>Off Day: {rows.filter(r => r.status === 'Off Day' && !r.isPlaceholder).length}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-gray-400 rounded-full"></div>
                <span className="text-xs font-medium text-gray-600" style={{ fontFamily: "'Inter', sans-serif" }}>Total: {rows.filter(r => !r.isPlaceholder).length}</span>
              </div>
            </div>
            <div className="flex items-center gap-4 min-w-[280px]">
              <div className="text-xs text-gray-400 italic">
                {isSelectedFutureDate ? 'Future dates cannot be marked' : hasGenerated ? 'Records ready to submit' : 'Click "Generate Active" to populate'}
              </div>
              {rows.length > 0 && (
                <div className="flex items-center gap-3">
                  {saved && (
                    <div className="flex items-center gap-1.5 text-green-600 text-xs font-medium" style={{ fontFamily: "'Inter', sans-serif" }}>
                      <Check size={14} /> Successfully submitted
                    </div>
                  )}
                  <button 
                    onClick={handleSubmit} 
                    disabled={saving || rows.length === 0 || isSelectedFutureDate} 
                    className="h-9 px-5 bg-emerald-600 text-white font-medium rounded-lg text-xs shadow-md hover:bg-emerald-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed" 
                    style={{ fontFamily: "'Inter', sans-serif" }}
                  >
                    {saving ? 'Processing...' : 'Submit Records'}
                  </button>
                </div>
              )}
            </div>
          </div>
          </div>
        </>
      ) : null}

      {activeSubTab === 'reports' && (
        <div className="flex flex-1 gap-4 min-h-0 overflow-hidden">
          <div className="flex-1 flex flex-col gap-4 overflow-y-auto pr-1">
            {/* Header */}
            <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900 font-heading">Attendance Dashboard</h2>
                  <p className="text-sm text-gray-500">Monitor employee attendance and working patterns</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      const end = new Date()
                      const start = new Date()
                      start.setDate(end.getDate() - 29)
                      const nextStart = formatDateForInput(start)
                      const nextEnd = formatDateForInput(end)
                      setFilterStartDate(nextStart)
                      setFilterEndDate(nextEnd)
                      setTimeout(() => handleFilterSubmit(), 0)
                    }}
                    className="h-9 px-3 bg-gray-100 text-gray-700 rounded-lg text-xs font-semibold uppercase tracking-wider hover:bg-gray-200 transition-all flex items-center gap-2"
                  >
                    <Calendar size={14} /> Last 30 Days
                  </button>
                  {/* 
                  <button
                    onClick={handleFixHistory}
                    disabled={reportLoading || fixingHistory || !reportData.length}
                    className="h-9 px-3 bg-red-50 text-red-600 border border-red-100 rounded-lg text-xs font-semibold uppercase tracking-wider hover:bg-red-100 transition-all flex items-center gap-2"
                  >
                    {fixingHistory ? <Spinner size="w-3 h-3" color="text-red-600" /> : <AlertCircle size={14} />}
                    Fix Joining History
                  </button>
                  <button
                    onClick={handleFixFutureAbsences}
                    disabled={reportLoading || fixingHistory}
                    className="h-9 px-3 bg-amber-50 text-amber-600 border border-amber-100 rounded-lg text-xs font-semibold uppercase tracking-wider hover:bg-amber-100 transition-all flex items-center gap-2"
                  >
                    {fixingHistory ? <Spinner size="w-3 h-3" color="text-amber-600" /> : <CalendarX size={14} />}
                    Fix Future Absences
                  </button>
                  */}
                  <button
                    onClick={handleFilterSubmit}
                    disabled={reportLoading}
                    className="h-9 px-3 bg-white border border-gray-200 rounded-lg text-xs font-semibold uppercase tracking-wider hover:border-indigo-300 hover:text-indigo-600 transition-all flex items-center gap-2"
                  >
                    {reportLoading ? <Spinner size="w-3 h-3" /> : <RefreshCw size={14} />}
                    Filter
                  </button>
                  <PDFDownloadLink
                    document={
                      reportsView === 'excel' ? (
                        <AttendanceExcelPDF data={reportData} startDate={filterStartDate} endDate={filterEndDate} orgName={user?.orgName} employees={employees} />
                      ) : (
                        <AttendancePDF data={reportData} startDate={filterStartDate} endDate={filterEndDate} orgName={user?.orgName} />
                      )
                    }
                    fileName={
                      reportsView === 'excel'
                        ? `attendance_excel_report_${filterStartDate}_to_${filterEndDate}.pdf`
                        : `attendance_report_${filterStartDate}_to_${filterEndDate}.pdf`
                    }
                    className={`h-9 px-3 bg-emerald-600 text-white rounded-lg text-xs font-semibold uppercase tracking-wider shadow-sm hover:bg-emerald-700 transition-all flex items-center gap-2 ${!reportData.length ? 'opacity-50 pointer-events-none' : ''}`}
                  >
                    {({ loading }) => (
                      <>
                        {loading ? <Spinner size="w-3 h-3" color="text-white" /> : <Download size={14} />}
                        Export
                      </>
                    )}
                  </PDFDownloadLink>
                </div>
              </div>
              
              {/* Secondary Sub-tab Navigation */}
              <div className="flex items-center gap-2 border-t border-gray-100 pt-3">
                <button
                  onClick={() => setReportsView('timeline')}
                  className={`h-8 px-4 rounded-lg text-xs font-semibold tracking-wider transition-all ${
                    reportsView === 'timeline'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-zinc-50 text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  Summary Timeline
                </button>
                <button
                  onClick={() => setReportsView('excel')}
                  className={`h-8 px-4 rounded-lg text-xs font-semibold tracking-wider transition-all ${
                    reportsView === 'excel'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-zinc-50 text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  Detailed Sheet (Excel)
                </button>
              </div>
            </div>

            {/* Filters */}
            <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm">
              <div className="grid grid-cols-1 md:grid-cols-6 gap-4 items-end">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Select Month</label>
                  <input
                    type="month"
                    value={filterMonth}
                    onChange={e => {
                      setFilterMonth(e.target.value)
                      handleMonthChange(e.target.value)
                    }}
                    className="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Start Date</label>
                  <input
                    type="date"
                    value={filterStartDate}
                    onChange={e => setFilterStartDate(e.target.value)}
                    className="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest">End Date</label>
                  <input
                    type="date"
                    value={filterEndDate}
                    onChange={e => setFilterEndDate(e.target.value)}
                    className="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Name</label>
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      placeholder="Search employee..."
                      value={filterName}
                      onChange={e => setFilterName(e.target.value)}
                      className="w-full h-10 border border-gray-200 rounded-lg pl-9 pr-3 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Category / Remark</label>
                  <input
                    type="text"
                    placeholder="e.g. site, remote, remark..."
                    value={filterCategory}
                    onChange={e => setFilterCategory(e.target.value)}
                    className="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <button
                  onClick={handleFilterSubmit}
                  disabled={reportLoading}
                  className="h-10 bg-indigo-600 text-white font-bold rounded-lg text-xs uppercase tracking-widest shadow-md hover:bg-indigo-700 transition-all flex items-center justify-center gap-2"
                >
                  {reportLoading ? <Spinner size="w-4 h-4" color="text-white" /> : <RefreshCw size={14} />}
                  Generate
                </button>
              </div>
            </div>

            {reportsView === 'excel' ? (
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden flex flex-col flex-1">
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">Detailed Attendance Sheet</h3>
                    <p className="text-xs text-gray-500">Excel-style chronological daily attendance log</p>
                  </div>
                  <span className="text-[10px] font-bold bg-zinc-100 text-zinc-600 px-2.5 py-1 rounded-md uppercase">
                    {sortedReportRows.length} Records
                  </span>
                </div>
                <div role="note" className="border-b border-indigo-100 bg-indigo-50/60 px-5 py-2.5 text-[11px] leading-5 text-indigo-900">{attendancePolicy.status === 'published' ? 'Published policy' : 'Draft preview'} · “After grace” subtracts {attendancePolicy.gracePeriod.arrivalMinutes} arrival-grace minutes per report row. Raw late-in values remain visible; this preview does not edit punch records, attendance status, or payroll.</div>
                <div className="overflow-auto flex-1">
                  {reportLoading ? (
                    <div className="py-16 flex items-center justify-center"><Spinner /></div>
                  ) : reportByEmployee.length === 0 ? (
                    <div className="py-16 text-center text-zinc-400 font-medium">No report data. Select filters and click Generate.</div>
                  ) : (
                    <table className="w-full text-left border-collapse min-w-[1200px]">
                      <thead className="sticky top-0 bg-[#f8fafc] z-10 border-b border-zinc-200">
                        <tr className="h-10 text-zinc-600 text-xs select-none">
                          <th className="border-r border-zinc-200 px-4 font-semibold text-center w-28 bg-[#f8fafc] sticky left-0 z-20" rowSpan={2}>
                            Date
                          </th>
                          {reportByEmployee.map(emp => (
                            <th 
                              key={emp.id} 
                              colSpan={9}
                              className="border-r border-zinc-200 px-4 font-bold text-center bg-indigo-50/50 text-indigo-900 border-b border-zinc-200 capitalize text-[11px]"
                            >
                              {emp.name.toLowerCase()}
                            </th>
                          ))}
                        </tr>
                        <tr className="h-8 text-zinc-500 text-[9px] select-none bg-[#fafafa]">
                          {reportByEmployee.map(emp => (
                            <React.Fragment key={`sub-${emp.id}`}>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-20">In Time</th>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-20">Out Time</th>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-16">Late In (h)</th>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-24">After grace (min)</th>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-16">Late Out</th>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-16">Early In</th>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-16">Early Out</th>
                              <th className="border-r border-zinc-200 px-2 font-semibold text-center w-16">Actual Worked</th>
                              <th className="border-r border-zinc-200 px-3 font-semibold text-left w-32">Remarks</th>
                            </React.Fragment>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {reportDays.map(day => (
                          <tr key={day} className="h-10 hover:bg-zinc-50 transition-colors">
                            <td className="border-r border-zinc-100 px-4 text-xs font-mono font-medium text-zinc-500 sticky left-0 bg-white z-10 shadow-[2px_0_5px_rgba(0,0,0,0.02)]">
                              {displayDateDDMMMM(day)}
                            </td>
                            {reportByEmployee.map(emp => {
                              const row = emp.rows[day]
                              if (!row) {
                                return (
                                  <React.Fragment key={`${emp.id}-${day}`}>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-2 text-center text-zinc-300">-</td>
                                    <td className="border-r border-zinc-100 px-3 text-zinc-300">-</td>
                                  </React.Fragment>
                                )
                              }

                              const metrics = calculateExcelMetrics(row, employees)
                              const arrivalGraceMinutes = attendancePolicy.gracePeriod.applyTo === 'departure' ? 0 : attendancePolicy.gracePeriod.arrivalMinutes
                              const afterGraceMinutes = calculateChargeableLateMinutes({ rawLateMinutes: metrics.lateInHrs * 60, arrivalGraceMinutes })
                              const isAbsent = row.isAbsent || (row.status || '').toLowerCase() === 'absent'
                              const isShort = !isAbsent && metrics.totalWorkingHrs < metrics.minHours && row.inTime != null && row.outTime != null

                              return (
                                <React.Fragment key={`${emp.id}-${day}`}>
                                  <td className="border-r border-zinc-100 px-2 text-xs text-center font-medium text-zinc-600">
                                    {isAbsent ? (
                                      <span className="text-red-500 font-bold bg-red-50 border border-red-100 rounded px-1 py-0.5 text-[8px] uppercase">Abs</span>
                                    ) : (row.inTime ? formatTimeDisplay(row.inTime) : '-')}
                                  </td>
                                  <td className="border-r border-zinc-100 px-2 text-xs text-center font-medium text-zinc-600">
                                    {isAbsent ? (
                                      <span className="text-red-500 font-bold bg-red-50 border border-red-100 rounded px-1 py-0.5 text-[8px] uppercase">Abs</span>
                                    ) : (row.outTime ? formatTimeDisplay(row.outTime) : '-')}
                                  </td>
                                  <td className={`border-r border-zinc-100 px-2 text-xs font-mono text-center ${metrics.lateInHrs > 0 ? 'text-amber-600 font-bold bg-amber-50/20' : 'text-zinc-300'}`}>
                                    {metrics.lateInHrs > 0 ? `${metrics.lateInHrs.toFixed(2)}` : '-'}
                                  </td>
                                  <td title={`${attendancePolicy.status === 'published' ? 'Published policy' : 'Draft preview'}: raw arrival lateness less ${arrivalGraceMinutes} grace minutes`} className={`border-r border-zinc-100 px-2 text-xs font-mono text-center ${afterGraceMinutes > 0 ? 'text-indigo-700 font-bold bg-indigo-50/20' : 'text-zinc-300'}`}>
                                    {row.inTime && !isAbsent ? afterGraceMinutes : '-'}
                                  </td>
                                  <td className={`border-r border-zinc-100 px-2 text-xs font-mono text-center ${metrics.lateOutHrs > 0 ? 'text-indigo-600 font-bold bg-indigo-50/20' : 'text-zinc-300'}`}>
                                    {metrics.lateOutHrs > 0 ? `${metrics.lateOutHrs.toFixed(2)}` : '-'}
                                  </td>
                                  <td className={`border-r border-zinc-100 px-2 text-xs font-mono text-center ${metrics.earlyInHrs > 0 ? 'text-emerald-600 font-bold bg-emerald-50/20' : 'text-zinc-300'}`}>
                                    {metrics.earlyInHrs > 0 ? `${metrics.earlyInHrs.toFixed(2)}` : '-'}
                                  </td>
                                  <td className={`border-r border-zinc-100 px-2 text-xs font-mono text-center ${metrics.earlyOutHrs > 0 ? 'text-rose-500 font-bold bg-rose-50/20' : 'text-zinc-300'}`}>
                                    {metrics.earlyOutHrs > 0 ? `${metrics.earlyOutHrs.toFixed(2)}` : '-'}
                                  </td>
                                  <td className={`border-r border-zinc-100 px-2 text-xs font-mono text-center ${isShort ? 'text-rose-600 font-bold bg-rose-50/40' : 'text-zinc-800 font-bold'}`}>
                                    {isAbsent ? '0.00' : `${metrics.actualWorkedHrs.toFixed(2)}`}
                                  </td>
                                  <td className="border-r border-zinc-100 px-3 text-xs text-zinc-500 truncate" title={row.remarks}>
                                    {row.remarks || '-'}
                                  </td>
                                </React.Fragment>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Timeline */}
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
                  <div className="px-5 py-4 border-b border-gray-100">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">30-Day Attendance Timeline</h3>
                    <p className="text-xs text-gray-500">
                      {filterStartDate && filterEndDate ? `${displayShortDate(filterStartDate)} - ${displayShortDate(filterEndDate)}` : 'Select a range'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[10px] font-semibold text-gray-500">
                    {[
                      { label: 'Present', color: 'bg-emerald-500' },
                      { label: 'Late', color: 'bg-amber-400' },
                      { label: 'Absent', color: 'bg-gray-300' },
                      { label: 'Remote', color: 'bg-blue-500' },
                      { label: 'Overtime', color: 'bg-violet-500' }
                    ].map(item => (
                      <div key={item.label} className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${item.color}`}></span>
                        {item.label}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="overflow-auto">
                {reportLoading ? (
                  <div className="py-16 flex items-center justify-center"><Spinner /></div>
                ) : reportByEmployee.length === 0 ? (
                  <div className="py-16 text-center text-gray-300 font-medium">No report data. Select filters and click Generate.</div>
                ) : (
                  <table className="min-w-[900px] w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200">
                      <tr className="h-10">
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky left-0 bg-gray-50 z-20">Employee</th>
                        {reportDays.map(day => {
                          const d = new Date(day)
                          const wd = ['S', 'M', 'T', 'W', 'T', 'F', 'S'][d.getDay()]
                          return (
                            <th key={day} className="px-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wide text-center">
                              <div className="leading-none">{wd}</div>
                              <div className="text-[9px] text-gray-500">{d.getDate()}</div>
                            </th>
                          )
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {reportByEmployee.map(emp => (
                        <tr key={emp.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-2 sticky left-0 bg-white z-10">
                            <div className="text-[12px] font-semibold text-gray-800">{emp.name}</div>
                            <div className="text-[10px] text-gray-400">{emp.department}</div>
                          </td>
                          {reportDays.map(day => {
                            const row = emp.rows[day]
                            const status = classifyAttendanceRow(row, emp)
                            const color = getStatusColor(status)
                            return (
                              <td key={`${emp.id}-${day}`} className="px-1 py-2 text-center">
                                <div
                                  className={`w-4 h-4 rounded-md ${color} ${status === 'none' ? 'border border-gray-100' : ''}`}
                                  title={row ? `${displayDate(day)} - ${row.status || 'Present'}` : `${displayDate(day)} - No data`}
                                ></div>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {/* Employee Statistics */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900">Employee Statistics ({reportDays.length || 0} Days)</h3>
              </div>
              <div className="overflow-x-auto">
<table className="w-full min-w-[1100px] text-left border-collapse">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr className="h-10">
                      <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">Employee</th>
                      <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">Department</th>
                      <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Days Present</th>
                      <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Late Arrivals</th>
                      <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Absences</th>
                      <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Total Hours</th>
                      <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Attendance %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {reportSummaryRows.length === 0 ? (
                      <tr><td colSpan={7} className="text-center py-12 text-gray-300 font-medium">No statistics yet.</td></tr>
                    ) : (
                      reportSummaryRows.map(row => (
                        <tr key={row.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-3 text-[12px] font-semibold text-gray-900">{row.name}</td>
                          <td className="px-4 py-3 text-[12px] text-gray-500">{row.department}</td>
                          <td className="px-4 py-3 text-[12px] text-gray-700 text-center">{row.present}</td>
                          <td className="px-4 py-3 text-[12px] text-amber-600 text-center">{row.late}</td>
                          <td className="px-4 py-3 text-[12px] text-red-600 text-center">{row.absent}</td>
                          <td className="px-4 py-3 text-[12px] text-gray-700 text-center">{row.totalHours}</td>
                          <td className="px-4 py-3 text-[12px] text-center">
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                              {row.attendancePct}%
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Site & Field Visit Report */}
            {enableSiteVisits && (
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
                <div className="px-5 py-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <MapPin size={18} className="text-indigo-600" />
                      <h3 className="text-sm font-semibold text-gray-900 font-heading">
                        {remarksLabel || 'Site & Field Visit'} Report
                      </h3>
                    </div>
                    <p className="text-xs text-gray-500 font-body">
                      Site-level hours distribution, multi-site employee logs, and visit frequencies
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedSiteReportSite && (
                      <button
                        onClick={() => setSelectedSiteReportSite(null)}
                        className="h-8 px-3 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-medium hover:bg-indigo-100 flex items-center gap-1.5"
                      >
                        <span>Filtering: <strong>{selectedSiteReportSite}</strong></span>
                        <X size={13} />
                      </button>
                    )}
                    <button
                      onClick={handleExportSitePDF}
                      disabled={!siteReportData.sites.length}
                      className="h-8 px-3 bg-indigo-600 text-white rounded-lg text-xs font-semibold shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-all flex items-center gap-1.5"
                    >
                      <Download size={13} />
                      <span>Export Site PDF</span>
                    </button>
                    {canShareModule(user, 'Attendance') && <ShareAction
                      label="Share"
                      canShare={() => canShareModule(user, 'Attendance') && Boolean(filterStartDate && filterEndDate && shareSiteCount && shareVisitCount)}
                      buildPayload={() => buildSiteVisitReportPayload({
                        organizationName: user?.orgName,
                        from: filterStartDate,
                        to: filterEndDate,
                        selectedSite: selectedSiteReportSite,
                        siteCount: shareSiteCount,
                        visitCount: shareVisitCount,
                        totalHours: shareTotalHours,
                        detailCount: shareDetailCount,
                        contentRevision: shareContentRevision,
                        fileBuilder: buildSiteReportShareFile,
                      })}
                    />}
                  </div>
                </div>

                {/* Site KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50/50 border-b border-gray-100">
                  <div className="bg-white rounded-lg p-3 border border-slate-200/80 shadow-xs">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Sites</p>
                    <p className="text-xl font-bold text-slate-800 font-heading mt-1">{siteReportData.totals.totalSites}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Visited in period</p>
                  </div>
                  <div className="bg-white rounded-lg p-3 border border-slate-200/80 shadow-xs">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Visits</p>
                    <p className="text-xl font-bold text-indigo-600 font-heading mt-1">{siteReportData.totals.totalVisits}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Total site turnouts</p>
                  </div>
                  <div className="bg-white rounded-lg p-3 border border-slate-200/80 shadow-xs">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Hours at Sites</p>
                    <p className="text-xl font-bold text-emerald-600 font-heading mt-1">{siteReportData.totals.totalHours}h</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Logged work time</p>
                  </div>
                  <div className="bg-white rounded-lg p-3 border border-slate-200/80 shadow-xs">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Top Visited Site</p>
                    <p className="text-sm font-bold text-slate-800 truncate font-heading mt-1" title={siteReportData.totals.topSite}>{siteReportData.totals.topSite}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Most active project</p>
                  </div>
                </div>

                {/* Site Summary Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr className="h-9">
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">Site Name</th>
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">Status</th>
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Visits Count</th>
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Employees</th>
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Total Hours</th>
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-center">Avg Hours / Visit</th>
                        <th className="px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-xs">
                      {siteReportData.sites.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="text-center py-8 text-gray-400 font-medium">
                            No site visits recorded in this date range.
                          </td>
                        </tr>
                      ) : (
                        siteReportData.sites.map(site => {
                          const isSelected = selectedSiteReportSite === site.siteName
                          return (
                            <tr
                              key={site.siteName}
                              className={`hover:bg-slate-50 transition-colors cursor-pointer ${isSelected ? 'bg-indigo-50/50' : ''}`}
                              onClick={() => setSelectedSiteReportSite(isSelected ? null : site.siteName)}
                            >
                              <td className="px-4 py-3 font-semibold text-slate-800">
                                <div className="flex items-center gap-2">
                                  <MapPin size={13} className="text-slate-400 shrink-0" />
                                  <span>{site.siteName}</span>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                {site.isRare ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                    Rare / Completed
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    Regular
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-center font-bold text-indigo-600">{site.totalVisits}</td>
                              <td className="px-4 py-3 text-center text-slate-700">{site.uniqueEmployeesCount}</td>
                              <td className="px-4 py-3 text-center font-bold text-emerald-700">{site.totalHours.toFixed(1)} hrs</td>
                              <td className="px-4 py-3 text-center text-slate-600">{site.avgHours.toFixed(1)} hrs</td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setSelectedSiteReportSite(isSelected ? null : site.siteName)
                                  }}
                                  className="px-2 py-1 rounded text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 transition-colors"
                                >
                                  {isSelected ? 'Show All' : 'Filter Logs →'}
                                </button>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Filtered Detailed Logs Table */}
                {siteReportData.detailedLogs.length > 0 && (
                  <div className="border-t border-gray-100">
                    <div className="px-5 py-3 bg-slate-50 flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        {selectedSiteReportSite ? `Detailed Visit Logs: ${selectedSiteReportSite}` : 'All Site Visit Logs'}
                        <span className="ml-2 font-normal text-slate-500">
                          ({selectedSiteReportSite
                            ? siteReportData.detailedLogs.filter(l => l.siteName === selectedSiteReportSite).length
                            : siteReportData.detailedLogs.length} records)
                        </span>
                      </h4>
                      <div className="w-56">
                        <input
                          type="text"
                          placeholder="Search site or employee..."
                          value={siteReportSearch}
                          onChange={(e) => setSiteReportSearch(e.target.value)}
                          className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-[11px] outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-gray-100/70 border-b border-gray-200 sticky top-0">
                          <tr className="h-8 text-[11px]">
                            <th className="px-4 font-semibold text-gray-600">Date</th>
                            <th className="px-4 font-semibold text-gray-600">Employee</th>
                            <th className="px-4 font-semibold text-gray-600">Site</th>
                            <th className="px-4 font-semibold text-gray-600 text-center">In Time</th>
                            <th className="px-4 font-semibold text-gray-600 text-center">Out Time</th>
                            <th className="px-4 font-semibold text-gray-600 text-center">Hours</th>
                            <th className="px-4 font-semibold text-gray-600 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-xs">
                          {siteReportData.detailedLogs
                            .filter(l => !selectedSiteReportSite || l.siteName === selectedSiteReportSite)
                            .filter(l => {
                              if (!siteReportSearch.trim()) return true
                              const q = siteReportSearch.toLowerCase()
                              return l.siteName.toLowerCase().includes(q) || l.employeeName.toLowerCase().includes(q)
                            })
                            .map((log, lIdx) => (
                              <tr key={log.id || `log-${lIdx}`} className="hover:bg-slate-50 transition-colors">
                                <td className="px-4 py-2 font-mono text-[11px] text-slate-700">{displayShortDate(log.date)}</td>
                                <td className="px-4 py-2 font-medium text-slate-900">{log.employeeName}</td>
                                <td className="px-4 py-2 font-semibold text-indigo-700">{log.siteName}</td>
                                <td className="px-4 py-2 text-center font-mono text-[11px] text-slate-600">{log.inTime || '—'}</td>
                                <td className="px-4 py-2 text-center font-mono text-[11px] text-slate-600">{log.outTime || '—'}</td>
                                <td className="px-4 py-2 text-center font-bold text-emerald-700">{log.hours ? `${log.hours.toFixed(1)}h` : '—'}</td>
                                <td className="px-4 py-2 text-center">
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                                    {log.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

          {/* Right Sidebar */}
          {reportsView !== 'excel' && (
            <div className="hidden xl:flex w-[280px] shrink-0 flex-col gap-4">
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Total Employees</p>
                <div className="mt-2 text-2xl font-semibold text-gray-900">{reportTotals.totalEmployees || 0}</div>
                <div className="text-[10px] text-gray-500 font-semibold mt-1">Active in range</div>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Present Today</p>
                <div className="mt-2 text-2xl font-semibold text-gray-900">{reportTotals.presentToday || 0}</div>
                <div className="text-[10px] text-indigo-600 font-semibold mt-1">
                  {reportTotals.totalEmployees ? `${Math.round((reportTotals.presentToday / reportTotals.totalEmployees) * 1000) / 10}%` : '0%'}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Absent Today</p>
                <div className="mt-2 text-2xl font-semibold text-gray-900">{reportTotals.absentToday || 0}</div>
                <div className="text-[10px] text-gray-500 font-semibold mt-1">Based on {displayShortDate(filterEndDate)}</div>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Avg Working Hours</p>
                <div className="mt-2 text-2xl font-semibold text-gray-900">
                  {reportTotals.avgWorkingHours ? `${reportTotals.avgWorkingHours.toFixed(1)}h` : '0h'}
                </div>
                <div className="text-[10px] text-gray-500 font-semibold mt-1">Standard Shift</div>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-gray-900">Team</p>
                  <span className="text-[10px] text-gray-400 font-bold uppercase">{activeEmployees.slice(0, 4).length} online</span>
                </div>
                <div className="mt-3 space-y-3">
                  {activeEmployees.slice(0, 4).map(emp => (
                    <div key={emp.id} className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full text-white text-[10px] font-bold flex items-center justify-center" style={{ backgroundColor: getAvatarColor(emp.id) }}>
                        {getInitials(emp.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold text-gray-800 truncate">{emp.name}</div>
                        <div className="text-[10px] text-gray-400 truncate">{emp.role || emp.designation || 'Employee'}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <button className="mt-4 w-full h-9 bg-emerald-600 text-white rounded-lg text-xs font-bold uppercase tracking-widest hover:bg-emerald-700 transition-all">
                  + Invite Member
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bulk Reset / Modify OT Modal */}
      {showBulkOtModal && (
        <Modal isOpen={true} onClose={() => setShowBulkOtModal(false)} title="Reset or Modify OT Time" size="lg">
          <div className="p-5 sm:p-6 space-y-4 bg-white">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-800 font-body">
                1. Choose OT Action
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: 'reset', label: 'Reset OT to 00:00' },
                  { id: 'custom', label: 'Set Custom OT (HH:MM)' },
                  { id: 'recalc', label: 'Recalculate from In/Out' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBulkOtAction(opt.id)}
                    className={`h-9 px-3 rounded-md border text-xs font-bold font-heading cursor-pointer ${
                      bulkOtAction === opt.id
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {bulkOtAction === 'custom' && (
                <div className="pt-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Custom OT Time (e.g. 02:00 or 01:30)
                  </label>
                  <input
                    type="text"
                    value={bulkOtValue}
                    onChange={(e) => setBulkOtValue(e.target.value)}
                    placeholder="02:00"
                    className="h-9 w-40 rounded-md border border-slate-200 bg-white px-3 text-sm font-mono text-slate-900 outline-none focus-visible:ring-1 focus-visible:ring-blue-600"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3">
              <label className="block text-sm font-medium text-slate-800 font-body">
                2. Apply To
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'all', label: 'All Present Employees' },
                  { id: 'selected', label: 'Specific Employees' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBulkOtScope(opt.id)}
                    className={`h-9 px-3 rounded-md border text-xs font-bold font-heading cursor-pointer ${
                      bulkOtScope === opt.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {bulkOtScope === 'selected' && (() => {
                const eligible = rows.filter(
                  (r) => r.employeeId && !r.isPlaceholder && !r.isAbsent && r.status !== 'SunHoliday' && r.status !== 'Off Day'
                )
                const allSelected = eligible.length > 0 && eligible.every((r) => bulkOtEmpIds.includes(r.employeeId))
                return (
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-600">Select Employees ({bulkOtEmpIds.length}/{eligible.length})</span>
                      <button
                        type="button"
                        onClick={() => setBulkOtEmpIds(allSelected ? [] : eligible.map((r) => r.employeeId))}
                        className="font-bold text-blue-600 cursor-pointer"
                      >
                        {allSelected ? 'Deselect All' : 'Select All'}
                      </button>
                    </div>
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                      {eligible.map((empRow) => {
                        const checked = bulkOtEmpIds.includes(empRow.employeeId)
                        return (
                          <label key={empRow.employeeId} className="flex items-center justify-between px-3 py-1.5 text-xs text-slate-800 cursor-pointer hover:bg-slate-50">
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setBulkOtEmpIds((prev) =>
                                    prev.includes(empRow.employeeId)
                                      ? prev.filter((id) => id !== empRow.employeeId)
                                      : [...prev, empRow.employeeId]
                                  )
                                }
                                className="h-3.5 w-3.5 rounded text-blue-600"
                              />
                              <span className="font-semibold">{empRow.name}</span>
                            </span>
                            <span className="font-mono text-slate-500">Current OT: {empRow.otHours || '00:00'}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowBulkOtModal(false)}
                className="h-9 px-4 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyBulkOt}
                disabled={bulkOtScope === 'selected' && bulkOtEmpIds.length === 0}
                className="h-9 px-6 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold font-heading disabled:opacity-50"
              >
                Apply OT Change
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Reset Warning Modal */}
      <Modal isOpen={showResetWarning} onClose={() => setShowResetWarning(false)} title="⚠️ Reset All Records">
        <div className="p-6">
          <div className="text-center mb-6">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <Trash2 size={28} className="text-red-600" />
            </div>
            <h3 className="text-lg font-bold text-gray-800 mb-2">Delete All Records?</h3>
            <p className="text-sm text-gray-500">
              This will permanently delete all {rows.length} attendance records for <strong>{formatDate(selectedDate)}</strong>.
            </p>
            <p className="text-xs text-red-500 mt-2 font-medium">This action cannot be undone.</p>
          </div>
          <div className="flex gap-3">
            <button 
              onClick={() => setShowResetWarning(false)} 
              className="flex-1 h-10 border border-gray-300 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-50 transition-all"
            >
              Cancel
            </button>
            <button 
              onClick={handleResetAll} 
              disabled={saving}
              className="flex-1 h-10 bg-red-600 text-white rounded-lg text-sm font-medium shadow-md hover:bg-red-700 transition-all disabled:opacity-50"
            >
              {saving ? 'Deleting...' : 'Yes, Delete All'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Warning Modal */}
      <Modal isOpen={showWarning} onClose={() => setShowWarning(false)} title="Conflict Detected">
        <div className="p-6 text-center">
          <div className="text-4xl mb-4">⚠️</div>
          <h3 className="text-lg font-semibold text-gray-800 mb-2">Records Already Exist</h3>
          <p className="text-sm text-gray-500 mb-6">Some employees already have attendance data for this date. Overwriting will replace their current logs.</p>
          <div className="flex gap-3">
            <button onClick={() => setShowWarning(false)} className="flex-1 h-10 border border-gray-200 rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-50">Abort</button>
            <button onClick={() => { setShowWarning(false); handleSubmit(); }} className="flex-1 h-10 bg-indigo-600 text-white rounded-lg text-sm font-medium shadow-md hover:bg-indigo-700">Overwrite</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!leaveOverrideTarget} onClose={() => { setLeaveOverrideTarget(null); setLeaveOverrideReason('') }} title="Approved Leave — Override Required">
        <div className="p-6">
          <div className="rounded-[12px] border border-indigo-100 bg-indigo-50/70 p-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-600">Protected attendance</p>
            <p className="mt-1 text-[14px] font-semibold text-slate-900">{leaveOverrideTarget?.name || 'Employee'} · {leaveOverrideTarget?.leaveCoverage?.leaveType || 'Approved'} leave</p>
            <p className="mt-1 text-[12px] leading-5 text-slate-600">{displayShortDate(selectedDate)} is currently covered by final approved leave. Any attendance change will be recorded as an audited override and the leave coverage will be preserved in its revision history.</p>
          </div>
          {canOverrideApprovedLeave ? <>
            <label className="mt-4 block"><span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Override reason <span className="text-red-500">*</span></span><textarea value={leaveOverrideReason} onChange={(event) => setLeaveOverrideReason(event.target.value)} rows={3} placeholder="Why should attendance replace approved leave?" className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" /></label>
            <div className="mt-5 flex gap-3"><button type="button" onClick={() => { setLeaveOverrideTarget(null); setLeaveOverrideReason('') }} className="flex-1 h-10 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50">Cancel</button><button type="button" onClick={confirmLeaveOverride} disabled={!leaveOverrideReason.trim()} className="flex-1 h-10 rounded-lg bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">Enable override</button></div>
          </> : <>
            <p className="mt-4 text-[12px] leading-5 text-slate-600">Only an HR or Admin user can override final approved leave. Ask an authorised user to make and document this change.</p>
            <button type="button" onClick={() => setLeaveOverrideTarget(null)} className="mt-5 h-10 w-full rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50">Close</button>
          </>}
        </div>
      </Modal>

      {/* Mark as Off Day / Absent Modal */}
      {statusModalTarget && (
        <div
          className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
          onClick={() => setStatusModalTarget(null)}
        >
          <div
            className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                  statusModalTarget.type === 'Half-Day' ? 'bg-amber-50 text-amber-600' :
                  statusModalTarget.type === 'Off Day' ? 'bg-blue-50 text-blue-600' : 'bg-red-50 text-red-600'
                }`}>
                  {statusModalTarget.type === 'Half-Day' ? <Clock size={18} /> :
                   statusModalTarget.type === 'Off Day' ? <CalendarOff size={18} /> : <UserX size={18} />}
                </div>
                <div>
                  <h3 className="font-heading font-bold text-base text-slate-900">
                    Mark as {statusModalTarget.type}
                  </h3>
                  <p className="font-body text-xs text-slate-500">
                    {statusModalTarget.employeeName} · {displayDate(selectedDate)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStatusModalTarget(null)}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Reason <span className="text-red-500">*</span>
                </label>
                {/* Presets */}
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {(statusModalTarget.type === 'Half-Day'
                    ? ['First Half Off', 'Second Half Off', 'Personal Work', 'Health Issue', 'Emergency']
                    : statusModalTarget.type === 'Off Day'
                      ? ['Weekly Off', 'Comp Off', 'Shift Off', 'Festival Off', 'Personal Off']
                      : ['Casual Leave', 'Sick / Medical', 'Unplanned Absence', 'Personal Emergency']
                  ).map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setModalReason(preset)}
                      className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition-all ${
                        modalReason === preset
                          ? statusModalTarget.type === 'Half-Day'
                            ? 'bg-amber-100 text-amber-700 border border-amber-300 font-semibold'
                            : statusModalTarget.type === 'Off Day'
                              ? 'bg-blue-100 text-blue-700 border border-blue-300 font-semibold'
                              : 'bg-red-100 text-red-700 border border-red-300 font-semibold'
                          : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={modalReason}
                  onChange={(e) => setModalReason(e.target.value)}
                  placeholder={statusModalTarget.type === 'Half-Day' ? "e.g. First Half Off, Personal Work" : statusModalTarget.type === 'Off Day' ? "e.g. Weekly Off, Comp Off" : "e.g. Sick Leave, Personal Emergency"}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Remarks / Notes <span className="text-slate-400 text-xs font-normal">(Optional)</span>
                </label>
                <textarea
                  value={modalRemarks}
                  onChange={(e) => setModalRemarks(e.target.value)}
                  rows={3}
                  placeholder="Additional remarks or notes..."
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none resize-none"
                />
              </div>

              {statusModalTarget.type === 'Half-Day' && (
                <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-800 flex items-start gap-2">
                  <span className="font-bold">ℹ️</span>
                  <span>
                    Marking as <strong>Half-Day</strong> records 0.5 worked day and 0.5 LOP day in payroll. Overtime is reset to 0:00.
                  </span>
                </div>
              )}
              {statusModalTarget.type === 'Off Day' && (
                <div className="rounded-lg bg-blue-50/70 border border-blue-100 p-3 text-xs text-blue-800 flex items-start gap-2">
                  <span className="font-bold">ℹ️</span>
                  <span>
                    Marking as <strong>Off Day</strong> designates this date as an authorized non-working day for this employee. Punch times will be cleared and this will count towards paid off-days without Loss of Pay.
                  </span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/50">
              <button
                type="button"
                onClick={() => setStatusModalTarget(null)}
                className="h-9 px-4 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors font-body"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveStatusModal}
                disabled={saving || !modalReason.trim()}
                className="h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? 'Saving...' : 'Save Record'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Per-Employee Status Reset Confirmation Modal */}
      {statusResetConfirm && (
        <div
          className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150"
          onClick={() => setStatusResetConfirm(null)}
        >
          <div
            className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={18} />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-base text-slate-900">
                    Reset Attendance Data?
                  </h3>
                  <p className="font-body text-xs text-slate-500">
                    {statusResetConfirm.name} · {displayDate(selectedDate)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStatusResetConfirm(null)}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 font-body">
              <p className="text-xs text-slate-600 leading-relaxed">
                Marking <strong className="text-slate-800">{statusResetConfirm.name}</strong> as <strong className="text-slate-900">{statusResetConfirm.newStatus}</strong> will reset the following recorded entries:
              </p>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
                {statusResetConfirm.inTime && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium">In Time</span>
                    <span className="font-mono font-semibold text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200">
                      {formatTimeDisplay(statusResetConfirm.inTime)}
                    </span>
                  </div>
                )}
                {statusResetConfirm.outTime && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium">Out Time</span>
                    <span className="font-mono font-semibold text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200">
                      {formatTimeDisplay(statusResetConfirm.outTime)}
                    </span>
                  </div>
                )}
                {statusResetConfirm.otHours && statusResetConfirm.otHours !== '00:00' && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium">OT Hours</span>
                    <span className="font-mono font-semibold text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200">
                      {statusResetConfirm.otHours}
                    </span>
                  </div>
                )}
                {statusResetConfirm.newStatus === 'Absent' && statusResetConfirm.remarks && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium">Sites / Remarks</span>
                    <span className="font-medium text-slate-800 max-w-[200px] truncate" title={statusResetConfirm.remarks}>
                      {statusResetConfirm.remarks}
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-amber-50 border border-amber-200/80 p-3 text-xs text-amber-900 flex items-start gap-2">
                <span className="shrink-0 text-amber-600 font-bold">⚠️</span>
                <span>
                  Are you sure you want to reset this employee's timings and mark as <strong>{statusResetConfirm.newStatus}</strong>?
                </span>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2.5 px-6 py-4 bg-slate-50 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setStatusResetConfirm(null)}
                className="h-9 px-4 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold font-body transition-colors"
              >
                Cancel (Keep Timings)
              </button>
              <button
                type="button"
                onClick={() => {
                  const { empId, newStatus } = statusResetConfirm
                  setStatusResetConfirm(null)
                  executeStatusChange(empId, newStatus)
                }}
                className="h-9 px-5 bg-red-600 hover:bg-red-700 text-white rounded-md text-xs font-bold font-heading shadow-sm active:scale-[0.98] transition-all"
              >
                Yes, Reset & Mark {statusResetConfirm.newStatus}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Site Timings Modal */}
      {siteTimingsModalRow && (
        <div className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6" onClick={() => setSiteTimingsModalRow(null)}>
          <div
            className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <MapPin size={18} />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-base text-slate-900">
                    {remarksLabel || 'Site'} Visit Timings
                  </h3>
                  <p className="font-body text-xs text-slate-500">
                    {siteTimingsModalRow.name} · {formatDate(selectedDate)} (Shift: {formatTimeDisplay(siteTimingsModalRow.inTime) || '—'} to {formatTimeDisplay(siteTimingsModalRow.outTime) || '—'})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSiteTimingsModalRow(null)}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            {(() => {
              const shiftHours = calcVisitDurationHours(siteTimingsModalRow.inTime, siteTimingsModalRow.outTime, false)
              const totalSiteHours = siteVisitsDraft.reduce((acc, v) => acc + calcVisitDurationHours(v.inTime, v.outTime, v.isOvernight), 0)
              const isExceeding = shiftHours > 0 && totalSiteHours > shiftHours
              const diffHours = (totalSiteHours - shiftHours).toFixed(2)
              const diffMinutes = Math.round((totalSiteHours - shiftHours) * 60)

              return (
                <div className="p-6 space-y-4 max-h-[65vh] overflow-y-auto pb-56">
                  <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-xl text-xs text-blue-800 font-body">
                    Enter In-Time and Out-Time for each visited site. You can type shortcuts like <span className="font-semibold font-mono">900a</span>, <span className="font-semibold font-mono">9a</span>, <span className="font-semibold font-mono">1130p</span>, or toggle <span className="font-semibold font-mono">AM / PM</span>.
                  </div>

                  {isExceeding && (
                    <div className="p-3 bg-amber-50 border border-amber-200/90 rounded-xl text-xs text-amber-800 font-body flex items-start gap-2.5">
                      <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold font-heading text-amber-900">
                          Total site hours ({totalSiteHours.toFixed(2)}h) exceed shift duration ({shiftHours.toFixed(2)}h) by {diffMinutes >= 60 ? `${diffHours} hrs` : `${diffMinutes} mins`}
                        </div>
                        <div className="text-[11px] text-amber-700 mt-0.5">
                          Allowed for travel/overtime; both total attendance and site-specific hours will be preserved in reports.
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    {siteVisitsDraft.map((visit, vIdx) => {
                      const duration = calcVisitDurationHours(visit.inTime, visit.outTime, visit.isOvernight)
                      const isHighlighted = activeModalSite && visit.siteName?.trim().toLowerCase() === activeModalSite.trim().toLowerCase()
                      const outExceedsShiftEnd = visit.outTime && siteTimingsModalRow.outTime && !visit.isOvernight && visit.outTime > siteTimingsModalRow.outTime

                      return (
                        <div
                          key={`${visit.siteName}-${vIdx}`}
                          className={`p-3.5 bg-slate-50/80 rounded-xl border transition-all space-y-2.5 ${
                            isHighlighted
                              ? 'border-blue-300 ring-2 ring-blue-500/20 bg-white'
                              : 'border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5 font-heading font-bold text-xs text-slate-800">
                              <MapPin size={14} className="text-blue-600" />
                              <span className="truncate">{visit.siteName}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {visit.isOvernight && (
                                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded font-mono">
                                  🌙 (+1d)
                                </span>
                              )}
                              <span className="text-[11px] font-semibold font-mono text-blue-700 bg-blue-100/60 px-2 py-0.5 rounded">
                                {duration > 0 ? `${duration} hrs` : '0 hrs'}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3 pt-1">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1 font-body">
                                In Time
                              </label>
                              <ModalTimeInput
                                value={visit.inTime || ''}
                                onChange={(val) => handleDraftTimeChange(vIdx, 'inTime', val)}
                                placeholder="09:00 AM"
                                backgroundColor="#e8f4f8"
                                field="inTime"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1 font-body">
                                Out Time
                              </label>
                              <ModalTimeInput
                                value={visit.outTime || ''}
                                onChange={(val) => handleDraftTimeChange(vIdx, 'outTime', val)}
                                placeholder="06:00 PM"
                                backgroundColor="#fff4e8"
                                field="outTime"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                            <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={!!visit.isOvernight}
                                onChange={(e) => handleToggleOvernight(vIdx, e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span className="text-[11px] font-medium text-slate-600">
                                Overnight visit (ends next day)
                              </span>
                            </label>

                            {outExceedsShiftEnd && (
                              <span className="text-[10px] text-amber-700 font-medium bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded">
                                Exceeds shift out ({formatTimeDisplay(siteTimingsModalRow.outTime)})
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Summary Stats */}
                  <div className="p-3 bg-slate-100 rounded-xl flex items-center justify-between text-xs text-slate-700 font-medium">
                    <div className="flex items-center gap-2">
                      <span>Total Site Hours:</span>
                      <span className="font-bold text-slate-900 font-mono">
                        {totalSiteHours.toFixed(2)} hrs
                      </span>
                    </div>
                    {shiftHours > 0 && (
                      <div className="text-[11px] text-slate-500 font-mono">
                        Shift: {shiftHours.toFixed(2)} hrs
                      </div>
                    )}
                  </div>
                </div>
              )
            })()}

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/50">
              <button
                type="button"
                onClick={() => setSiteTimingsModalRow(null)}
                className="h-9 px-4 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-sm font-medium font-body transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSiteTimings}
                className="h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm active:scale-[0.98] transition-all"
              >
                Save Timings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
