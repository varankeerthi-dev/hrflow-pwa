import React, { useState, useEffect, useMemo } from 'react'
import DatePicker from 'react-datepicker'
import 'react-datepicker/dist/react-datepicker.css'
import { format, parseISO } from 'date-fns'
import { useAuth } from '../../hooks/useAuth'
import { useSubcontractors } from '../../hooks/useSubcontractors'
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
    manpowerCount: 1,
    selectedWorkers: [],
    inTime: '',
    outTime: '',
    otHours: '00:00',
    remarks: '',
    siteVisits: [],
    foodAllowance: false,
    foodAllowanceAmount: '',
    petrolAllowance: false,
    petrolAllowanceAmount: ''
  }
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

  const isFutureDate = (dateInput) => {
    const targetStr = typeof dateInput === 'string' ? dateInput : formatDateForInput(dateInput)
    return targetStr > formatDateForInput(new Date())
  }
  const isSelectedFutureDate = isFutureDate(selectedDate)

  // Hydrate rows whenever selectedDate or saved logs change (unless actively edited unsaved)
  useEffect(() => {
    const dayLogs = logs.filter((l) => l.date === selectedDate)
    const ids = dayLogs.map((l) => l.id).filter(Boolean)
    setExistingIdsForDate(ids)
    if (!dirty) {
      if (dayLogs.length > 0) {
        setRows(
          dayLogs.map((l) => ({
            id: l.id,
            date: l.date,
            subcontractorId: l.subcontractorId || '',
            subcontractorName: l.subcontractorName || '',
            contractorType: l.contractorType === 'company' ? 'company' : 'individual',
            manpowerCount: l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1,
            selectedWorkers: Array.isArray(l.selectedWorkers) ? l.selectedWorkers : [],
            inTime: l.inTime || '',
            outTime: l.outTime || '',
            otHours: l.otHours || '00:00',
            remarks: l.remarks || '',
            siteVisits: Array.isArray(l.siteVisits) ? l.siteVisits : [],
            foodAllowance: Boolean(l.foodAllowance),
            foodAllowanceAmount: l.foodAllowanceAmount != null && l.foodAllowanceAmount !== 0 ? String(l.foodAllowanceAmount) : '',
            petrolAllowance: Boolean(l.petrolAllowance),
            petrolAllowanceAmount: l.petrolAllowanceAmount != null && l.petrolAllowanceAmount !== 0 ? String(l.petrolAllowanceAmount) : ''
          }))
        )
      } else {
        setRows([createEmptyLogRow(selectedDate)])
      }
    }
  }, [selectedDate, logs, dirty])

  const changeDate = (nextStr) => {
    if (isFutureDate(nextStr)) return
    setDirty(false)
    setSavedNotice(false)
    setSelectedDate(nextStr)
  }

  const subcontractorById = useMemo(() => {
    const map = new Map()
    subcontractors.forEach((s) => map.set(s.id, s))
    return map
  }, [subcontractors])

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

  const updateRow = (rowId, field, value) => {
    setDirty(true)
    setSavedNotice(false)
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row
        const updated = { ...row, [field]: value }
        if (field === 'inTime' || field === 'outTime') {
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
        return {
          ...row,
          subcontractorId: found.id,
          subcontractorName: found.name,
          contractorType: isCompany ? 'company' : 'individual',
          manpowerCount: isCompany ? Math.max(1, row.manpowerCount || 1) : 1,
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
    const totalEntries = valid.length
    const totalManpower = valid.reduce(
      (sum, r) => sum + (r.contractorType === 'company' ? Math.max(1, parseInt(r.manpowerCount || 1, 10) || 1) : 1),
      0
    )
    const totalFood = valid.reduce(
      (sum, r) => sum + (r.foodAllowance ? Math.max(0, Number(r.foodAllowanceAmount || 0)) : 0),
      0
    )
    const totalPetrol = valid.reduce(
      (sum, r) => sum + (r.petrolAllowance ? Math.max(0, Number(r.petrolAllowanceAmount || 0)) : 0),
      0
    )
    return { totalEntries, totalManpower, totalFood, totalPetrol }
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
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center bg-slate-50 rounded-lg p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => {
                const nd = parseISO(selectedDate)
                nd.setDate(nd.getDate() - 1)
                changeDate(formatDateForInput(nd))
              }}
              className="p-1.5 hover:bg-white hover:shadow-xs rounded-md text-slate-600 transition-all"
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
                  className="font-semibold text-sm text-slate-800 h-8 flex items-center px-3 cursor-pointer hover:bg-white hover:shadow-xs rounded-md transition-all"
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
              className="p-1.5 hover:bg-white hover:shadow-xs rounded-md text-slate-600 transition-all disabled:opacity-35 disabled:cursor-not-allowed"
              aria-label="Next day"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-blue-700 font-heading">
                {format(parseISO(selectedDate), 'EEEE')}
              </span>
              <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                Active Only ({activeSubcontractors.length + unprofiledLegacyOptions.length})
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Company entries record manpower count; Individual entries record worker name directly
            </p>
          </div>
        </div>

        {/* Summary KPI Chips + Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-center">
            <span className="block text-[9.5px] font-semibold uppercase text-slate-500">Entries</span>
            <span className="text-xs font-bold font-mono text-slate-900">{summaryStats.totalEntries}</span>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50/50 px-2.5 py-1 text-center">
            <span className="block text-[9.5px] font-semibold uppercase text-blue-700">Manpower</span>
            <span className="text-xs font-bold font-mono text-blue-800">{summaryStats.totalManpower}</span>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-1 text-center">
            <span className="block text-[9.5px] font-semibold uppercase text-amber-700">Food</span>
            <span className="text-xs font-bold font-mono text-amber-800">{formatINR(summaryStats.totalFood)}</span>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1 text-center">
            <span className="block text-[9.5px] font-semibold uppercase text-emerald-700">Petrol</span>
            <span className="text-xs font-bold font-mono text-emerald-800">{formatINR(summaryStats.totalPetrol)}</span>
          </div>

          <button
            type="button"
            onClick={handleAddRow}
            disabled={isSelectedFutureDate}
            className="h-9 px-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold font-heading flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus size={14} />
            <span>Add Row</span>
          </button>

          {existingIdsForDate.length > 0 && (
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              disabled={saving || isSelectedFutureDate}
              className="h-9 px-3 rounded-md border border-red-200 bg-white hover:bg-red-50 text-red-600 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Trash2 size={13} />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || isSelectedFutureDate}
            className="h-9 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold font-heading shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-[0.98] disabled:opacity-50"
          >
            {saving ? <Spinner size="sm" /> : <Check size={14} />}
            <span>{saving ? 'Saving...' : 'Save Logs'}</span>
          </button>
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
          <div className="md:hidden space-y-3">
            {rows.map((row, idx) => {
              const profile = subcontractorById.get(row.subcontractorId)
              const hasContractor = Boolean(row.subcontractorId || row.subcontractorName?.trim())
              const isCompany = row.contractorType === 'company'
              const companyWorkers = isCompany && Array.isArray(profile?.workers) ? profile.workers : []
              const dropdownList = getDropdownListForRow(row, profile)

              return (
                <div key={row.id} className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-3">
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
                      className="mt-6 p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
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
                        disabled={!hasContractor}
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
                      <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Out Time</span>
                      <TimeEditableCell
                        value={row.outTime}
                        onChange={(time) => updateRow(row.id, 'outTime', time)}
                        onShowPicker={() => setShowOutPickerId(showOutPickerId === row.id ? null : row.id)}
                        disabled={!hasContractor}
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

                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>OT Hours: <strong className="font-mono text-slate-900">{formatDayOt(row.otHours)}</strong></span>
                  </div>

                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Site / Remarks</span>
                    <RemarksDropdown
                      value={row.remarks || ''}
                      onChange={(val) => updateRow(row.id, 'remarks', val)}
                      onAddOption={onAddRemarkOption}
                      options={siteConfig || remarksOptions}
                      disabled={!hasContractor}
                      siteVisits={row.siteVisits || []}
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

                    <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1.5">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.petrolAllowance}
                          disabled={!hasContractor}
                          onChange={(e) => updateRow(row.id, 'petrolAllowance', e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <Fuel size={12} className="text-emerald-600" />
                        <span>Petrol</span>
                      </label>
                      {row.petrolAllowance && (
                        <input
                          type="number"
                          min={0}
                          placeholder="₹ Petrol amt"
                          value={row.petrolAllowanceAmount}
                          onChange={(e) => updateRow(row.id, 'petrolAllowanceAmount', e.target.value)}
                          className="h-8 w-full rounded border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none focus:border-blue-600"
                        />
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Desktop Table Layout matching Attendance format */}
          <div className="hidden md:block flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="px-3 py-2.5 w-[240px]">Active Sub-Contractor</th>
                  <th className="px-2.5 py-2.5 w-[170px]">Type / Manpower</th>
                  <th className="px-2 py-2.5 text-center w-[135px]">In Time</th>
                  <th className="px-2 py-2.5 text-center w-[135px]">Out Time</th>
                  <th className="px-2 py-2.5 text-center w-[70px]">OT</th>
                  <th className="px-2.5 py-2.5 min-w-[210px]">Site / Remarks</th>
                  <th className="px-2.5 py-2.5 w-[135px]">Food Allowance</th>
                  <th className="px-2.5 py-2.5 w-[135px]">Petrol Allowance</th>
                  <th className="px-2 py-2.5 text-center w-[52px]">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rows.map((row, idx) => {
                  const profile = subcontractorById.get(row.subcontractorId)
                  const hasContractor = Boolean(row.subcontractorId || row.subcontractorName?.trim())
                  const isCompany = row.contractorType === 'company'
                  const companyWorkers = isCompany && Array.isArray(profile?.workers) ? profile.workers : []
                  const dropdownList = getDropdownListForRow(row, profile)

                  return (
                    <tr key={row.id} className="hover:bg-slate-50/50 align-top">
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
                          disabled={!hasContractor}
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
                        <TimeEditableCell
                          value={row.outTime}
                          onChange={(time) => updateRow(row.id, 'outTime', time)}
                          onShowPicker={() => setShowOutPickerId(showOutPickerId === row.id ? null : row.id)}
                          disabled={!hasContractor}
                          backgroundColor="#fff4e8"
                          rowIdx={idx}
                          field="outTime"
                          placeholder="06:00 PM"
                          scope="sub-desktop"
                        />
                        {showOutPickerId === row.id && (
                          <TimePicker
                            variant="attendance"
                            value={row.outTime || '18:00'}
                            onChange={(time) => updateRow(row.id, 'outTime', time)}
                            onClose={() => setShowOutPickerId(null)}
                          />
                        )}
                      </td>

                      {/* OT */}
                      <td className="px-2 py-3 text-center font-mono font-semibold text-slate-800">
                        {formatDayOt(row.otHours)}
                      </td>

                      {/* Site / Remarks Dropdown */}
                      <td className="px-2.5 py-2">
                        <RemarksDropdown
                          value={row.remarks || ''}
                          onChange={(val) => updateRow(row.id, 'remarks', val)}
                          onAddOption={onAddRemarkOption}
                          options={siteConfig || remarksOptions}
                          disabled={!hasContractor}
                          siteVisits={row.siteVisits || []}
                          className="w-full"
                        />
                      </td>

                      {/* Food Allowance */}
                      <td className="px-2.5 py-2">
                        <div className="space-y-1.5 pt-1">
                          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.foodAllowance}
                              disabled={!hasContractor}
                              onChange={(e) => updateRow(row.id, 'foodAllowance', e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                            <Utensils size={12} className="text-amber-600" />
                            <span>Food</span>
                          </label>
                          {row.foodAllowance && (
                            <input
                              type="number"
                              min={0}
                              placeholder="₹ Amount"
                              value={row.foodAllowanceAmount}
                              onChange={(e) => updateRow(row.id, 'foodAllowanceAmount', e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none focus:border-blue-600"
                            />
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
                              disabled={!hasContractor}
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
