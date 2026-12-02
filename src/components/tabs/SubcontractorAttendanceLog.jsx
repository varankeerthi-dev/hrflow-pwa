import React, { useState, useEffect, useMemo, useRef } from 'react'
import DatePicker from 'react-datepicker'
import 'react-datepicker/dist/react-datepicker.css'
import { format, parseISO } from 'date-fns'
import { useAuth } from '../../hooks/useAuth'
import { useSubcontractors, resolveContractorDailyRate } from '../../hooks/useSubcontractors'
import { useSubcontractorLogs } from '../../hooks/useSubcontractorLogs'
import { calcOT } from '../../hooks/useAttendance'
import TimePicker from '../ui/TimePicker'
import TimeEditableCell from '../ui/TimeEditableCell'
import RemarksDropdown from '../ui/RemarksDropdown'
import Spinner from '../ui/Spinner'
import Modal from '../ui/Modal'
import { formatINR } from '../../lib/salaryUtils'
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Check,
  Copy,
  Search,
  X,
  Building2,
  User,
  Users,
  Utensils,
  Fuel,
  HardHat,
  AlertTriangle
} from 'lucide-react'

function formatDateForInput(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function createEmptyLogRow(dateStr) {
  return {
    id: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    date: dateStr,
    subcontractorId: '',
    subcontractorName: '',
    contractorType: 'individual',
    status: 'Present',
    manpowerCount: 1,
    dailyRate: '',
    rateManual: false,
    otManual: false,
    selectedWorkers: [],
    inTime: '',
    outTime: '',
    otHours: '00:00',
    remarks: '',
    siteVisits: [],
    foodAllowance: false,
    foodAllowanceAmount: '',
    petrolAllowance: false,
    petrolAllowanceAmount: '',
    deductAllowancesFromPayable: false
  }
}

function SubcontractorCopyPopover({
  sourceRow,
  targetRows,
  copyFields,
  setCopyFields,
  selectedTargetRowIds,
  setSelectedTargetRowIds,
  onApply,
  onClose,
  placement = 'right'
}) {
  const popoverRef = useRef(null)

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!popoverRef.current || popoverRef.current.offsetParent === null) return
      if (!popoverRef.current.contains(event.target)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [onClose])

  const allSelected =
    targetRows.length > 0 && targetRows.every((r) => selectedTargetRowIds.includes(r.id))

  const toggleAll = () => {
    if (allSelected) {
      setSelectedTargetRowIds([])
    } else {
      setSelectedTargetRowIds(targetRows.map((r) => r.id))
    }
  }

  const toggleOne = (id) => {
    setSelectedTargetRowIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const hasAnyFieldChecked = copyFields.inTime || copyFields.outTime || copyFields.remarks
  const posClass =
    placement === 'left'
      ? 'right-full mr-2 top-0'
      : 'left-full ml-2 top-0'

  return (
    <div
      ref={popoverRef}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`absolute ${posClass} z-[1000] w-[260px] rounded-xl border border-slate-200 bg-white p-3 shadow-xl font-body`}
    >
      <div className="flex items-start justify-between border-b border-slate-100 pb-2 mb-2">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-wider text-blue-600 font-heading">
            Copy Attendance Details To
          </p>
          <p className="text-[11px] font-medium text-slate-600 truncate">
            From: {sourceRow?.subcontractorName || 'Row'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
          aria-label="Close copy popup"
        >
          <X size={14} />
        </button>
      </div>

      {/* Field checkboxes */}
      <div className="grid grid-cols-3 gap-1.5 mb-2.5 rounded-lg border border-blue-100 bg-blue-50/40 p-1.5">
        <label className="flex items-center gap-1 text-[10px] font-bold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={copyFields.inTime}
            disabled={!sourceRow?.inTime}
            onChange={(e) => setCopyFields((f) => ({ ...f, inTime: e.target.checked }))}
            className="h-3 w-3 rounded text-blue-600"
          />
          <span>In Time</span>
        </label>
        <label className="flex items-center gap-1 text-[10px] font-bold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={copyFields.outTime}
            disabled={!sourceRow?.outTime}
            onChange={(e) => setCopyFields((f) => ({ ...f, outTime: e.target.checked }))}
            className="h-3 w-3 rounded text-blue-600"
          />
          <span>Out Time</span>
        </label>
        <label className="flex items-center gap-1 text-[10px] font-bold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={copyFields.remarks}
            disabled={!sourceRow?.remarks?.trim()}
            onChange={(e) => setCopyFields((f) => ({ ...f, remarks: e.target.checked }))}
            className="h-3 w-3 rounded text-blue-600"
          />
          <span>Site</span>
        </label>
      </div>

      {targetRows.length === 0 ? (
        <p className="text-[11px] text-slate-500 py-2 px-1">
          Add more sub-contractor rows first (or use <strong>Bulk Add Site</strong> above to add a whole team to one site).
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between mb-1.5 px-1">
            <span className="text-[10px] font-semibold text-slate-500">
              Select target rows ({targetRows.length})
            </span>
            <button
              type="button"
              onClick={toggleAll}
              className="text-[10px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>
          <div className="max-h-[160px] overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 mb-2.5">
            {targetRows.map((target) => {
              const selected = selectedTargetRowIds.includes(target.id)
              return (
                <label
                  key={target.id}
                  className={`flex items-center gap-2 px-2.5 py-1.5 cursor-pointer text-xs transition-colors ${
                    selected ? 'bg-blue-50/70 font-semibold text-slate-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => toggleOne(target.id)}
                    className="h-3.5 w-3.5 rounded text-blue-600"
                  />
                  <span className="truncate flex-1">{target.subcontractorName}</span>
                  <span className="text-[9.5px] uppercase font-semibold text-slate-400">
                    {target.contractorType === 'company' ? 'Firm' : 'Indiv.'}
                  </span>
                </label>
              )
            })}
          </div>
        </>
      )}

      <button
        type="button"
        onClick={onApply}
        disabled={!hasAnyFieldChecked || selectedTargetRowIds.length === 0}
        className="h-8 w-full rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold font-heading flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
      >
        <Copy size={12} />
        <span>Apply ({selectedTargetRowIds.length})</span>
      </button>
    </div>
  )
}

export default function SubcontractorAttendanceLog({
  siteConfig,
  remarksOptions,
  onAddRemarkOption,
  isHolidayDate
}) {
  const { user } = useAuth()
  const {
    subcontractors,
    activeSubcontractors,
    subcontractorNames,
    loading: subsLoading
  } = useSubcontractors(user?.orgId, user)
  const {
    logs,
    loading: logsLoading,
    saveLogsForDate,
    deleteLogsByDate
  } = useSubcontractorLogs(user?.orgId, user)

  const todayDateStr = formatDateForInput(new Date())
  const [selectedDate, setSelectedDate] = useState(todayDateStr)
  const [rows, setRows] = useState([])
  const [existingIdsForDate, setExistingIdsForDate] = useState([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)
  const [showInPickerId, setShowInPickerId] = useState(null)
  const [showOutPickerId, setShowOutPickerId] = useState(null)
  const [showResetConfirm, setShowResetConfirm] = useState(false)

  // Copy Time / Site state (desktop inline popover + mobile modal)
  const [copyContext, setCopyContext] = useState(null) // { rowId, anchor: 'time' | 'remarks', isMobile: boolean }
  const [copyFields, setCopyFields] = useState({ inTime: true, outTime: true, remarks: false })
  const [selectedTargetRowIds, setSelectedTargetRowIds] = useState([])

  // Bulk Add Site Team modal state
  const [showBulkModal, setShowBulkModal] = useState(false)
  const [bulkSearch, setBulkSearch] = useState('')
  const [bulkTypeFilter, setBulkTypeFilter] = useState('all') // 'all' | 'individual' | 'company'
  const [bulkSelectedKeys, setBulkSelectedKeys] = useState([])
  const [bulkManpowerMap, setBulkManpowerMap] = useState({})
  const [bulkForm, setBulkForm] = useState({
    inTime: '09:00',
    outTime: '18:00',
    remarks: '',
    foodAllowance: false,
    foodAllowanceAmount: '',
    petrolAllowance: false,
    petrolAllowanceAmount: ''
  })
  const [showBulkInPicker, setShowBulkInPicker] = useState(false)
  const [showBulkOutPicker, setShowBulkOutPicker] = useState(false)

  const isFutureDate = (dateInput) => {
    const targetStr = typeof dateInput === 'string' ? dateInput : formatDateForInput(dateInput)
    return targetStr > formatDateForInput(new Date())
  }
  const isSelectedFutureDate = isFutureDate(selectedDate)

  const subcontractorById = useMemo(() => {
    const map = new Map()
    subcontractors.forEach((s) => map.set(s.id, s))
    return map
  }, [subcontractors])

  // Hydrate rows whenever selectedDate or saved logs change (unless actively edited unsaved)
  useEffect(() => {
    const dayLogs = logs.filter((l) => l.date === selectedDate)
    const ids = dayLogs.map((l) => l.id).filter(Boolean)
    setExistingIdsForDate(ids)
    if (!dirty) {
      if (dayLogs.length > 0) {
        setRows(
          dayLogs.map((l) => {
            const prof = subcontractorById.get(l.subcontractorId)
            const resolvedFallback = prof ? resolveContractorDailyRate(prof, l.remarks) : 0
            const storedRate = l.dailyRate != null && l.dailyRate !== '' ? Number(l.dailyRate) : resolvedFallback
            return {
              id: l.id,
              date: l.date,
              subcontractorId: l.subcontractorId || '',
              subcontractorName: l.subcontractorName || '',
              contractorType: l.contractorType === 'company' ? 'company' : 'individual',
              status: ['Present', 'Half-Day', 'Absent'].includes(l.status) ? l.status : (l.isAbsent ? 'Absent' : 'Present'),
              manpowerCount: l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1,
              dailyRate: storedRate > 0 ? String(storedRate) : '',
              rateManual: Boolean(l.rateManual),
              otManual: Boolean(l.otManual),
              selectedWorkers: Array.isArray(l.selectedWorkers) ? l.selectedWorkers : [],
              inTime: l.inTime || '',
              outTime: l.outTime || '',
              otHours: l.otHours || '00:00',
              remarks: l.remarks || '',
              siteVisits: Array.isArray(l.siteVisits) ? l.siteVisits : [],
              foodAllowance: Boolean(l.foodAllowance),
              foodAllowanceAmount: l.foodAllowanceAmount != null && l.foodAllowanceAmount !== 0 ? String(l.foodAllowanceAmount) : '',
              petrolAllowance: Boolean(l.petrolAllowance),
              petrolAllowanceAmount: l.petrolAllowanceAmount != null && l.petrolAllowanceAmount !== 0 ? String(l.petrolAllowanceAmount) : '',
              deductAllowancesFromPayable: Boolean(l.deductAllowancesFromPayable)
            }
          })
        )
      } else {
        setRows([createEmptyLogRow(selectedDate)])
      }
    }
  }, [selectedDate, logs, dirty, subcontractorById])

  const changeDate = (nextStr) => {
    if (isFutureDate(nextStr)) return
    setDirty(false)
    setSavedNotice(false)
    setSelectedDate(nextStr)
  }

  const unprofiledLegacyOptions = useMemo(() => {
    const profileNames = new Set(subcontractors.map((s) => String(s.name || '').trim().toLowerCase()))
    return (subcontractorNames || [])
      .filter((name) => name && !profileNames.has(name.trim().toLowerCase()))
      .map((name) => ({
        id: `legacy:${name.trim()}`,
        name: name.trim(),
        salutation: '',
        contractorType: 'individual',
        status: 'Active',
        isLegacy: true
      }))
  }, [subcontractors, subcontractorNames])

  const getRowSelectValue = (row) => {
    if (row.subcontractorId) return row.subcontractorId
    if (row.subcontractorName?.trim()) return `legacy:${row.subcontractorName.trim()}`
    return ''
  }

  const getDropdownListForRow = (row, profile) => {
    const list = [...activeSubcontractors, ...unprofiledLegacyOptions]
    if (profile && profile.status === 'Inactive') {
      list.unshift(profile)
    } else if (!row.subcontractorId && row.subcontractorName?.trim()) {
      const legacyVal = `legacy:${row.subcontractorName.trim()}`
      if (!list.some((item) => item.id === legacyVal)) {
        list.unshift({
          id: legacyVal,
          name: row.subcontractorName.trim(),
          salutation: '',
          contractorType: row.contractorType === 'company' ? 'company' : 'individual',
          status: 'Active',
          isLegacy: true
        })
      }
    }
    return list
  }

  const openCopyForRow = (row, anchor = 'time', isMobile = false) => {
    if (!row) return
    const otherPopulated = rows.filter(
      (r) => r.id !== row.id && (r.subcontractorId || r.subcontractorName?.trim())
    )
    if (anchor === 'time') {
      setCopyFields({
        inTime: Boolean(row.inTime),
        outTime: Boolean(row.outTime),
        remarks: false
      })
    } else {
      setCopyFields({
        inTime: false,
        outTime: false,
        remarks: Boolean(row.remarks?.trim())
      })
    }
    setSelectedTargetRowIds(otherPopulated.map((r) => r.id))
    setCopyContext({ rowId: row.id, anchor, isMobile })
  }

  const closeCopyPopover = () => {
    setCopyContext(null)
    setSelectedTargetRowIds([])
  }

  const applyCopyToTargets = () => {
    if (!copyContext || selectedTargetRowIds.length === 0) return
    const sourceRow = rows.find((r) => r.id === copyContext.rowId)
    if (!sourceRow) return

    setDirty(true)
    setSavedNotice(false)
    setRows((prev) =>
      prev.map((r) => {
        if (!selectedTargetRowIds.includes(r.id)) return r
        const next = { ...r }
        if (copyFields.inTime && sourceRow.inTime) next.inTime = sourceRow.inTime
        if (copyFields.outTime && sourceRow.outTime) next.outTime = sourceRow.outTime
        if (copyFields.inTime || copyFields.outTime) {
          next.otHours = calcOT(next.inTime, next.outTime, selectedDate, selectedDate, 8)
        }
        if (copyFields.remarks && sourceRow.remarks?.trim()) {
          next.remarks = sourceRow.remarks
          next.siteVisits = Array.isArray(sourceRow.siteVisits) ? sourceRow.siteVisits : []
          if (!next.rateManual && next.subcontractorId) {
            const prof = subcontractorById.get(next.subcontractorId)
            const autoRate = resolveContractorDailyRate(prof, sourceRow.remarks)
            if (autoRate > 0) next.dailyRate = String(autoRate)
          }
        }
        return next
      })
    )
    closeCopyPopover()
  }

  const bulkCatalogOptions = useMemo(() => {
    const active = activeSubcontractors.map((s) => ({
      key: `id:${s.id}`,
      subcontractorId: s.id,
      name: s.name.trim(),
      salutation: s.salutation || '',
      contractorType: s.contractorType === 'company' ? 'company' : 'individual',
      specialization: s.specialization || '',
      isLegacy: false
    }))
    const legacy = unprofiledLegacyOptions.map((s) => ({
      key: s.id,
      subcontractorId: '',
      name: s.name,
      salutation: '',
      contractorType: 'individual',
      specialization: '',
      isLegacy: true
    }))
    return [...active, ...legacy]
  }, [activeSubcontractors, unprofiledLegacyOptions])

  const filteredBulkOptions = useMemo(() => {
    const q = bulkSearch.trim().toLowerCase()
    return bulkCatalogOptions.filter((opt) => {
      if (bulkTypeFilter !== 'all' && opt.contractorType !== bulkTypeFilter) return false
      if (!q) return true
      return (
        opt.name.toLowerCase().includes(q) ||
        opt.specialization.toLowerCase().includes(q)
      )
    })
  }, [bulkCatalogOptions, bulkSearch, bulkTypeFilter])

  const openBulkModal = () => {
    if (isSelectedFutureDate) return
    setBulkSearch('')
    setBulkTypeFilter('all')
    setBulkSelectedKeys([])
    setBulkManpowerMap({})
    setBulkForm({
      inTime: '09:00',
      outTime: '18:00',
      remarks: '',
      foodAllowance: false,
      foodAllowanceAmount: '',
      petrolAllowance: false,
      petrolAllowanceAmount: ''
    })
    setShowBulkInPicker(false)
    setShowBulkOutPicker(false)
    setShowBulkModal(true)
  }

  const handleApplyBulkAdd = () => {
    if (bulkSelectedKeys.length === 0) return
    const selectedItems = bulkCatalogOptions.filter((opt) => bulkSelectedKeys.includes(opt.key))
    if (selectedItems.length === 0) return

    const sharedOt = calcOT(bulkForm.inTime, bulkForm.outTime, selectedDate, selectedDate, 8)
    const newRows = selectedItems.map((item, index) => {
      const prof = item.subcontractorId ? subcontractorById.get(item.subcontractorId) : null
      const resolvedRate = prof ? resolveContractorDailyRate(prof, bulkForm.remarks) : 0
      return {
        id: `tmp_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
        date: selectedDate,
        subcontractorId: item.subcontractorId,
        subcontractorName: item.name,
        contractorType: item.contractorType,
        manpowerCount:
          item.contractorType === 'company'
            ? Math.max(1, parseInt(bulkManpowerMap[item.key] || '1', 10) || 1)
            : 1,
        dailyRate: resolvedRate > 0 ? String(resolvedRate) : '',
        rateManual: false,
        selectedWorkers: [],
        inTime: bulkForm.inTime || '',
        outTime: bulkForm.outTime || '',
        otHours: sharedOt,
        remarks: bulkForm.remarks || '',
        siteVisits: [],
        foodAllowance: Boolean(bulkForm.foodAllowance),
        foodAllowanceAmount: bulkForm.foodAllowance ? String(bulkForm.foodAllowanceAmount || '') : '',
        petrolAllowance: Boolean(bulkForm.petrolAllowance),
        petrolAllowanceAmount: bulkForm.petrolAllowance ? String(bulkForm.petrolAllowanceAmount || '') : ''
      }
    })

    setDirty(true)
    setSavedNotice(false)
    setRows((prev) => {
      const populated = prev.filter((r) => r.subcontractorId || r.subcontractorName?.trim())
      return [...populated, ...newRows]
    })
    setShowBulkModal(false)
  }

  const updateRow = (rowId, field, value) => {
    setDirty(true)
    setSavedNotice(false)
    const targetRow = rows.find((r) => r.id === rowId)
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row
        const updated = { ...row, [field]: value }
        if (field === 'status' && value === 'Absent') {
          updated.inTime = ''
          updated.outTime = ''
          updated.otHours = '00:00'
          updated.otManual = false
          updated.foodAllowance = false
          updated.petrolAllowance = false
        }
        if (field === 'dailyRate') {
          updated.rateManual = value !== ''
        }
        if (field === 'otHours') {
          updated.otManual = true
        }
        if (field === 'remarks' && !updated.rateManual && updated.subcontractorId) {
          const prof = subcontractorById.get(updated.subcontractorId)
          const resolvedRate = resolveContractorDailyRate(prof, value)
          updated.dailyRate = resolvedRate > 0 ? String(resolvedRate) : ''
        }
        if (field === 'inTime' || field === 'outTime') {
          updated.otManual = false
          updated.otHours = calcOT(
            updated.inTime,
            updated.outTime,
            selectedDate,
            selectedDate,
            8
          )
        }
        return updated
      })
    )
    // Auto-prompt to copy In/Out Time to other rows when Out Time is entered on desktop
    if (field === 'outTime' && value && targetRow) {
      const otherPopulated = rows.filter(
        (r) => r.id !== rowId && (r.subcontractorId || r.subcontractorName?.trim())
      )
      if (otherPopulated.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 768) {
        setCopyFields({
          inTime: Boolean(targetRow.inTime),
          outTime: true,
          remarks: Boolean(targetRow.remarks?.trim())
        })
        setSelectedTargetRowIds(otherPopulated.map((r) => r.id))
        setCopyContext({ rowId, anchor: 'time', isMobile: false })
      }
    }
  }

  const handleSelectContractor = (rowId, subId) => {
    setDirty(true)
    setSavedNotice(false)
    if (String(subId || '').startsWith('legacy:')) {
      const legacyName = subId.slice(7).trim()
      setRows((prev) =>
        prev.map((row) =>
          row.id === rowId
            ? {
                ...row,
                subcontractorId: '',
                subcontractorName: legacyName,
                contractorType: 'individual',
                manpowerCount: 1,
                selectedWorkers: []
              }
            : row
        )
      )
      return
    }
    const found = activeSubcontractors.find((s) => s.id === subId) || subcontractorById.get(subId)
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row
        if (!found) {
          return {
            ...row,
            subcontractorId: '',
            subcontractorName: '',
            contractorType: 'individual',
            manpowerCount: 1,
            selectedWorkers: []
          }
        }
        const isCompany = found.contractorType === 'company'
        const resolvedRate = resolveContractorDailyRate(found, row.remarks)
        return {
          ...row,
          subcontractorId: found.id,
          subcontractorName: found.name,
          contractorType: isCompany ? 'company' : 'individual',
          manpowerCount: isCompany ? Math.max(1, row.manpowerCount || 1) : 1,
          dailyRate: resolvedRate > 0 ? String(resolvedRate) : '',
          rateManual: false,
          selectedWorkers: []
        }
      })
    )
  }

  const toggleCompanyWorker = (rowId, workerName) => {
    setDirty(true)
    setSavedNotice(false)
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row
        const current = Array.isArray(row.selectedWorkers) ? row.selectedWorkers : []
        const exists = current.includes(workerName)
        const nextWorkers = exists
          ? current.filter((w) => w !== workerName)
          : [...current, workerName]
        return {
          ...row,
          selectedWorkers: nextWorkers,
          manpowerCount: nextWorkers.length > 0 ? Math.max(nextWorkers.length, Number(row.manpowerCount || 1)) : row.manpowerCount
        }
      })
    )
  }

  const handleAddRow = () => {
    if (isSelectedFutureDate) return
    setDirty(true)
    setRows((prev) => [...prev, createEmptyLogRow(selectedDate)])
  }

  const handleRemoveRow = (rowId) => {
    setDirty(true)
    setRows((prev) => {
      const next = prev.filter((r) => r.id !== rowId)
      return next.length > 0 ? next : [createEmptyLogRow(selectedDate)]
    })
  }

  const handleSave = async () => {
    if (isSelectedFutureDate) {
      alert('Sub-contractor logs cannot be entered for future dates.')
      return
    }
    const validRows = rows.filter((r) => r.subcontractorId || r.subcontractorName?.trim())
    if (validRows.length === 0 && existingIdsForDate.length === 0) {
      alert('Please select at least one active sub-contractor before saving.')
      return
    }
    setSaving(true)
    try {
      await saveLogsForDate(selectedDate, validRows, existingIdsForDate)
      setDirty(false)
      setSavedNotice(true)
      setTimeout(() => setSavedNotice(false), 3000)
    } catch (err) {
      console.error('Error saving subcontractor logs:', err)
      alert(err.message || 'Failed to save sub-contractor logs')
    } finally {
      setSaving(false)
    }
  }

  const handleConfirmReset = async () => {
    setSaving(true)
    try {
      await deleteLogsByDate(selectedDate)
      setDirty(false)
      setRows([createEmptyLogRow(selectedDate)])
      setShowResetConfirm(false)
    } catch (err) {
      console.error('Failed to reset logs:', err)
      alert(err.message || 'Failed to reset logs')
    } finally {
      setSaving(false)
    }
  }

  const summaryStats = useMemo(() => {
    const valid = rows.filter((r) => r.subcontractorId || r.subcontractorName?.trim())
    const presentRows = valid.filter((r) => r.status !== 'Absent')
    const absentCount = valid.filter((r) => r.status === 'Absent').length
    const totalEntries = presentRows.length
    const totalManpower = presentRows.reduce(
      (sum, r) => sum + (r.contractorType === 'company' ? Math.max(1, parseInt(r.manpowerCount || 1, 10) || 1) : 1),
      0
    )
    const totalFood = presentRows.reduce(
      (sum, r) => sum + (r.foodAllowance ? Math.max(0, Number(r.foodAllowanceAmount || 0)) : 0),
      0
    )
    const totalPetrol = presentRows.reduce(
      (sum, r) => sum + (r.petrolAllowance ? Math.max(0, Number(r.petrolAllowanceAmount || 0)) : 0),
      0
    )
    return { totalEntries, absentCount, totalManpower, totalFood, totalPetrol }
  }, [rows])

  const formatDayOt = (otStr) => {
    if (!otStr || otStr === '00:00') return '—'
    const [h, m] = otStr.split(':').map(Number)
    const totalMins = (h || 0) * 60 + (m || 0)
    return totalMins >= 30 ? otStr : '—'
  }

  return (
    <div className="flex flex-col h-full gap-3 bg-white font-body">
      {/* Top Bar: Date Selector & Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-3.5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
          <div className="flex items-center justify-between bg-slate-50 rounded-lg p-1 border border-slate-200 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                const nd = parseISO(selectedDate)
                nd.setDate(nd.getDate() - 1)
                changeDate(formatDateForInput(nd))
              }}
              className="h-9 w-9 flex items-center justify-center hover:bg-white hover:shadow-xs rounded-md text-slate-600 transition-all cursor-pointer"
              aria-label="Previous day"
            >
              <ChevronLeft size={16} />
            </button>

            <DatePicker
              selected={parseISO(selectedDate)}
              onChange={(date) => {
                if (date && !isFutureDate(date)) changeDate(formatDateForInput(date))
              }}
              maxDate={new Date()}
              dateFormat="dd MMM yyyy"
              popperClassName="z-[99999]"
              popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
              dayStyle={(date) => (isHolidayDate && isHolidayDate(date) ? { color: '#dc2626' } : {})}
              customInput={
                <button
                  type="button"
                  className="font-semibold text-sm text-slate-800 h-9 flex-1 sm:flex-initial flex items-center justify-center px-3 cursor-pointer hover:bg-white hover:shadow-xs rounded-md transition-all"
                >
                  {format(parseISO(selectedDate), 'dd MMM yyyy')}
                </button>
              }
            />

            <button
              type="button"
              onClick={() => {
                const nd = parseISO(selectedDate)
                nd.setDate(nd.getDate() + 1)
                const nextStr = formatDateForInput(nd)
                if (!isFutureDate(nextStr)) changeDate(nextStr)
              }}
              disabled={selectedDate >= todayDateStr}
              className="h-9 w-9 flex items-center justify-center hover:bg-white hover:shadow-xs rounded-md text-slate-600 transition-all disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              aria-label="Next day"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between sm:justify-start gap-2">
              <span className="text-sm font-bold text-blue-700 font-heading">
                {format(parseISO(selectedDate), 'EEEE')}
              </span>
              <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                Active Only ({activeSubcontractors.length + unprofiledLegacyOptions.length})
              </span>
            </div>
            <p className="text-[11px] text-slate-500 hidden sm:block">
              Company entries record manpower count; Individual entries record worker name directly
            </p>
          </div>
        </div>

        {/* Summary KPI Chips + Actions */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
          <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-center">
              <span className="block text-[9px] sm:text-[9.5px] font-semibold uppercase text-slate-500">Present</span>
              <span className="text-xs font-bold font-mono text-slate-900">{summaryStats.totalEntries}</span>
            </div>
            {summaryStats.absentCount > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50/70 px-2 py-1 text-center">
                <span className="block text-[9px] sm:text-[9.5px] font-semibold uppercase text-red-700">Absent</span>
                <span className="text-xs font-bold font-mono text-red-700">{summaryStats.absentCount}</span>
              </div>
            )}
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 px-2 py-1 text-center">
              <span className="block text-[9px] sm:text-[9.5px] font-semibold uppercase text-blue-700">MP</span>
              <span className="text-xs font-bold font-mono text-blue-800">{summaryStats.totalManpower}</span>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-2 py-1 text-center">
              <span className="block text-[9px] sm:text-[9.5px] font-semibold uppercase text-amber-700">Food</span>
              <span className="text-xs font-bold font-mono text-amber-800 truncate block">{formatINR(summaryStats.totalFood)}</span>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-2 py-1 text-center">
              <span className="block text-[9px] sm:text-[9.5px] font-semibold uppercase text-emerald-700">Petrol</span>
              <span className="text-xs font-bold font-mono text-emerald-800 truncate block">{formatINR(summaryStats.totalPetrol)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openBulkModal}
              disabled={isSelectedFutureDate || (activeSubcontractors.length === 0 && unprofiledLegacyOptions.length === 0)}
              title="Select multiple individuals/firms for one site with shared In/Out Time"
              className="h-9 px-3 rounded-md border border-blue-200 bg-blue-50/60 hover:bg-blue-100/70 text-blue-700 text-xs font-bold font-heading flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Users size={14} />
              <span>Bulk Add Site</span>
            </button>

            <button
              type="button"
              onClick={handleAddRow}
              disabled={isSelectedFutureDate}
              className="h-9 px-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold font-heading flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus size={14} />
              <span>Add Row</span>
            </button>

            {existingIdsForDate.length > 0 && (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                disabled={saving || isSelectedFutureDate}
                className="col-span-2 sm:col-span-1 h-9 px-3 rounded-md border border-red-200 bg-white hover:bg-red-50 text-red-600 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Trash2 size={13} />
                <span>Reset</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={saving || isSelectedFutureDate}
              className="hidden md:flex h-9 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold font-heading shadow-sm items-center gap-1.5 cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              {saving ? <Spinner size="sm" /> : <Check size={14} />}
              <span>{saving ? 'Saving...' : 'Save Logs'}</span>
            </button>
          </div>
        </div>
      </div>

      {savedNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
          <Check size={14} />
          <span>Sub-contractor attendance logs saved for {format(parseISO(selectedDate), 'dd MMM yyyy')}.</span>
        </div>
      )}

      {subsLoading || logsLoading ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-12">
          <Spinner size="lg" />
          <span className="text-xs text-slate-500 mt-2">Loading active sub-contractors & logs...</span>
        </div>
      ) : activeSubcontractors.length === 0 && unprofiledLegacyOptions.length === 0 && rows.every((r) => !r.subcontractorId && !r.subcontractorName?.trim()) ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <HardHat size={24} />
          </div>
          <h3 className="text-base font-bold text-slate-900 font-heading">No Active Sub-Contractors Found</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Add Active sub-contractors in <strong>Settings → Sub-Contractors</strong> to log their daily site attendance, manpower, and allowances here.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Card Layout */}
          <div className="md:hidden space-y-3 pb-20">
            {rows.map((row, idx) => {
              const profile = subcontractorById.get(row.subcontractorId)
              const hasContractor = Boolean(row.subcontractorId || row.subcontractorName?.trim())
              const isAbsent = row.status === 'Absent'
              const isRowDisabled = !hasContractor || isAbsent
              const isCompany = row.contractorType === 'company'
              const companyWorkers = isCompany && Array.isArray(profile?.workers) ? profile.workers : []
              const dropdownList = getDropdownListForRow(row, profile)

              return (
                <div key={row.id} className={`rounded-xl border p-3.5 shadow-2xs space-y-3 ${isAbsent ? 'border-red-200 bg-red-50/20' : 'border-slate-200 bg-white'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Sub-Contractor</label>
                      <select
                        value={getRowSelectValue(row)}
                        onChange={(e) => handleSelectContractor(row.id, e.target.value)}
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600"
                      >
                        <option value="">Select Active Sub-Contractor...</option>
                        {dropdownList.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.salutation ? `${s.salutation}. ` : ''}{s.name} ({s.isLegacy ? 'Saved' : s.contractorType === 'company' ? 'Company' : 'Individual'})
                            {s.status === 'Inactive' ? ' [Inactive]' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(row.id)}
                      className="mt-6 h-9 w-9 flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md shrink-0 cursor-pointer"
                      title="Remove row"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  {isCompany && hasContractor && (
                    <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-blue-800 flex items-center gap-1">
                          <Users size={13} />
                          Manpower Count
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={row.manpowerCount}
                          onChange={(e) => updateRow(row.id, 'manpowerCount', Math.max(1, parseInt(e.target.value || '1', 10) || 1))}
                          className="h-8 w-20 rounded-md border border-blue-200 bg-white px-2 text-center text-sm font-mono font-bold text-slate-900 outline-none"
                        />
                      </div>
                      {companyWorkers.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {companyWorkers.map((w) => {
                            const selected = (row.selectedWorkers || []).includes(w.name)
                            return (
                              <button
                                key={w.id || w.name}
                                type="button"
                                onClick={() => toggleCompanyWorker(row.id, w.name)}
                                className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                                  selected
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white text-slate-700 border-slate-200'
                                }`}
                              >
                                {selected ? '✓ ' : ''}{w.name}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">In Time</span>
                      <TimeEditableCell
                        value={row.inTime}
                        onChange={(time) => updateRow(row.id, 'inTime', time)}
                        onShowPicker={() => setShowInPickerId(showInPickerId === row.id ? null : row.id)}
                        disabled={isRowDisabled}
                        backgroundColor="#e8f4f8"
                        rowIdx={idx}
                        field="inTime"
                        scope="sub-mobile"
                      />
                      {showInPickerId === row.id && (
                        <TimePicker
                          variant="attendance"
                          value={row.inTime || '09:00'}
                          onChange={(time) => updateRow(row.id, 'inTime', time)}
                          onClose={() => setShowInPickerId(null)}
                        />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">Out Time</span>
                        {(row.inTime || row.outTime) && !isAbsent && (
                          <button
                            type="button"
                            onClick={() => openCopyForRow(row, 'time', true)}
                            className="inline-flex items-center gap-0.5 text-[10px] font-bold text-blue-600 hover:text-blue-700"
                            title="Copy In/Out time to other sub-contractors"
                          >
                            <Copy size={11} />
                            <span>Copy</span>
                          </button>
                        )}
                      </div>
                      <TimeEditableCell
                        value={row.outTime}
                        onChange={(time) => updateRow(row.id, 'outTime', time)}
                        onShowPicker={() => setShowOutPickerId(showOutPickerId === row.id ? null : row.id)}
                        disabled={isRowDisabled}
                        backgroundColor="#fff4e8"
                        rowIdx={idx}
                        field="outTime"
                        placeholder="06:00 PM"
                        scope="sub-mobile"
                      />
                      {showOutPickerId === row.id && (
                        <TimePicker
                          variant="attendance"
                          value={row.outTime || '18:00'}
                          onChange={(time) => updateRow(row.id, 'outTime', time)}
                          onClose={() => setShowOutPickerId(null)}
                        />
                      )}
                    </div>
                  </div>

                  {hasContractor && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {['Present', 'Half-Day', 'Absent'].map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => updateRow(row.id, 'status', st)}
                          className={`h-9 rounded-md border text-xs font-bold cursor-pointer ${
                            (row.status || 'Present') === st
                              ? st === 'Absent'
                                ? 'bg-red-600 text-white border-red-600'
                                : st === 'Half-Day'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">OT (HH:MM)</span>
                      <input
                        type="text"
                        disabled={isRowDisabled}
                        placeholder="00:00"
                        value={row.otHours && row.otHours !== '00:00' ? row.otHours : ''}
                        onChange={(e) => updateRow(row.id, 'otHours', e.target.value)}
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-center text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-600 disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Rate / Day (₹)</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="1"
                        disabled={isRowDisabled}
                        placeholder="₹ 0"
                        value={row.dailyRate}
                        onChange={(e) => updateRow(row.id, 'dailyRate', e.target.value)}
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-right text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-600 disabled:opacity-50"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">Site / Remarks</span>
                      {row.remarks?.trim() && (
                        <button
                          type="button"
                          onClick={() => openCopyForRow(row, 'remarks', true)}
                          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-blue-600 hover:text-blue-700"
                          title="Copy site(s) to other sub-contractors"
                        >
                          <Copy size={11} />
                          <span>Copy Site</span>
                        </button>
                      )}
                    </div>
                    <RemarksDropdown
                      value={row.remarks || ''}
                      onChange={(val) => updateRow(row.id, 'remarks', val)}
                      onAddOption={onAddRemarkOption}
                      options={siteConfig || remarksOptions}
                      disabled={!hasContractor}
                      siteVisits={row.siteVisits || []}
                      onOpenCopy={() => openCopyForRow(row, 'remarks', true)}
                      className="w-full"
                    />
                  </div>

                  {/* Allowances */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1.5">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.foodAllowance}
                          disabled={!hasContractor}
                          onChange={(e) => updateRow(row.id, 'foodAllowance', e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <Utensils size={12} className="text-amber-600" />
                        <span>Food</span>
                      </label>
                      {row.foodAllowance && (
                        <input
                          type="number"
                          min={0}
                          placeholder="₹ Food amt"
                          value={row.foodAllowanceAmount}
                          onChange={(e) => updateRow(row.id, 'foodAllowanceAmount', e.target.value)}
                          className="h-8 w-full rounded border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none focus:border-blue-600"
                        />
                      )}
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.petrolAllowance}
                          disabled={isRowDisabled}
                          onChange={(e) => updateRow(row.id, 'petrolAllowance', e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <Fuel size={12} className="text-emerald-600" />
                        <span>Petrol</span>
                      </label>
                      {row.petrolAllowance && (
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          disabled={isRowDisabled}
                          placeholder="₹ Petrol amt"
                          value={row.petrolAllowanceAmount}
                          onChange={(e) => updateRow(row.id, 'petrolAllowanceAmount', e.target.value)}
                          className="h-9 w-full rounded border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none focus:border-blue-600 disabled:opacity-50"
                        />
                      )}
                    </div>
                  </div>
                  {(row.foodAllowance || row.petrolAllowance) && !isAbsent && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer rounded-lg border border-amber-200 bg-amber-50/40 px-2.5 py-2">
                      <input
                        type="checkbox"
                        checked={Boolean(row.deductAllowancesFromPayable)}
                        disabled={isRowDisabled}
                        onChange={(e) => updateRow(row.id, 'deductAllowancesFromPayable', e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      <span className="font-medium">Deduct Food/Petrol allowance from Total Payable</span>
                    </label>
                  )}
                </div>
              )
            })}

            {/* Mobile Sticky Save Bar */}
            <div className="sticky bottom-2 z-30 rounded-xl border border-slate-200 bg-white/95 backdrop-blur-sm p-3 shadow-lg">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-xs text-slate-600">
                  <span className="font-bold text-slate-900">{summaryStats.totalEntries}</span> Present ·{' '}
                  <span className="font-bold text-blue-700">{summaryStats.totalManpower}</span> MP
                </div>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || isSelectedFutureDate}
                  className="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold font-heading shadow-sm flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-[0.98] disabled:opacity-50"
                >
                  {saving ? <Spinner size="sm" /> : <Check size={14} />}
                  <span>{saving ? 'Saving...' : 'Save Logs'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Desktop Table Layout matching Attendance format */}
          <div className="hidden md:block flex-1 overflow-auto pb-32 rounded-xl border border-slate-200 bg-white shadow-2xs">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="px-3 py-2.5 w-[220px]">Active Sub-Contractor</th>
                  <th className="px-2 py-2.5 w-[108px]">Status</th>
                  <th className="px-2.5 py-2.5 w-[165px]">Type / Manpower</th>
                  <th className="px-2 py-2.5 text-center w-[135px]">In Time</th>
                  <th className="px-2 py-2.5 text-center w-[155px]">Out Time</th>
                  <th className="px-2 py-2.5 text-center w-[70px]">OT</th>
                  <th className="px-2.5 py-2.5 min-w-[230px]">Site / Remarks</th>
                  <th className="px-2 py-2.5 text-right w-[108px]">Rate / Day</th>
                  <th className="px-2.5 py-2.5 w-[135px]">Food Allowance</th>
                  <th className="px-2.5 py-2.5 w-[135px]">Petrol Allowance</th>
                  <th className="px-2 py-2.5 text-center w-[52px]">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rows.map((row, idx) => {
                  const profile = subcontractorById.get(row.subcontractorId)
                  const hasContractor = Boolean(row.subcontractorId || row.subcontractorName?.trim())
                  const isAbsent = row.status === 'Absent'
                  const isRowDisabled = !hasContractor || isAbsent
                  const isCompany = row.contractorType === 'company'
                  const companyWorkers = isCompany && Array.isArray(profile?.workers) ? profile.workers : []
                  const dropdownList = getDropdownListForRow(row, profile)

                  return (
                    <tr key={row.id} className={`align-top ${isAbsent ? 'bg-red-50/30' : 'hover:bg-slate-50/50'}`}>
                      {/* Sub-Contractor Select */}
                      <td className="px-3 py-2">
                        <select
                          value={getRowSelectValue(row)}
                          onChange={(e) => handleSelectContractor(row.id, e.target.value)}
                          className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
                        >
                          <option value="">Select Active Sub-Contractor...</option>
                          {dropdownList.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.salutation ? `${s.salutation}. ` : ''}{s.name} ({s.isLegacy ? 'Saved' : s.contractorType === 'company' ? 'Firm' : 'Indiv.'})
                              {s.status === 'Inactive' ? ' [Inactive]' : ''}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Attendance Status (Present / Half-Day / Absent) */}
                      <td className="px-2 py-2">
                        <select
                          disabled={!hasContractor}
                          value={row.status || 'Present'}
                          onChange={(e) => updateRow(row.id, 'status', e.target.value)}
                          className={`h-9 w-full rounded-md border px-2 text-xs font-bold outline-none cursor-pointer disabled:opacity-45 ${
                            isAbsent
                              ? 'border-red-200 bg-red-50 text-red-700'
                              : row.status === 'Half-Day'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          <option value="Present">Present</option>
                          <option value="Half-Day">Half-Day</option>
                          <option value="Absent">Absent</option>
                        </select>
                      </td>

                      {/* Company Manpower / Individual Indicator */}
                      <td className="px-2.5 py-2">
                        {!hasContractor ? (
                          <span className="text-slate-400 italic text-[11px] block pt-2">—</span>
                        ) : isCompany ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 rounded bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold">
                                <Building2 size={10} /> Firm
                              </span>
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] text-slate-500 font-medium">Count:</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={row.manpowerCount}
                                  onChange={(e) => updateRow(row.id, 'manpowerCount', Math.max(1, parseInt(e.target.value || '1', 10) || 1))}
                                  className="h-7 w-14 rounded border border-slate-200 bg-white px-1.5 text-center text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-600"
                                />
                              </div>
                            </div>
                            {companyWorkers.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {companyWorkers.map((w) => {
                                  const selected = (row.selectedWorkers || []).includes(w.name)
                                  return (
                                    <button
                                      key={w.id || w.name}
                                      type="button"
                                      onClick={() => toggleCompanyWorker(row.id, w.name)}
                                      title="Optional: tag worker name"
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                                        selected
                                          ? 'bg-blue-600 text-white border-blue-600'
                                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                      }`}
                                    >
                                      {selected ? '✓ ' : ''}{w.name}
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="pt-1.5 flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 text-[10px] font-bold">
                              <User size={10} /> Individual (1)
                            </span>
                          </div>
                        )}
                      </td>

                      {/* In Time */}
                      <td className="px-2 py-2 relative">
                        <TimeEditableCell
                          value={row.inTime}
                          onChange={(time) => updateRow(row.id, 'inTime', time)}
                          onShowPicker={() => setShowInPickerId(showInPickerId === row.id ? null : row.id)}
                          disabled={isRowDisabled}
                          backgroundColor="#e8f4f8"
                          rowIdx={idx}
                          field="inTime"
                          scope="sub-desktop"
                        />
                        {showInPickerId === row.id && (
                          <TimePicker
                            variant="attendance"
                            value={row.inTime || '09:00'}
                            onChange={(time) => updateRow(row.id, 'inTime', time)}
                            onClose={() => setShowInPickerId(null)}
                          />
                        )}
                      </td>

                      {/* Out Time */}
                      <td className="px-2 py-2 relative">
                        <div className="flex items-center gap-1 relative">
                          <div className="flex-1 min-w-0">
                            <TimeEditableCell
                              value={row.outTime}
                              onChange={(time) => updateRow(row.id, 'outTime', time)}
                              onShowPicker={() => setShowOutPickerId(showOutPickerId === row.id ? null : row.id)}
                              disabled={isRowDisabled}
                              backgroundColor="#fff4e8"
                              rowIdx={idx}
                              field="outTime"
                              placeholder="06:00 PM"
                              scope="sub-desktop"
                            />
                          </div>
                          {!isRowDisabled && (row.inTime || row.outTime) && (
                            <button
                              type="button"
                              onClick={() => openCopyForRow(row, 'time', false)}
                              title="Copy time / site to other rows"
                              aria-label="Copy time to other sub-contractors"
                              className="h-7 w-6 shrink-0 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Copy size={12} />
                            </button>
                          )}
                          {copyContext && !copyContext.isMobile && copyContext.rowId === row.id && copyContext.anchor === 'time' && (
                            <SubcontractorCopyPopover
                              sourceRow={row}
                              targetRows={rows.filter(
                                (r) => r.id !== row.id && (r.subcontractorId || r.subcontractorName?.trim())
                              )}
                              copyFields={copyFields}
                              setCopyFields={setCopyFields}
                              selectedTargetRowIds={selectedTargetRowIds}
                              setSelectedTargetRowIds={setSelectedTargetRowIds}
                              onApply={applyCopyToTargets}
                              onClose={closeCopyPopover}
                              placement="right"
                            />
                          )}
                        </div>
                        {showOutPickerId === row.id && (
                          <TimePicker
                            variant="attendance"
                            value={row.outTime || '18:00'}
                            onChange={(time) => updateRow(row.id, 'outTime', time)}
                            onClose={() => setShowOutPickerId(null)}
                          />
                        )}
                      </td>

                      {/* Editable OT */}
                      <td className="px-1.5 py-2 text-center">
                        <input
                          type="text"
                          disabled={isRowDisabled}
                          placeholder="00:00"
                          value={row.otHours && row.otHours !== '00:00' ? row.otHours : ''}
                          onChange={(e) => updateRow(row.id, 'otHours', e.target.value)}
                          title="Editable OT (HH:MM)"
                          className="h-9 w-16 rounded-md border border-slate-200 bg-white px-1.5 text-center text-xs font-mono font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 disabled:opacity-45"
                        />
                      </td>

                      {/* Site / Remarks Dropdown */}
                      <td className="px-2.5 py-2 relative">
                        <div className="flex items-center gap-1 relative">
                          <div className="flex-1 min-w-0">
                            <RemarksDropdown
                              value={row.remarks || ''}
                              onChange={(val) => updateRow(row.id, 'remarks', val)}
                              onAddOption={onAddRemarkOption}
                              options={siteConfig || remarksOptions}
                              disabled={isRowDisabled}
                              siteVisits={row.siteVisits || []}
                              onEnter={() => {
                                if (row.remarks?.trim()) openCopyForRow(row, 'remarks', false)
                              }}
                              onOpenCopy={() => openCopyForRow(row, 'remarks', false)}
                              className="w-full"
                            />
                          </div>
                          {!isRowDisabled && row.remarks?.trim() && (
                            <button
                              type="button"
                              onClick={() => openCopyForRow(row, 'remarks', false)}
                              title="Copy site(s) to other sub-contractors"
                              aria-label="Copy site to other sub-contractors"
                              className="h-7 w-7 shrink-0 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 border border-transparent hover:border-blue-100 flex items-center justify-center transition-all cursor-pointer"
                            >
                              <Copy size={13} />
                            </button>
                          )}
                          {copyContext && !copyContext.isMobile && copyContext.rowId === row.id && copyContext.anchor === 'remarks' && (
                            <SubcontractorCopyPopover
                              sourceRow={row}
                              targetRows={rows.filter(
                                (r) => r.id !== row.id && (r.subcontractorId || r.subcontractorName?.trim())
                              )}
                              copyFields={copyFields}
                              setCopyFields={setCopyFields}
                              selectedTargetRowIds={selectedTargetRowIds}
                              setSelectedTargetRowIds={setSelectedTargetRowIds}
                              onApply={applyCopyToTargets}
                              onClose={closeCopyPopover}
                              placement="right"
                            />
                          )}
                        </div>
                      </td>

                      {/* Rate / Day (Auto Site Override -> Default, Editable) */}
                      <td className="px-2 py-2">
                        <div className="space-y-0.5">
                          <input
                            type="number"
                            min={0}
                            step="1"
                            disabled={isRowDisabled}
                            placeholder="₹ 0"
                            value={row.dailyRate}
                            onChange={(e) => updateRow(row.id, 'dailyRate', e.target.value)}
                            className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-right text-xs font-mono font-bold text-slate-900 outline-none focus:ring-1 focus:ring-blue-600 disabled:opacity-50"
                          />
                          {hasContractor && isAbsent ? (
                            <span className="block text-[10px] font-mono text-right text-red-600 font-semibold">
                              Absent (₹0)
                            </span>
                          ) : hasContractor && Number(row.dailyRate) > 0 ? (
                            <span className="block text-[10px] font-mono text-right text-emerald-700 font-semibold">
                              Wage: {formatINR((isCompany ? Math.max(1, Number(row.manpowerCount || 1)) : 1) * Number(row.dailyRate) * (row.status === 'Half-Day' ? 0.5 : 1))}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      {/* Food Allowance */}
                      <td className="px-2.5 py-2">
                        <div className="space-y-1.5 pt-1">
                          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.foodAllowance}
                              disabled={isRowDisabled}
                              onChange={(e) => updateRow(row.id, 'foodAllowance', e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                            <Utensils size={12} className="text-amber-600" />
                            <span>Food</span>
                          </label>
                          {row.foodAllowance && (
                            <div className="space-y-1">
                              <input
                                type="number"
                                min={0}
                                placeholder="₹ Amount"
                                value={row.foodAllowanceAmount}
                                onChange={(e) => updateRow(row.id, 'foodAllowanceAmount', e.target.value)}
                                className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none focus:border-blue-600"
                              />
                              <label className="flex items-center gap-1 text-[10px] text-slate-600 cursor-pointer" title="Deduct company-paid allowance from sub-contractor balance">
                                <input
                                  type="checkbox"
                                  checked={Boolean(row.deductAllowancesFromPayable)}
                                  onChange={(e) => updateRow(row.id, 'deductAllowancesFromPayable', e.target.checked)}
                                  className="h-3 w-3 rounded border-slate-300 text-blue-600"
                                />
                                <span>Deduct Bal.</span>
                              </label>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Petrol Allowance */}
                      <td className="px-2.5 py-2">
                        <div className="space-y-1.5 pt-1">
                          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.petrolAllowance}
                              disabled={isRowDisabled}
                              onChange={(e) => updateRow(row.id, 'petrolAllowance', e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                            <Fuel size={12} className="text-emerald-600" />
                            <span>Petrol</span>
                          </label>
                          {row.petrolAllowance && (
                            <input
                              type="number"
                              min={0}
                              placeholder="₹ Amount"
                              value={row.petrolAllowanceAmount}
                              onChange={(e) => updateRow(row.id, 'petrolAllowanceAmount', e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none focus:border-blue-600"
                            />
                          )}
                        </div>
                      </td>

                      {/* Remove row */}
                      <td className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                          title="Remove row"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Mobile Copy Modal */}
      {copyContext && copyContext.isMobile && (() => {
        const sourceRow = rows.find((r) => r.id === copyContext.rowId)
        const targetRows = rows.filter(
          (r) => r.id !== copyContext.rowId && (r.subcontractorId || r.subcontractorName?.trim())
        )
        const allSelected =
          targetRows.length > 0 && targetRows.every((r) => selectedTargetRowIds.includes(r.id))
        return (
          <Modal
            isOpen={true}
            onClose={closeCopyPopover}
            title={`Copy Details From ${sourceRow?.subcontractorName || 'Row'}`}
            size="md"
          >
            <div className="p-4 sm:p-5 space-y-4 bg-white">
              <div className="grid grid-cols-3 gap-2 rounded-lg border border-blue-100 bg-blue-50/40 p-2.5">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyFields.inTime}
                    disabled={!sourceRow?.inTime}
                    onChange={(e) => setCopyFields((f) => ({ ...f, inTime: e.target.checked }))}
                    className="h-4 w-4 rounded text-blue-600"
                  />
                  <span>In Time</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyFields.outTime}
                    disabled={!sourceRow?.outTime}
                    onChange={(e) => setCopyFields((f) => ({ ...f, outTime: e.target.checked }))}
                    className="h-4 w-4 rounded text-blue-600"
                  />
                  <span>Out Time</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyFields.remarks}
                    disabled={!sourceRow?.remarks?.trim()}
                    onChange={(e) => setCopyFields((f) => ({ ...f, remarks: e.target.checked }))}
                    className="h-4 w-4 rounded text-blue-600"
                  />
                  <span>Site</span>
                </label>
              </div>

              {targetRows.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Add more rows first or use <strong>Bulk Add Site</strong> to add multiple sub-contractors at once.
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600">Select Sub-Contractors</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTargetRowIds(allSelected ? [] : targetRows.map((r) => r.id))
                      }
                      className="text-xs font-bold text-blue-600"
                    >
                      {allSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {targetRows.map((t) => {
                      const checked = selectedTargetRowIds.includes(t.id)
                      return (
                        <label key={t.id} className="flex items-center gap-2.5 px-3 py-2 text-sm text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedTargetRowIds((prev) =>
                                prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                              )
                            }
                            className="h-4 w-4 rounded text-blue-600"
                          />
                          <span className="flex-1 truncate font-medium">{t.subcontractorName}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeCopyPopover}
                  className="h-9 px-4 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={applyCopyToTargets}
                  disabled={
                    selectedTargetRowIds.length === 0 ||
                    (!copyFields.inTime && !copyFields.outTime && !copyFields.remarks)
                  }
                  className="h-9 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold font-heading disabled:opacity-50"
                >
                  Apply ({selectedTargetRowIds.length})
                </button>
              </div>
            </div>
          </Modal>
        )
      })()}

      {/* Bulk Add Multiple Sub-Contractors to One Site Modal */}
      {showBulkModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowBulkModal(false)}
          title={`Bulk Add Sub-Contractors for ${format(parseISO(selectedDate), 'dd MMM yyyy')}`}
          size="lg"
        >
          <div className="p-4 sm:p-6 space-y-4 bg-white">
            {/* Shared Site & Shift Timings */}
            <div className="grid grid-cols-2 sm:grid-cols-12 gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="col-span-2 sm:col-span-5">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Site / Remarks
                </label>
                <RemarksDropdown
                  value={bulkForm.remarks}
                  onChange={(val) => setBulkForm((f) => ({ ...f, remarks: val }))}
                  onAddOption={onAddRemarkOption}
                  options={siteConfig || remarksOptions}
                  className="w-full"
                />
              </div>

              <div className="col-span-1 sm:col-span-3 relative">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Shared In Time
                </label>
                <TimeEditableCell
                  value={bulkForm.inTime}
                  onChange={(time) => setBulkForm((f) => ({ ...f, inTime: time }))}
                  onShowPicker={() => setShowBulkInPicker((p) => !p)}
                  backgroundColor="#e8f4f8"
                  rowIdx={0}
                  field="inTime"
                  scope="sub-bulk"
                />
                {showBulkInPicker && (
                  <TimePicker
                    variant="attendance"
                    value={bulkForm.inTime || '09:00'}
                    onChange={(time) => setBulkForm((f) => ({ ...f, inTime: time }))}
                    onClose={() => setShowBulkInPicker(false)}
                  />
                )}
              </div>

              <div className="col-span-1 sm:col-span-3 relative">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Shared Out Time
                </label>
                <TimeEditableCell
                  value={bulkForm.outTime}
                  onChange={(time) => setBulkForm((f) => ({ ...f, outTime: time }))}
                  onShowPicker={() => setShowBulkOutPicker((p) => !p)}
                  backgroundColor="#fff4e8"
                  rowIdx={0}
                  field="outTime"
                  placeholder="06:00 PM"
                  scope="sub-bulk"
                />
                {showBulkOutPicker && (
                  <TimePicker
                    variant="attendance"
                    value={bulkForm.outTime || '18:00'}
                    onChange={(time) => setBulkForm((f) => ({ ...f, outTime: time }))}
                    onClose={() => setShowBulkOutPicker(false)}
                  />
                )}
              </div>

              <div className="col-span-2 sm:col-span-1 flex sm:flex-col items-center sm:items-start justify-between sm:justify-end sm:pb-1">
                <span className="text-[10px] font-semibold uppercase text-slate-500">Calc. OT</span>
                <span className="text-xs font-mono font-bold text-slate-900">
                  {formatDayOt(calcOT(bulkForm.inTime, bulkForm.outTime, selectedDate, selectedDate, 8))}
                </span>
              </div>

              {/* Optional shared Food / Petrol */}
              <div className="col-span-2 sm:col-span-12 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={bulkForm.foodAllowance}
                      onChange={(e) => setBulkForm((f) => ({ ...f, foodAllowance: e.target.checked }))}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <Utensils size={12} className="text-amber-600" />
                    <span>Food Allowance</span>
                  </label>
                  {bulkForm.foodAllowance && (
                    <input
                      type="number"
                      min={0}
                      placeholder="₹ per row"
                      value={bulkForm.foodAllowanceAmount}
                      onChange={(e) => setBulkForm((f) => ({ ...f, foodAllowanceAmount: e.target.value }))}
                      className="h-9 flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-mono text-slate-800 outline-none focus:ring-1 focus:ring-blue-600"
                    />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={bulkForm.petrolAllowance}
                      onChange={(e) => setBulkForm((f) => ({ ...f, petrolAllowance: e.target.checked }))}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <Fuel size={12} className="text-emerald-600" />
                    <span>Petrol Allowance</span>
                  </label>
                  {bulkForm.petrolAllowance && (
                    <input
                      type="number"
                      min={0}
                      placeholder="₹ per row"
                      value={bulkForm.petrolAllowanceAmount}
                      onChange={(e) => setBulkForm((f) => ({ ...f, petrolAllowanceAmount: e.target.value }))}
                      className="h-9 flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-mono text-slate-800 outline-none focus:ring-1 focus:ring-blue-600"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Sub-Contractor Picker */}
            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={bulkSearch}
                    onChange={(e) => setBulkSearch(e.target.value)}
                    placeholder="Filter sub-contractors by name or trade..."
                    className="h-9 w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'individual', label: 'Individuals' },
                    { id: 'company', label: 'Companies' }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBulkTypeFilter(tab.id)}
                      className={`h-8 px-2.5 rounded-md text-xs font-semibold border cursor-pointer ${
                        bulkTypeFilter === tab.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      const visibleKeys = filteredBulkOptions.map((o) => o.key)
                      const allVisibleSelected =
                        visibleKeys.length > 0 && visibleKeys.every((k) => bulkSelectedKeys.includes(k))
                      if (allVisibleSelected) {
                        setBulkSelectedKeys((prev) => prev.filter((k) => !visibleKeys.includes(k)))
                      } else {
                        setBulkSelectedKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])))
                      }
                    }}
                    className="h-8 px-2.5 rounded-md border border-blue-200 bg-blue-50 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                  >
                    Select Visible
                  </button>
                </div>
              </div>

              <div className="max-h-[38vh] sm:max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                {filteredBulkOptions.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-500">
                    No matching active sub-contractors found.
                  </p>
                ) : (
                  filteredBulkOptions.map((item) => {
                    const checked = bulkSelectedKeys.includes(item.key)
                    return (
                      <div
                        key={item.key}
                        className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                          checked ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setBulkSelectedKeys((prev) =>
                                prev.includes(item.key)
                                  ? prev.filter((k) => k !== item.key)
                                  : [...prev, item.key]
                              )
                            }
                            className="h-4 w-4 rounded text-blue-600"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {item.salutation ? `${item.salutation}. ` : ''}
                              {item.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {item.isLegacy
                                ? 'Saved Name'
                                : item.contractorType === 'company'
                                  ? 'Company / Firm'
                                  : 'Individual Worker'}
                              {item.specialization ? ` · ${item.specialization}` : ''}
                            </p>
                          </div>
                        </label>

                        {checked && item.contractorType === 'company' && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] font-medium text-slate-600">Manpower:</span>
                            <input
                              type="number"
                              min={1}
                              value={bulkManpowerMap[item.key] || 1}
                              onChange={(e) =>
                                setBulkManpowerMap((prev) => ({
                                  ...prev,
                                  [item.key]: Math.max(1, parseInt(e.target.value || '1', 10) || 1)
                                }))
                              }
                              className="h-8 w-16 rounded border border-blue-200 bg-white px-2 text-center text-xs font-mono font-bold text-slate-900 outline-none"
                            />
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-200">
              <span className="text-xs font-medium text-slate-600">
                Selected: <strong className="font-mono text-slate-900">{bulkSelectedKeys.length}</strong>
              </span>
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="h-9 px-4 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyBulkAdd}
                  disabled={bulkSelectedKeys.length === 0}
                  className="h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                >
                  Add {bulkSelectedKeys.length || ''} to Attendance Sheet
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Reset Confirmation Modal */}
      {showResetConfirm && (
        <Modal
          isOpen={true}
          onClose={() => setShowResetConfirm(false)}
          title="Reset Sub-Contractor Logs"
          size="md"
        >
          <div className="p-5 space-y-4 bg-white">
            <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle size={18} className="text-amber-600 shrink-0" />
              <span>
                Delete all saved sub-contractor log entries for{' '}
                <strong>{format(parseISO(selectedDate), 'dd MMM yyyy')}</strong>?
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="h-9 px-4 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="h-9 px-5 rounded-md bg-red-600 hover:bg-red-700 text-white text-sm font-bold font-heading"
              >
                Reset Logs
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
