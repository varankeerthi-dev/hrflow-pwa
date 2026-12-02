import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import DatePicker from 'react-datepicker'
import 'react-datepicker/dist/react-datepicker.css'
import { format, parseISO } from 'date-fns'
import { useAuth } from '../../hooks/useAuth'
import { useEmployees } from '../../hooks/useEmployees'
import { db } from '../../lib/firebase'
import { arrayUnion, collection, addDoc, query, getDocs, onSnapshot, serverTimestamp, orderBy, deleteDoc, doc, getDoc, updateDoc, where, setDoc } from 'firebase/firestore'
import { Trash2, FileDown, Edit2, PieChart, AlertTriangle, Clock, CheckCircle2, ChevronLeft, ChevronRight, Calendar, Search, Filter, RefreshCw, X, History, RotateCcw, Banknote, Camera, Building2, User, Users, Repeat, Send, Plus, Copy, MoreVertical, Sparkles, ChevronDown, Check, HelpCircle, Utensils, Coffee, Car, Hotel, PenTool, Tag, Package, Calculator, Receipt, Shield, Info, Lightbulb, Layers, FilePlus, Folder, SlidersHorizontal, Wallet, HeartPulse, ArrowRight, LayoutList, CalendarDays } from 'lucide-react'
import Spinner from '../ui/Spinner'
import { Loader } from '@/components/loader'
import Dropdown from '../ui/Dropdown'
import Modal from '../ui/Modal'
import { Calendar as ShadcnCalendar, CalendarDayButton } from '../ui/calendar'
import { SubTabsNav } from '../ui/SubTabsNav'
import { FleetSecondaryTabs } from '../ui/FleetSecondaryTabs'
import { formatINR } from '../../lib/salaryUtils'
import { useSubcontractors } from '../../hooks/useSubcontractors'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { registerPdfCurrencyFont } from '../../lib/pdfCurrencyFont'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { barY, defineChart } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react/tooltip'
import { tooltip } from '@tanstack/charts/tooltip'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { isEmployeeActiveStatus } from '../../lib/employeeStatus'
import { buildPortalApprovalFields, requiresStandardApproval } from '../../lib/portalApprovalWorkflow'
import { 
  normalizeExpenseCategory, 
  DEFAULT_ADVANCE_CATEGORIES, 
  DEFAULT_EXPENSE_CATEGORIES, 
  DEFAULT_COMPANY_ACCOUNTS,
  isPetrolCategory,
  isGivenToOthersCategory,
  isSubcontractorCategory,
  isAdvanceCategory,
  isExpenseCategory,
  getAccountingEntryType as resolveAccountingEntryType,
  resolveReportEntryDetails,
  effectiveAmount,
  isTransferPairGtoExpense,
  matchesAnyCategory
} from '../../lib/advanceExpenseCategories'
import {
  getDefaultAdvanceDeductionMonth,
  getAdvanceDeductionMonth,
  getNextMonth,
  getPreviousMonth,
  formatMonthLabel
} from '../../lib/advanceSalaryUtils'
import {
  isMedicalCategory,
  isMedicalClaim,
  isMedicalDeductible,
  getEmployeeMedicalLimits,
  calculateEmployeeMedicalUtilization,
  calculateMedicalQuotaSummary,
  DEFAULT_MEDICAL_ELIGIBILITY
} from '../../lib/medicalClaimsUtils'

const CalendarStatsContext = React.createContext(null)

function formatCompactCalendarAmount(amount) {
  const num = Number(amount || 0)
  if (!num) return ''
  if (num >= 100000) {
    const l = num / 100000
    return `${l >= 10 ? Math.round(l) : Number(l.toFixed(1))}L`
  }
  if (num >= 10000) {
    const k = num / 1000
    return `${k >= 10 ? Math.round(k) : Number(k.toFixed(1))}k`
  }
  return String(Math.round(num))
}

function ExpenseCalendarDayButton({ day, modifiers, className, ...props }) {
  const dailyStats = React.useContext(CalendarStatsContext)
  const d = day?.date
  const dateKey = d
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    : ''
  const stat = dateKey && dailyStats ? dailyStats.get(dateKey) : null
  const expTotal = stat?.expenseTotal || 0
  const advTotal = stat?.advanceTotal || 0
  const compactExp = formatCompactCalendarAmount(expTotal)
  const isSelected = Boolean(modifiers?.selected)
  const isToday = Boolean(modifiers?.today)
  const isOutside = Boolean(modifiers?.outside)
  const tooltipParts = []
  if (isToday) tooltipParts.push('Today')
  if (expTotal > 0) tooltipParts.push(`Expense: ${formatINR(expTotal)}`)
  if (advTotal > 0) tooltipParts.push(`Advance: ${formatINR(advTotal)}`)
  const titleText = d
    ? `${format(d, 'dd MMM yyyy')}${tooltipParts.length ? ` — ${tooltipParts.join(' | ')}` : ' — No entries'}`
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
          : expTotal > 0
            ? `border-rose-200/80 bg-rose-50/40 hover:bg-rose-50 ${isToday ? 'ring-2 ring-blue-600 ring-inset' : ''}`
            : advTotal > 0
              ? `border-emerald-200/80 bg-emerald-50/35 hover:bg-emerald-50/70 ${isToday ? 'ring-2 ring-blue-600 ring-inset' : ''}`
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
      {expTotal > 0 ? (
        <span
          className={`text-[10px] font-body tabular-nums font-bold leading-tight tracking-tight truncate max-w-full ${
            isSelected ? 'text-white/95' : 'text-rose-700'
          }`}
        >
          {compactExp}
        </span>
      ) : advTotal > 0 ? (
        <span
          className={`text-[10px] font-body tabular-nums font-semibold leading-tight truncate max-w-full ${
            isSelected ? 'text-white/90' : 'text-emerald-700'
          }`}
        >
          {formatCompactCalendarAmount(advTotal)}
        </span>
      ) : (
        <span className="h-[12px]" aria-hidden="true" />
      )}
    </CalendarDayButton>
  )
}

function approvalStatusTextClass(status, lane) {
  const s = (status || 'Pending').toLowerCase()
  const isHr = lane === 'hr'
  if (s === 'approved' || s === 'approve') {
    return isHr
      ? 'text-sky-700'
      : 'text-violet-700'
  }
  if (s === 'rejected') {
    return isHr ? 'text-rose-600' : 'text-red-700'
  }
  if (s === 'partial') {
    return isHr ? 'text-cyan-700' : 'text-indigo-700'
  }
  if (s === 'hold') {
    return isHr ? 'text-slate-500' : 'text-zinc-600'
  }
  return isHr ? 'text-amber-700' : 'text-orange-800'
}

function getAccountingEntryType(entry) {
  return resolveAccountingEntryType(entry)
}

function formatDeletedRecordDate(dateValue) {
  if (!dateValue) return '—'
  try {
    const parsed = dateValue?.toDate ? dateValue.toDate() : parseISO(String(dateValue))
    return Number.isNaN(parsed.getTime()) ? String(dateValue) : format(parsed, 'dd/MM/yyyy')
  } catch {
    return String(dateValue)
  }
}

function formatReportDate(dateValue) {
  if (!dateValue) return '—'
  try {
    if (typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateValue)) {
      const [y, m, d] = dateValue.slice(0, 10).split('-')
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
      const month = months[parseInt(m, 10) - 1]
      return `${d}-${month}-${y.slice(-2)}`
    }
    const d = dateValue?.toDate ? dateValue.toDate() : new Date(dateValue)
    if (Number.isNaN(d.getTime())) return String(dateValue)
    const day = String(d.getDate()).padStart(2, '0')
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
    const month = months[d.getMonth()]
    const year = String(d.getFullYear()).slice(-2)
    return `${day}-${month}-${year}`
  } catch {
    return String(dateValue)
  }
}

function formatShortReportDate(dateValue) {
  if (!dateValue) return '—'
  try {
    if (typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateValue)) {
      const [, m, d] = dateValue.slice(0, 10).split('-')
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
      const month = months[parseInt(m, 10) - 1]
      return `${d}-${month}`
    }
    const d = dateValue?.toDate ? dateValue.toDate() : new Date(dateValue)
    if (Number.isNaN(d.getTime())) return String(dateValue)
    const day = String(d.getDate()).padStart(2, '0')
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
    const month = months[d.getMonth()]
    return `${day}-${month}`
  } catch {
    return String(dateValue)
  }
}

function formatOnlyMonthName(monthStr) {
  if (!monthStr || !monthStr.includes('-')) return ''
  const [, m] = monthStr.split('-').map(Number)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
  if (m >= 1 && m <= 12) {
    return months[m - 1]
  }
  return ''
}


function AdvanceExpenseMobileRow({
  row,
  idx,
  activeModule,
  sortedEmployees,
  categories,
  canSelectAll,
  canChooseEntryEmployee,
  showAdvanceFields,
  showProjectColumn,
  portalMode,
  hideEmployee,
  handleRowChange,
  handleDuplicateRow,
  handleDeleteRow,
  PaidToDropdown,
  enableSiteRemarks = true,
  availableSiteNames = [],
  saveNewCategory,
  showSessionPayout = true,
  isCategoryPayableToOthers,
  getRowCategoryOptions,
  vehicleOptions = [],
  handleSelectVehicle,
  selfEmployeeId = ''
}) {
  const categoryRequiresPaidTo = isCategoryPayableToOthers
    ? (isCategoryPayableToOthers(row.category) || isCategoryPayableToOthers(row.customCategory))
    : ['salary to others', 'given to others'].some((value) => (row.category || row.customCategory || '').toLowerCase().includes(value))

  const isMedical = Boolean(row.isMedical || isMedicalCategory(row.category) || isMedicalCategory(row.customCategory))
  const showEmployeeField = (!portalMode && !hideEmployee) || ((portalMode || hideEmployee) && isMedical)

  return (
    <article
      id={`mobile-card-${row.id}`}
      className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden font-body transition-all"
    >
      {/* Card Header: Row Number Badge + Amount Tag + Duplicate & Delete Actions */}
      <div className="bg-slate-50/75 border-b border-slate-100 px-3.5 py-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 bg-white border border-slate-200/90 px-2 py-0.5 rounded-md font-mono shadow-2xs">
            Row {idx + 1}
          </span>
          {Boolean(row.amount && parseFloat(row.amount) > 0) && (
            <span className="text-[11px] font-bold text-slate-700 font-mono">
              ₹{Number(row.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleDuplicateRow(row.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-lg active:scale-95 transition cursor-pointer font-heading"
            title="Duplicate row"
          >
            <Copy size={13} className="text-slate-500" />
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            onClick={() => handleDeleteRow(row.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg active:scale-95 transition cursor-pointer font-heading"
            title="Delete row"
          >
            <Trash2 size={13} className="text-rose-500" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Card Form Content */}
      <div className="p-3.5 space-y-2.5">
        {/* Row 1: Employee & Date (Two Column Grid) */}
        {showEmployeeField ? (
          <div className="grid grid-cols-2 gap-2.5 items-start">
            {/* Field: Employee */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading truncate" title={isMedical ? 'Beneficiary Staff Member' : 'Employee'}>
                {isMedical ? 'Beneficiary' : 'Employee'} <span className="text-rose-500 font-bold">*</span>
              </label>
              <div className="relative">
                <Dropdown
                  value={row.employeeId}
                  onChange={(value) => handleRowChange(row.id, 'employeeId', value)}
                  options={sortedEmployees.map((employee) => ({
                    label: `${employee.name}${!isEmployeeActiveStatus(employee.status) ? ' (Inactive)' : ''}`,
                    value: employee.id
                  }))}
                  placeholder={isMedical ? "Beneficiary..." : "Select..."}
                  searchable
                  size="sm"
                  className="w-full [&>button]:h-9.5 [&>button]:rounded-xl [&>button]:border-slate-200 [&>button]:text-xs [&>button]:font-semibold [&>button]:shadow-2xs"
                  panelWidth="w-[min(20rem,calc(100vw-2rem))]"
                  mobileMenu
                  autoFocusSearch={false}
                  disabled={!canChooseEntryEmployee}
                />
              </div>
            </div>

            {/* Field: Date */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
                Date <span className="text-rose-500 font-bold">*</span>
              </label>
              <div className="relative">
                <DatePicker
                  selected={row.date ? parseISO(row.date) : null}
                  maxDate={activeModule === 'Add Expense' ? new Date() : undefined}
                  onChange={(date) => date && handleRowChange(row.id, 'date', format(date, 'yyyy-MM-dd'))}
                  dateFormat="dd MMM yyyy"
                  popperClassName="z-[99999]"
                  popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                  customInput={
                    <div className="flex h-9.5 w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none shadow-2xs hover:border-slate-300 transition">
                      <span className="truncate">{row.date ? format(parseISO(row.date), 'dd MMM yyyy') : 'Select'}</span>
                      <Calendar size={14} className="text-slate-400 shrink-0 ml-1" />
                    </div>
                  }
                />
              </div>
            </div>
          </div>
        ) : (
          /* Employee hidden (Self mode) */
          activeModule === 'Add Advance' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2.5">
                <label className="text-[10px] font-bold text-slate-500 tracking-wider uppercase font-heading shrink-0">
                  Date <span className="text-rose-500 font-bold">*</span>
                </label>
                <div className="flex-1 max-w-[180px]">
                  <DatePicker
                    selected={row.date ? parseISO(row.date) : null}
                    maxDate={activeModule === 'Add Expense' ? new Date() : undefined}
                    onChange={(date) => date && handleRowChange(row.id, 'date', format(date, 'yyyy-MM-dd'))}
                    dateFormat="dd MMM yyyy"
                    popperClassName="z-[99999]"
                    popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                    customInput={
                      <div className="flex h-9.5 w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none shadow-2xs hover:border-slate-300 transition">
                        <span className="truncate">{row.date ? format(parseISO(row.date), 'dd MMM yyyy') : 'Select date'}</span>
                        <Calendar size={14} className="text-slate-400 shrink-0 ml-1" />
                      </div>
                    }
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2.5">
                <label className="text-[10px] font-bold text-slate-500 tracking-wider uppercase font-heading shrink-0">
                  Payroll Month <span className="text-rose-500 font-bold">*</span>
                </label>
                <div className="flex-1 max-w-[180px]">
                  <input
                    type="month"
                    value={row.deductionMonth || getDefaultAdvanceDeductionMonth(row.date)}
                    onChange={(e) => handleRowChange(row.id, 'deductionMonth', e.target.value)}
                    className="flex h-9.5 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 cursor-pointer shadow-2xs text-center"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2.5">
              <label className="text-[10px] font-bold text-slate-500 tracking-wider uppercase font-heading shrink-0">
                Date <span className="text-rose-500 font-bold">*</span>
              </label>
              <div className="flex-1 max-w-[180px]">
                <DatePicker
                  selected={row.date ? parseISO(row.date) : null}
                  maxDate={activeModule === 'Add Expense' ? new Date() : undefined}
                  onChange={(date) => date && handleRowChange(row.id, 'date', format(date, 'yyyy-MM-dd'))}
                  dateFormat="dd MMM yyyy"
                  popperClassName="z-[99999]"
                  popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                  customInput={
                    <div className="flex h-9.5 w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none shadow-2xs hover:border-slate-300 transition">
                      <span className="truncate">{row.date ? format(parseISO(row.date), 'dd MMM yyyy') : 'Select date'}</span>
                      <Calendar size={14} className="text-slate-400 shrink-0 ml-1" />
                    </div>
                  }
                />
              </div>
            </div>
          )
        )}

        {/* Row for Payroll Month if Employee is visible and activeModule is Add Advance */}
        {showEmployeeField && activeModule === 'Add Advance' && (
          <div>
            <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
              Payroll Month <span className="text-rose-500 font-bold">*</span>
            </label>
            <input
              type="month"
              value={row.deductionMonth || getDefaultAdvanceDeductionMonth(row.date)}
              onChange={(e) => handleRowChange(row.id, 'deductionMonth', e.target.value)}
              className="flex h-9.5 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 cursor-pointer shadow-2xs text-center"
            />
            <p className="mt-1 text-[9px] text-slate-400">Target payroll deduction month for salary advance recovery.</p>
          </div>
        )}

        {/* Row 2: Category & Amount (Two Column Grid) */}
        <div className="grid grid-cols-2 gap-2.5 items-start">
          {/* Field: Category */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
              Category <span className="text-rose-500 font-bold">*</span>
            </label>
            <Dropdown
              value={row.category === 'custom' ? '' : row.category}
              onChange={(value) => {
                handleRowChange(row.id, 'category', value)
                if (enableSiteRemarks && isPetrolCategory(value) && !row.siteName && availableSiteNames?.length > 0) {
                  handleRowChange(row.id, 'siteName', availableSiteNames[0])
                }
              }}
              options={getRowCategoryOptions ? getRowCategoryOptions(row.category) : categories}
              placeholder="Select category..."
              size="sm"
              searchable
              allowCustom
              customActive={row.category === 'custom'}
              onAddOther={() => handleRowChange(row.id, 'category', 'custom')}
              className="w-full [&>button]:h-9.5 [&>button]:rounded-xl [&>button]:border-slate-200 [&>button]:text-xs [&>button]:font-semibold [&>button]:shadow-2xs"
              panelWidth="w-[min(20rem,calc(100vw-2rem))]"
              mobileMenu
              autoFocusSearch={false}
            />
          </div>

          {/* Field: Amount */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
              Amount <span className="text-rose-500 font-bold">*</span>
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 text-slate-400 text-xs font-semibold pointer-events-none select-none">
                ₹
              </span>
              <input
                type="number"
                value={row.amount}
                onChange={(e) => handleRowChange(row.id, 'amount', e.target.value)}
                className="h-9.5 w-full rounded-xl border border-slate-200 bg-white pl-6 pr-3 text-right text-xs font-bold text-slate-900 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition shadow-2xs font-mono"
                placeholder="0.00"
                inputMode="decimal"
                step="0.01"
              />
            </div>
          </div>
        </div>

        {/* Custom Category Input (if chosen) */}
        {row.category === 'custom' && (
          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="text"
              value={row.customCategory || ''}
              onChange={(e) => handleRowChange(row.id, 'customCategory', e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  saveNewCategory && saveNewCategory(row.id, row.customCategory)
                }
              }}
              className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-blue-500 bg-white shadow-2xs"
              placeholder="Type category & hit Enter..."
              autoFocus
            />
            <button
              type="button"
              onClick={() => saveNewCategory && saveNewCategory(row.id, row.customCategory)}
              className="h-9 px-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shrink-0 transition-colors shadow-sm font-heading cursor-pointer"
              title="Save category to organisation"
            >
              Save
            </button>
          </div>
        )}

        {/* Sub-badge: Petrol Details (Site Name & Vehicle - Compact Same Row) */}
        {isPetrolCategory(row.category) && (
          <div className="rounded-xl bg-emerald-50/50 p-2.5 border border-emerald-200/70 space-y-2">
            {/* Field: Site Name */}
            {enableSiteRemarks && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 font-heading shrink-0">
                    Site Name <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex-1 min-w-0 max-w-[210px]">
                    <Dropdown
                      value={row.siteName === 'custom' ? '' : (row.siteName || '')}
                      onChange={(val) => {
                        handleRowChange(row.id, 'siteName', val)
                        handleRowChange(row.id, 'isCustomSite', false)
                      }}
                      options={availableSiteNames}
                      placeholder="Select site..."
                      size="sm"
                      searchable
                      allowCustom
                      customActive={row.isCustomSite}
                      onAddOther={() => {
                        handleRowChange(row.id, 'isCustomSite', true)
                        handleRowChange(row.id, 'siteName', '')
                      }}
                      className="w-full [&>button]:h-9 [&>button]:rounded-lg [&>button]:border-emerald-300 [&>button]:text-xs [&>button]:font-semibold [&>button]:bg-white [&>button]:shadow-2xs"
                      panelWidth="w-[min(20rem,calc(100vw-2rem))]"
                      mobileMenu
                      autoFocusSearch={false}
                    />
                  </div>
                </div>
                {row.isCustomSite && (
                  <input
                    type="text"
                    value={row.siteName || ''}
                    onChange={(e) => handleRowChange(row.id, 'siteName', e.target.value)}
                    className="h-9 w-full rounded-lg border border-emerald-300 px-3 text-xs outline-none focus:border-emerald-500 bg-white shadow-2xs font-body"
                    placeholder="Type custom site name..."
                    autoFocus
                  />
                )}
              </div>
            )}

            {/* Field: Vehicle No */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-emerald-900 font-heading">
                    Vehicle No
                  </label>
                  {row.vehicleNo && (
                    <button
                      type="button"
                      onClick={() => handleSelectVehicle && handleSelectVehicle(row.id, null)}
                      className="text-[10px] text-rose-600 hover:text-rose-800 font-semibold cursor-pointer underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex-1 min-w-0 max-w-[210px]">
                  <Dropdown
                    value={row.vehicleLabel || (row.vehicleNo ? `${row.vehicleName ? `${row.vehicleName} - ` : ''}${row.vehicleNo}` : '')}
                    onChange={(val) => {
                      const found = vehicleOptions?.find(v => v.label === val)
                      if (found) {
                        handleSelectVehicle && handleSelectVehicle(row.id, found)
                      } else if (val) {
                        const clean = String(val).toUpperCase().replace(/[^A-Z0-9]/g, '')
                        handleSelectVehicle && handleSelectVehicle(row.id, { id: null, name: '', number: clean, label: clean })
                      } else {
                        handleSelectVehicle && handleSelectVehicle(row.id, null)
                      }
                    }}
                    options={vehicleOptions?.map(v => v.label) || []}
                    placeholder="Select vehicle (optional)..."
                    size="sm"
                    searchable
                    allowCustom
                    customActive={row.isCustomVehicle}
                    onAddOther={() => {
                      handleRowChange(row.id, 'isCustomVehicle', true)
                    }}
                    className="w-full [&>button]:h-9 [&>button]:rounded-lg [&>button]:border-emerald-300 [&>button]:text-xs [&>button]:font-semibold [&>button]:bg-white [&>button]:shadow-2xs"
                    panelWidth="w-[min(20rem,calc(100vw-2rem))]"
                    mobileMenu
                    autoFocusSearch={false}
                  />
                </div>
              </div>
              {row.isCustomVehicle && (
                <input
                  type="text"
                  value={row.customVehicleNo || ''}
                  onChange={(e) => {
                    const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                    handleRowChange(row.id, 'customVehicleNo', clean)
                    handleSelectVehicle && handleSelectVehicle(row.id, { id: null, name: '', number: clean, label: clean })
                  }}
                  className="h-9 w-full rounded-lg border border-emerald-300 px-3 text-xs outline-none focus:border-emerald-500 font-mono bg-white uppercase shadow-2xs"
                  placeholder="Type vehicle number..."
                  autoFocus
                />
              )}
            </div>
          </div>
        )}

        {/* Row 3: Brief Description */}
        <div>
          <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
            Brief Description
          </label>
          <input
            type="text"
            value={row.reason}
            onChange={(e) => handleRowChange(row.id, 'reason', e.target.value)}
            className="h-9.5 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition shadow-2xs placeholder:text-slate-400 font-body"
            placeholder="e.g. Client lunch meeting in Chicago..."
          />
        </div>

        {/* Healthcare Medical Details */}
        {isMedical && (
          <div className="rounded-xl bg-rose-50/70 border border-rose-200/80 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 font-heading">
                <HeartPulse size={14} className="text-rose-600" />
                <span>Medical Healthcare Claim</span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 bg-rose-100/70 px-2 py-0.5 rounded-full font-mono">
                Healthcare
              </span>
            </div>
            {(row.beneficiaryEmployeeId || (row.employeeId && selfEmployeeId && row.employeeId !== selfEmployeeId)) && (
              <div className="flex items-center justify-between text-[11px] bg-white/90 p-2 rounded-lg border border-rose-200">
                <span className="text-slate-600">Beneficiary: <strong className="text-slate-900">{sortedEmployees.find(e => e.id === (row.beneficiaryEmployeeId || row.employeeId))?.name || row.beneficiaryEmployeeName}</strong></span>
                <button
                  type="button"
                  onClick={() => {
                    handleRowChange(row.id, 'beneficiaryEmployeeId', '');
                    handleRowChange(row.id, 'beneficiaryEmployeeName', '');
                    handleRowChange(row.id, 'paidTo', '');
                    handleRowChange(row.id, 'paidToName', '');
                    handleRowChange(row.id, 'paidToType', null);
                    if (selfEmployeeId) handleRowChange(row.id, 'employeeId', selfEmployeeId);
                  }}
                  className="text-blue-600 font-bold hover:underline text-[10px]"
                >
                  Reset to Myself
                </button>
              </div>
            )}
            <label className="flex items-start gap-2 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={row.isDeductible !== false}
                onChange={(e) => handleRowChange(row.id, 'isDeductible', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <div className="text-xs">
                <span className="font-semibold text-slate-800 block">Deductible from Payroll</span>
                <span className="text-[10px] text-slate-500 block leading-tight">
                  {row.isDeductible !== false
                    ? 'Amount will be recovered through monthly salary deductions.'
                    : 'Company-funded healthcare grant. Excluded from payroll salary recovery.'}
                </span>
              </div>
            </label>
          </div>
        )}

        {/* Non-Medical Expense: Optional Payroll Deduction (e.g. Company-Paid Food Expense) */}
        {activeModule === 'Add Expense' && !isMedical && (
          <div className="rounded-xl bg-amber-50/50 border border-amber-200/80 p-2.5 space-y-2">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={row.isDeductible === true}
                onChange={(e) => {
                  const checked = e.target.checked
                  handleRowChange(row.id, 'isDeductible', checked)
                  if (checked && !row.deductionMonth) {
                    handleRowChange(row.id, 'deductionMonth', getDefaultAdvanceDeductionMonth(row.date))
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <div className="text-xs">
                <span className="font-semibold text-slate-800 block">Deduct from Salary Payable</span>
                <span className="text-[10px] text-slate-500 block leading-tight">
                  Record as company-paid expense (e.g. food) and deduct from the employee&apos;s monthly total payable.
                </span>
              </div>
            </label>
            {row.isDeductible === true && (
              <div className="flex items-center justify-between gap-2 pl-6">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Payroll Month</span>
                <input
                  type="month"
                  value={row.deductionMonth || getDefaultAdvanceDeductionMonth(row.date)}
                  onChange={(e) => handleRowChange(row.id, 'deductionMonth', e.target.value)}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-800"
                />
              </div>
            )}
          </div>
        )}

        {/* Optional Payout & Project Rows */}
        {((!portalMode && showSessionPayout) || showProjectColumn) && (
          <div className={`grid ${(!portalMode && showSessionPayout) && showProjectColumn ? 'grid-cols-2' : 'grid-cols-1'} gap-3 items-start`}>
            {!portalMode && showSessionPayout && (
              <div>
                <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
                  Payout <span className="text-rose-500">*</span>
                </label>
                <select
                  value={row.payoutMethod}
                  onChange={(e) => handleRowChange(row.id, 'payoutMethod', e.target.value)}
                  className="h-9.5 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500 shadow-2xs cursor-pointer"
                >
                  <option value="Immediate">Immediate</option>
                  <option value="With Salary">Monthly</option>
                </select>
              </div>
            )}
            {showProjectColumn && (
              <div>
                <label className="block text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
                  Project
                </label>
                <select
                  value={row.project}
                  onChange={(e) => handleRowChange(row.id, 'project', e.target.value)}
                  className="h-9.5 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500 shadow-2xs cursor-pointer"
                >
                  <option value="">Select project...</option>
                  <option value="P-0001">P-0001</option>
                  <option value="P-0002">P-0002</option>
                  <option value="P-0008">P-0008</option>
                  <option value="P-0012">P-0012</option>
                  <option value="Site visit - Client Meeting">Site visit - Client Meeting</option>
                </select>
              </div>
            )}
          </div>
        )}

        {/* Advance Fields & Paid To Popover */}
        {showAdvanceFields && (
          <div className="rounded-xl bg-slate-50/80 p-3 border border-slate-200/80">
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 font-heading">
                Paid to / advance reference
              </label>
              {(row.paidTo || row.paidToCustomName) && (
                <button
                  type="button"
                  onClick={() => {
                    handleRowChange(row.id, 'paidTo', '')
                    handleRowChange(row.id, 'paidToCustomName', '')
                    handleRowChange(row.id, 'paidToName', '')
                  }}
                  className="text-[10px] text-rose-600 hover:text-rose-800 font-semibold cursor-pointer underline"
                >
                  Clear
                </button>
              )}
            </div>
            <PaidToDropdown rowId={row.id} row={row} isMobile />
          </div>
        )}
        {categoryRequiresPaidTo && !showAdvanceFields && (
          <div className="rounded-xl bg-blue-50/70 p-3 border border-blue-200/70">
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-blue-700 font-heading">
                Paid to (Recipient) <span className="text-rose-500">*</span>
              </label>
              {(row.paidTo || row.paidToCustomName) && (
                <button
                  type="button"
                  onClick={() => {
                    handleRowChange(row.id, 'paidTo', '')
                    handleRowChange(row.id, 'paidToCustomName', '')
                    handleRowChange(row.id, 'paidToName', '')
                  }}
                  className="text-[10px] text-rose-600 hover:text-rose-800 font-semibold cursor-pointer underline"
                >
                  Clear
                </button>
              )}
            </div>
            <PaidToDropdown rowId={row.id} row={row} isMobile />
          </div>
        )}
      </div>
    </article>
  )
}

export default function AdvanceExpenseTab({ defaultModule, activeModule: activeModuleProp, onModuleChange, onDirtyChange, portalMode = false, portalEmployeeId = null }) {
  const { user } = useAuth()
  const { employees } = useEmployees(user?.orgId)
  const { subcontractors, activeSubcontractors, subcontractorNames, quickAddSubcontractorName } = useSubcontractors(user?.orgId, user)
  
  // Sort employees: Active employees at top, Inactive employees at bottom
  const sortedEmployees = useMemo(() => {
    const visibleEmployees = portalMode && portalEmployeeId
      ? employees.filter((employee) => employee.id === portalEmployeeId)
      : employees
    return [...visibleEmployees].sort((a, b) => {
      const aActive = isEmployeeActiveStatus(a.status) ? 0 : 1
      const bActive = isEmployeeActiveStatus(b.status) ? 0 : 1
      if (aActive !== bActive) return aActive - bActive
      return (a.name || '').localeCompare(b.name || '')
    })
  }, [employees, portalEmployeeId, portalMode])
  const queryClient = useQueryClient()
  // Fetch org settings
  const { data: orgSettings = {} } = useQuery({
    queryKey: ['orgSettings', user?.orgId],
    queryFn: async () => {
      if (!user?.orgId) return {}
      const orgSnap = await getDoc(doc(db, 'organisations', user.orgId))
      return orgSnap.exists() ? orgSnap.data() : {}
    },
    enabled: !!user?.orgId
  })
  const draftDirtyRef = useRef(false)
  const [internalActiveModule, setInternalActiveModule] = useState(defaultModule || 'Add Advance')
  const activeModule = activeModuleProp !== undefined ? activeModuleProp : internalActiveModule
  const setActiveModule = (mod) => {
    setInternalActiveModule(mod)
    if (onModuleChange) onModuleChange(mod)
  }

  useEffect(() => {
    if (activeModuleProp !== undefined && activeModuleProp !== internalActiveModule) {
      setInternalActiveModule(activeModuleProp)
    }
  }, [activeModuleProp])

  useEffect(() => {
    if (defaultModule && activeModuleProp === undefined) {
      setInternalActiveModule(defaultModule)
    }
  }, [defaultModule, activeModuleProp])

  const [advanceCategoriesList, setAdvanceCategoriesList] = useState(DEFAULT_ADVANCE_CATEGORIES)
  const [expenseCategoriesList, setExpenseCategoriesList] = useState(DEFAULT_EXPENSE_CATEGORIES)
  const [companyAccountsList, setCompanyAccountsList] = useState(DEFAULT_COMPANY_ACCOUNTS)

  const isCategoryPayableToOthers = useCallback((categoryName) => {
    if (!categoryName) return false
    const clean = String(categoryName).replace(/\s*\[[^\]]*\]\s*$/, '').trim().toLowerCase()
    if (clean.includes('given to others') || clean.includes('salary to others') || clean.includes('cash advance') || isSubcontractorCategory(clean)) return true
    const found = (expenseCategoriesList || []).find(c => {
      const name = (typeof c === 'string' ? c : c?.name || '').toLowerCase().trim()
      return name === clean
    })
    return found ? !!found.payableToOthers : false
  }, [expenseCategoriesList])

  // Categories strictly partitioned by type
  const advanceCategoriesOnly = useMemo(() => {
    const list = advanceCategoriesList && advanceCategoriesList.length > 0
      ? advanceCategoriesList
      : DEFAULT_ADVANCE_CATEGORIES
    const names = list
      .map(c => typeof c === 'string' ? c : c?.name)
      .filter(Boolean)
      .filter(c => !isPetrolCategory(c))
    if (!names.some(c => c.toLowerCase().trim() === 'cash advance')) {
      names.unshift('Cash Advance')
    }
    if (!names.some(c => c.toLowerCase().trim() === 'given to others')) {
      names.push('Given to Others')
    }
    if (!names.some(c => isSubcontractorCategory(c))) {
      names.push('Subcontractor Payment')
    }
    const globalMedAdv = orgSettings?.medicalEligibility?.advanceCategory || 'Medical Advance'
    if (!names.some(c => isMedicalCategory(c))) {
      names.push(globalMedAdv)
    }
    return names
  }, [advanceCategoriesList, orgSettings?.medicalEligibility?.advanceCategory])

  const expenseCategoriesOnly = useMemo(() => {
    const list = expenseCategoriesList && expenseCategoriesList.length > 0
      ? expenseCategoriesList
      : DEFAULT_EXPENSE_CATEGORIES
    const names = list.map(c => typeof c === 'string' ? c : c?.name).filter(Boolean)
    if (!names.some(c => c.toLowerCase() === 'petrol')) names.unshift('Petrol')
    if (!names.some(c => c.toLowerCase().replace(/[\s_-]+/g, '') === 'sitepetrol')) names.splice(1, 0, 'Sitepetrol')
    if (!names.some(c => isSubcontractorCategory(c))) {
      names.push('Subcontractor Payment')
    }
    const globalMedExp = orgSettings?.medicalEligibility?.expenseCategory || 'Medical Expense'
    if (!names.some(c => isMedicalCategory(c))) {
      names.push(globalMedExp)
    }
    return names
  }, [expenseCategoriesList, orgSettings?.medicalEligibility?.expenseCategory])

  // Active categories for the current module ('Add Advance' vs 'Add Expense')
  const activeCategories = useMemo(() => {
    if (activeModule === 'Add Advance') {
      return advanceCategoriesOnly
    }
    if (activeModule === 'Add Expense') {
      return expenseCategoriesOnly
    }
    return [...new Set([...advanceCategoriesOnly, ...expenseCategoriesOnly])]
  }, [activeModule, advanceCategoriesOnly, expenseCategoriesOnly])

  // Combined categories for general references
  const categories = useMemo(() => {
    return [...new Set([...advanceCategoriesOnly, ...expenseCategoriesOnly])]
  }, [advanceCategoriesOnly, expenseCategoriesOnly])

  // Classify entry type accurately (even for older/historical documents)
  const getAccountingEntryType = useCallback((entry) => {
    return resolveAccountingEntryType(entry, advanceCategoriesList, expenseCategoriesList)
  }, [advanceCategoriesList, expenseCategoriesList])

  // Category options scoped to the active module, while preserving any category currently selected on the row
  const getRowCategoryOptions = useCallback((rowCat) => {
    const list = activeModule === 'Add Advance' ? advanceCategoriesOnly : expenseCategoriesOnly
    if (!rowCat) return list
    if (list.includes(rowCat)) return list
    return [rowCat, ...list]
  }, [activeModule, advanceCategoriesOnly, expenseCategoriesOnly])

  const [enableSiteRemarks, setEnableSiteRemarks] = useState(true)
  const [orgRemarksOptions, setOrgRemarksOptions] = useState([])
  const [sites, setSites] = useState([])

  const availableSiteNames = useMemo(() => {
    return [...new Set([...sites, ...orgRemarksOptions])].filter(Boolean)
  }, [sites, orgRemarksOptions])

  // Registered Fleet Vehicles for petrol/fuel linking
  const { data: registeredVehicles = [] } = useQuery({
    queryKey: ['vehicles', user?.orgId],
    queryFn: async () => {
      if (!user?.orgId) return []
      const q = query(collection(db, 'organisations', user.orgId, 'vehicles'), orderBy('createdAt', 'desc'))
      const snap = await getDocs(q)
      return snap.docs.map(d => {
        const raw = d.data()
        return {
          id: d.id,
          ...raw,
          vehicleNo: raw.vehicleNo ? String(raw.vehicleNo).toUpperCase().replace(/[^A-Z0-9]/g, '') : '',
          rcNo: raw.rcNo ? String(raw.rcNo).toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
        }
      })
    },
    enabled: !!user?.orgId
  })

  const vehicleOptions = useMemo(() => {
    return registeredVehicles.map(v => {
      const name = String(v.name || v.model || v.vehicleModel || '').trim()
      const number = String(v.vehicleNo || v.regNo || v.rcNo || '').toUpperCase().trim()
      const label = number ? (name ? `${name} - ${number}` : number) : name
      return {
        id: v.id,
        name,
        number,
        label,
        raw: v
      }
    }).filter(v => v.label)
  }, [registeredVehicles])

  // LocalStorage persistence helpers
  const LS_KEY = 'hrflow_expense_draft'
  const loadDraft = () => {
    try {
      const saved = localStorage.getItem(LS_KEY)
      if (saved) return JSON.parse(saved)
    } catch (e) { /* ignore parse errors */ }
    return null
  }
  const draft = loadDraft()

  const [addRows, setAddRows] = useState(() => {
    if (draft?.addRows?.length) return draft.addRows
    const todayDate = new Date().toISOString().split('T')[0]
    return [{ id: Date.now(), date: todayDate, deductionMonth: getDefaultAdvanceDeductionMonth(todayDate), manualDeductionMonth: false, employeeId: '', category: '', amount: '', reason: '', project: '', requestType: 'Reimbursement', payoutMethod: 'Immediate', transferredToName: '', paidTo: '', paidToType: 'employee', paidToCustomName: '', siteName: '', vehicleId: null, vehicleNo: '', vehicleName: '', vehicleNumber: '', vehicleLabel: '', customVehicleNo: '', isMedical: false, isDeductible: false }]
  })

  // Sanitize rows ONLY when actually switching between Add Advance and Add Expense so categories don't leak,
  // without clearing rows when simply adding or saving a new category within the same module.
  const prevActiveModuleRef = useRef(activeModule)
  useEffect(() => {
    if (prevActiveModuleRef.current === activeModule) return
    const prevModule = prevActiveModuleRef.current
    prevActiveModuleRef.current = activeModule

    // Only sanitize when switching between Add Advance and Add Expense
    if (
      (prevModule === 'Add Advance' && activeModule === 'Add Expense') ||
      (prevModule === 'Add Expense' && activeModule === 'Add Advance')
    ) {
      setShowAdvanceFields(false)
      setShowProjectColumn(false)
      if (activeModule === 'Add Advance') {
        setAddRows(prev => prev.map(row => {
          if (row.category && isPetrolCategory(row.category)) {
            return { ...row, category: '', customCategory: '' }
          }
          if (row.category && advanceCategoriesOnly.some(c => c.toLowerCase() === row.category.toLowerCase())) {
            return row
          }
          if (row.category && isExpenseCategory(row.category, expenseCategoriesList)) {
            return { ...row, category: '', customCategory: '' }
          }
          return row
        }))
      } else if (activeModule === 'Add Expense') {
        setAddRows(prev => prev.map(row => {
          if (row.category && (isPetrolCategory(row.category) || expenseCategoriesOnly.some(c => c.toLowerCase() === row.category.toLowerCase()))) {
            return row
          }
          if (row.category && row.category.toLowerCase() !== 'others' && isAdvanceCategory(row.category, advanceCategoriesList)) {
            return { ...row, category: '', customCategory: '' }
          }
          return row
        }))
      }
    }
  }, [activeModule, advanceCategoriesOnly, expenseCategoriesOnly, advanceCategoriesList, expenseCategoriesList])

  const hasUnsavedEntries = useMemo(() => addRows.some((row) => (
    Boolean(row.category?.trim()) ||
    Boolean(row.customCategory?.trim()) ||
    Number(row.amount) > 0 ||
    Boolean(row.reason?.trim()) ||
    Boolean(row.project?.trim()) ||
    Boolean(row.paidTo) ||
    Boolean(row.paidToCustomName?.trim())
  )), [addRows])

  const [expenseMode, setExpenseMode] = useState(draft?.expenseMode || 'self')
  const [sessionDate, setSessionDate] = useState(() => draft?.sessionDate || new Date().toISOString().split('T')[0])
  const [sessionAccount, setSessionAccount] = useState(draft?.sessionAccount || 'Petty Cash - HO')
  const [sessionDefaultEmp, setSessionDefaultEmp] = useState(draft?.sessionDefaultEmp || '')
  const [sessionPayout, setSessionPayout] = useState(draft?.sessionPayout || 'Immediate')
  const [showAdvanceFields, setShowAdvanceFields] = useState(false)
  const [showAdvancedColumns, setShowAdvancedColumns] = useState(false)
  const [showShortcutsModal, setShowShortcutsModal] = useState(false)
  const [showAdvanceFieldsDropdown, setShowAdvanceFieldsDropdown] = useState(false)
  const [advanceFieldsDropdownPos, setAdvanceFieldsDropdownPos] = useState({ top: 200, left: 200 })
  const advanceFieldsButtonRef = useRef(null)
  const [showProjectColumn, setShowProjectColumn] = useState(false)
  const [showSessionEmployee, setShowSessionEmployee] = useState(draft?.showSessionEmployee ?? true)
  const [showSessionAccount, setShowSessionAccount] = useState(draft?.showSessionAccount ?? true)
  const [showSessionPayout, setShowSessionPayout] = useState(draft?.showSessionPayout ?? true)
  const [showDraftSaved, setShowDraftSaved] = useState(false)
  const [isMobileReportExpanded, setIsMobileReportExpanded] = useState(false)
  const [activePaidToRowId, setActivePaidToRowId] = useState(null)
  const [paidToPopoverPos, setPaidToPopoverPos] = useState({ top: 200, left: 200 })
  const [paidToSearchTerm, setPaidToSearchTerm] = useState('')
  const advanceFieldsDropdownRef = useRef(null)
  const paidToPopoverRef = useRef(null)
  const [activeSiteRowId, setActiveSiteRowId] = useState(null)
  const [sitePopoverPos, setSitePopoverPos] = useState({ top: 200, left: 200 })
  const [siteSearchTerm, setSiteSearchTerm] = useState('')
  const [isCustomSiteActive, setIsCustomSiteActive] = useState(false)
  const sitePopoverRef = useRef(null)
  const [activeVehicleRowId, setActiveVehicleRowId] = useState(null)
  const [vehiclePopoverPos, setVehiclePopoverPos] = useState({ top: 200, left: 200 })
  const [vehicleSearchTerm, setVehicleSearchTerm] = useState('')
  const [isCustomVehicleActive, setIsCustomVehicleActive] = useState(false)
  const vehiclePopoverRef = useRef(null)
  const [activeMedicalRowId, setActiveMedicalRowId] = useState(null)
  const [medicalPopoverPos, setMedicalPopoverPos] = useState({ top: 200, left: 200 })
  const [medicalSearchTerm, setMedicalSearchTerm] = useState('')
  const medicalPopoverRef = useRef(null)

  const updateAdvanceFieldsDropdownPos = useCallback(() => {
    if (advanceFieldsButtonRef.current) {
      const rect = advanceFieldsButtonRef.current.getBoundingClientRect()
      const dropdownWidth = 256
      let left = rect.right - dropdownWidth
      if (left < 10) left = 10
      if (left + dropdownWidth > window.innerWidth - 10) {
        left = Math.max(10, window.innerWidth - dropdownWidth - 10)
      }
      setAdvanceFieldsDropdownPos({
        top: rect.bottom + 6,
        left
      })
    }
  }, [])

  const toggleAdvanceFieldsDropdown = () => {
    if (!showAdvanceFieldsDropdown) {
      updateAdvanceFieldsDropdownPos()
      setShowAdvanceFieldsDropdown(true)
    } else {
      setShowAdvanceFieldsDropdown(false)
    }
  }

  useEffect(() => {
    if (!showAdvanceFieldsDropdown) return
    const handleReposition = () => {
      updateAdvanceFieldsDropdownPos()
    }
    window.addEventListener('scroll', handleReposition, true)
    window.addEventListener('resize', handleReposition)
    return () => {
      window.removeEventListener('scroll', handleReposition, true)
      window.removeEventListener('resize', handleReposition)
    }
  }, [showAdvanceFieldsDropdown, updateAdvanceFieldsDropdownPos])

  // Auto-save draft to localStorage on state changes
  useEffect(() => {
    const draftData = {
      addRows,
      expenseMode,
      sessionDate,
      sessionAccount,
      sessionDefaultEmp,
      sessionPayout,
      showAdvanceFields: false,
      showProjectColumn: false,
      showSessionEmployee,
      showSessionAccount,
      showSessionPayout,
    }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(draftData))
    } catch (e) { /* quota exceeded, ignore */ }
  }, [addRows, expenseMode, sessionDate, sessionAccount, sessionDefaultEmp, sessionPayout, showAdvanceFields, showProjectColumn, showSessionEmployee, showSessionAccount, showSessionPayout, activeModule])

  useEffect(() => {
    draftDirtyRef.current = hasUnsavedEntries
    onDirtyChange?.(hasUnsavedEntries)
  }, [hasUnsavedEntries, onDirtyChange])
  
  // Reports Filter States
  const today = new Date().toISOString().split('T')[0]
  const firstDayOfMonth = new Date().toISOString().slice(0, 8) + '01'
  
  const [reportMonth, setReportMonth] = useState(new Date().toISOString().slice(0, 7)) // YYYY-MM
  const [summaryMonth, setSummaryMonth] = useState(new Date().toISOString().slice(0, 7))
  const [summaryPeriodMode, setSummaryPeriodMode] = useState('month') // 'month' | 'range'
  const [summaryFromDate, setSummaryFromDate] = useState(firstDayOfMonth)
  const [summaryToDate, setSummaryToDate] = useState(today)
  const [reportFromDate, setReportFromDate] = useState(firstDayOfMonth)
  const [reportToDate, setReportToDate] = useState(today)
  const [reportSelectedEmployees, setReportSelectedEmployees] = useState([]) // Multi-select
  const [reportFilterCategories, setReportFilterCategories] = useState([]) // Multi-select
  const [reportFilterRemarks, setReportFilterRemarks] = useState('')
  const [reportFilterTxn, setReportFilterTxn] = useState('')
  const [reportFilterType, setReportFilterType] = useState('All') // All | Advance | Expense
  const [reportFilterPayout, setReportFilterPayout] = useState('All') // All | Immediate | With Salary
  const [reportFilterProject, setReportFilterProject] = useState('')
  const [reportFilterMedical, setReportFilterMedical] = useState('All') // All | Medical | Deductible | Non-Deductible
  const [reportActiveTab, setReportActiveTab] = useState('register') // 'register' | 'medical'
  const [reportViewMode, setReportViewMode] = useState('table') // 'table' | 'calendar'
  const [calendarDisplayMonth, setCalendarDisplayMonth] = useState(() => new Date())
  const [calendarSelectedDate, setCalendarSelectedDate] = useState(() => new Date())
  const [calendarPanelTab, setCalendarPanelTab] = useState('transactions') // 'transactions' | 'category' | 'employee'
  const [calendarSideTypeFilter, setCalendarSideTypeFilter] = useState('All') // 'All' | 'Expense' | 'Advance'
  const [medicalQuotaSearch, setMedicalQuotaSearch] = useState('')

  const toggleReportFilterCategory = (cat) => {
    setReportFilterCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    )
  }

  // When reportFilterType changes, drop incompatible category selections
  useEffect(() => {
    if (!reportFilterCategories.length) return
    const next = reportFilterCategories.filter((cat) => {
      if (reportFilterType === 'Advance') {
        const inAdvance = advanceCategoriesOnly.some((c) => c.toLowerCase() === cat.toLowerCase())
        const onlyExpense = !inAdvance && isExpenseCategory(cat, expenseCategoriesList)
        return !onlyExpense
      }
      if (reportFilterType === 'Expense') {
        const inExpense = expenseCategoriesOnly.some((c) => c.toLowerCase() === cat.toLowerCase())
        const onlyAdvance = !inExpense && isAdvanceCategory(cat, advanceCategoriesList)
        return !onlyAdvance
      }
      return true
    })
    if (next.length !== reportFilterCategories.length) {
      setReportFilterCategories(next)
    }
  }, [reportFilterType, reportFilterCategories, advanceCategoriesOnly, expenseCategoriesOnly, advanceCategoriesList, expenseCategoriesList])

  const [filteredEntries, setFilteredEntries] = useState([])
  const [reportApplied, setReportApplied] = useState(false)
  const [reportSelectedEntryIds, setReportSelectedEntryIds] = useState([])
  const [bulkDeletingReports, setBulkDeletingReports] = useState(false)
  
  // Filter dropdown states
  const [employeeDropdownOpen, setEmployeeDropdownOpen] = useState(false)
  const [fromDateDropdownOpen, setFromDateDropdownOpen] = useState(false)
  const [toDateDropdownOpen, setToDateDropdownOpen] = useState(false)
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false)
  const [moreDropdownOpen, setMoreDropdownOpen] = useState(false)
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false)
  
  // Refs for dropdown containers
  const employeeDropdownRef = useRef(null)
  const fromDateDropdownRef = useRef(null)
  const toDateDropdownRef = useRef(null)
  const categoryDropdownRef = useRef(null)
  const moreDropdownRef = useRef(null)
  const exportDropdownRef = useRef(null)
  
  // Refs for date inputs to auto-open date picker
  const fromDateInputRef = useRef(null)
  const toDateInputRef = useRef(null)
  
  // Ref for reports container (screenshot)
  const reportsContainerRef = useRef(null)
  
  // Ref for CSV file input
  const csvFileInputRef = useRef(null)
  
  // Helper to close all dropdowns
  const closeAllDropdowns = () => {
    setEmployeeDropdownOpen(false)
    setFromDateDropdownOpen(false)
    setToDateDropdownOpen(false)
    setCategoryDropdownOpen(false)
    setMoreDropdownOpen(false)
    setExportDropdownOpen(false)
  }
  
  // Ref for current toDate value (for interval callback)
  const reportToDateRef = useRef(reportToDate)
  reportToDateRef.current = reportToDate

  // Auto-update 'to' date to today when a new day starts (only on mount, not when user changes date)
  useEffect(() => {
    const checkAndUpdateDate = () => {
      const currentDate = new Date().toISOString().split('T')[0]
      const storedDate = reportToDateRef.current
      // Only update if the stored date is in the past (not future)
      if (storedDate && storedDate < currentDate) {
        setReportToDate(currentDate)
      }
    }
    
    // Check immediately on mount
    checkAndUpdateDate()
    
    // Set up interval to check every minute
    const interval = setInterval(checkAndUpdateDate, 60000)
    
    return () => clearInterval(interval)
  }, [])
  
  // Transferred To Modal State
  const [transferModalRowId, setTransferModalRowId] = useState(null)

  // Paid To state (managed internally by reusable Dropdown)

  // Side Drawer State for Approvals
  const [approvalDrawerOpen, setApprovalDrawerOpen] = useState(false)
  const [submittedItems, setSubmittedItems] = useState([]) // Store submitted items, not fetch all
  const [selectedForApproval, setSelectedForApproval] = useState([]) // Track selected items for bulk approval
  const [drawerLoading, setDrawerLoading] = useState(false)
  const [bulkProcessing, setBulkProcessing] = useState(false) // Track bulk approval processing
  
  // Recently Deleted State
  const [showDeletedModal, setShowDeletedModal] = useState(false)
  const [selectedDeletedEntryIds, setSelectedDeletedEntryIds] = useState([])
  const [expandedRecentDates, setExpandedRecentDates] = useState([])

  useEffect(() => {
    setExpandedRecentDates([])
  }, [activeModule, expenseMode])

  const [summaryEmployeeSearch, setSummaryEmployeeSearch] = useState('')
  const [selectedSummaryEmployeeId, setSelectedSummaryEmployeeId] = useState(null)
  const [isSwitchingSummaryEmp, setIsSwitchingSummaryEmp] = useState(false)
  const [cashSummaryRightView, setCashSummaryRightView] = useState('advances') // 'advances' | 'categories'
  const [cashSummaryRightSearch, setCashSummaryRightSearch] = useState('')
  const [cashSummaryChartMode, setCashSummaryChartMode] = useState('employee_advances') // 'employee_advances' | 'advance_types' | 'expense_categories'
  const [employeeBalancesLimit, setEmployeeBalancesLimit] = useState(25)
  const [advancesBreakdownLimit, setAdvancesBreakdownLimit] = useState(25)
  const [categoriesTableLimit, setCategoriesTableLimit] = useState(25)
  const [voucherRegisterLimit, setVoucherRegisterLimit] = useState(30)
  const [voucherRegisterSearch, setVoucherRegisterSearch] = useState('')
  const [expandedAdvanceEmpIds, setExpandedAdvanceEmpIds] = useState(() => new Set())

  const toggleAdvanceEmpExpand = useCallback((empId) => {
    setExpandedAdvanceEmpIds((prev) => {
      const next = new Set(prev)
      if (next.has(empId)) {
        next.delete(empId)
      } else {
        next.add(empId)
      }
      return next
    })
  }, [])

  const [successModal, setSuccessModal] = useState({ open: false, title: '', message: '' })
  const [portalEditForm, setPortalEditForm] = useState(null)

  const isAdmin = user?.role?.toLowerCase() === 'admin'
  const isAccountant = user?.role?.toLowerCase() === 'accountant'
  const isHR = user?.role?.toLowerCase() === 'hr' || isAdmin
  const isMD = user?.role?.toLowerCase() === 'md' || isAdmin
  const canSelectAll = !portalMode && (isAdmin || isAccountant)
  const canChooseEntryEmployee = canSelectAll || (
    !portalMode
    && ['Add Expense', 'Add Advance'].includes(activeModule)
    && expenseMode === 'employee'
  )

  // For editing
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState({})
  const [isEditCustomSite, setIsEditCustomSite] = useState(false)
  const [revokeAdvance, setRevokeAdvance] = useState(true)

  // For converting advance to loan schedule
  const [convertingLoanAdvance, setConvertingLoanAdvance] = useState(null)
  const [loanConvertForm, setLoanConvertForm] = useState({ emiAmount: '', remarks: '' })
  const [loanConvertSubmitting, setLoanConvertSubmitting] = useState(false)

  // Available categories grouped for the Edit Modal
  const editCategories = useMemo(() => {
    const isAdv = getAccountingEntryType(editForm) === 'Advance'
    const advanceSet = new Set([
      'Cash Advance',
      'Salary Advance',
      'Travel Advance',
      'Site Advance',
      'Medical Advance',
      'Festival Advance',
      'Given to Others',
      'Others',
      ...advanceCategoriesOnly
    ])
    const expenseSet = new Set([
      'Petrol',
      'Sitepetrol',
      'Food & Refreshment',
      'Office Supplies',
      'Hotel & Lodging',
      'Travel & Taxi',
      'Stationery',
      'Given to Others',
      'Subcontractor Payment',
      'Commission',
      ...expenseCategoriesOnly
    ])
    if (editForm.category) {
      if (isAdv) {
        advanceSet.add(editForm.category)
      } else {
        expenseSet.add(editForm.category)
      }
    }
    return {
      advance: Array.from(advanceSet).filter(Boolean),
      expense: Array.from(expenseSet).filter(Boolean)
    }
  }, [editForm, advanceCategoriesOnly, expenseCategoriesOnly, getAccountingEntryType])

  const isEditTransfer = useMemo(() => {
    const cat = (editForm.category || '').toLowerCase().trim()
    const isAdv = getAccountingEntryType(editForm) === 'Advance'
    return (
      cat.includes('given to others') ||
      cat.includes('salary to others') ||
      cat.includes('cash advance') ||
      editForm.paymentSource === 'company_account' ||
      editForm.isCompanyAccountAdvance ||
      !!editForm.paidFromAccount ||
      !!editForm.givenByEmployeeId ||
      isCategoryPayableToOthers(editForm.category) ||
      (isAdv && !!editForm.paidTo && editForm.paidTo !== editForm.employeeId)
    )
  }, [editForm, getAccountingEntryType, isCategoryPayableToOthers])

  // For finalizing pre-approvals
  const [finalizingId, setFinalizingId] = useState(null)
  const [finalizeAmount, setFinalizeAmount] = useState('')

  // TanStack Query for fetching entries
  const { data: entries = [], isLoading: loading, refetch: fetchEntries } = useQuery({
    queryKey: ['advances_expenses', user?.orgId, portalMode ? portalEmployeeId : 'workspace'],
    queryFn: async () => {
      if (!user?.orgId) return []
      const q = portalMode && portalEmployeeId
        ? query(collection(db, 'organisations', user.orgId, 'advances_expenses'), where('employeeId', '==', portalEmployeeId), orderBy('date', 'desc'))
        : query(collection(db, 'organisations', user.orgId, 'advances_expenses'), orderBy('date', 'desc'))
      const snap = await getDocs(q)
      return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    },
    enabled: !!user?.orgId && (!portalMode || !!portalEmployeeId)
  })

  // Shared active + previously saved subcontractor names (explicitly Inactive excluded unless already chosen on row)
  const buildSubcontractorOptions = useCallback((currentCustomName = '') => {
    const inactiveSet = new Set(
      (subcontractors || []).filter((s) => s.status === 'Inactive' && s.name?.trim()).map((s) => s.name.trim().toLowerCase())
    )
    const opts = (activeSubcontractors || []).map((s) => ({
      id: s.id,
      value: s.name,
      label: `${s.salutation ? `${s.salutation}. ` : ''}${s.name}${s.specialization ? ` (${s.specialization})` : ''}`
    }))
    const seen = new Set(opts.map((o) => o.value.toLowerCase()))
    ;(subcontractorNames || []).forEach((name) => {
      const trimmed = String(name || '').trim()
      if (trimmed && !seen.has(trimmed.toLowerCase()) && !inactiveSet.has(trimmed.toLowerCase())) {
        seen.add(trimmed.toLowerCase())
        opts.push({ id: '', value: trimmed, label: `${trimmed} (Saved)` })
      }
    })
    ;(entries || []).forEach((item) => {
      if (isSubcontractorCategory(item.category) || item.subcontractorName) {
        let hist = String(item.subcontractorName || item.paidToCustomName || item.paidToName || '').trim()
        if (!hist) {
          const bracket = String(item.category || '').match(/\[(.*?)\]/)
          if (bracket && bracket[1]?.trim()) hist = bracket[1].trim()
        }
        if (
          !hist &&
          (item.paymentSource === 'company_account' || item.isCompanyAccountAdvance || item.paidFromAccount) &&
          item.employeeName &&
          item.employeeName.toLowerCase().trim() !== 'unknown'
        ) {
          hist = String(item.employeeName).trim()
        }
        if (hist && !seen.has(hist.toLowerCase()) && !inactiveSet.has(hist.toLowerCase())) {
          seen.add(hist.toLowerCase())
          opts.push({ id: '', value: hist, label: `${hist} (Previously Saved)` })
        }
      }
    })
    const curr = String(currentCustomName || '').trim()
    if (curr && !seen.has(curr.toLowerCase())) {
      opts.unshift({
        id: '',
        value: curr,
        label: inactiveSet.has(curr.toLowerCase()) ? `${curr} (Inactive)` : curr
      })
    }
    return opts
  }, [subcontractors, activeSubcontractors, subcontractorNames, entries])

  // My Portal must reflect a manager's approval decision without requiring the
  // employee to leave and reopen the page. The same entries feed both the
  // submitted history and the right-side recent-expense summary.
  useEffect(() => {
    if (!portalMode || !user?.orgId || !portalEmployeeId) return undefined

    const portalEntriesQuery = query(
      collection(db, 'organisations', user.orgId, 'advances_expenses'),
      where('employeeId', '==', portalEmployeeId),
      orderBy('date', 'desc')
    )

    return onSnapshot(
      portalEntriesQuery,
      (snapshot) => {
        queryClient.setQueryData(
          ['advances_expenses', user.orgId, portalEmployeeId],
          snapshot.docs.map((document) => ({ id: document.id, ...document.data() }))
        )
      },
      (error) => console.error('Portal expense sync error:', error)
    )
  }, [portalMode, portalEmployeeId, queryClient, user?.orgId])


  // Fetch approval settings
  const { data: approvalSettings = [] } = useQuery({
    queryKey: ['approvalSettings', user?.orgId],
    queryFn: async () => {
      if (!user?.orgId) return []
      const q = query(collection(db, 'organisations', user.orgId, 'approvalSettings'))
      const snap = await getDocs(q)
      return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    },
    enabled: !!user?.orgId
  })

  const { data: portalApprovalSettings = [] } = useQuery({
    queryKey: ['portalApprovalSettings', user?.orgId],
    queryFn: async () => {
      if (!user?.orgId) return []
      const snap = await getDocs(collection(db, 'organisations', user.orgId, 'portalApprovalSettings'))
      return snap.docs.map((document) => ({ id: document.id, ...document.data() }))
    },
    enabled: !!user?.orgId && portalMode
  })

  // TanStack Query for fetching deleted items
  const { data: deletedEntries = [], isLoading: loadingDeleted } = useQuery({
    queryKey: ['deleted_advances_expenses', user?.orgId],
    queryFn: async () => {
      if (!user?.orgId) return []
      const q = query(
        collection(db, 'organisations', user.orgId, 'deleted_advances_expenses'),
        orderBy('deletedAt', 'desc')
      )
      const snap = await getDocs(q)
      const now = Date.now()
      const thirtyDays = 30 * 24 * 60 * 60 * 1000
      
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(item => {
          const deletedAt = item.deletedAt?.toMillis ? item.deletedAt.toMillis() : 0
          return (now - deletedAt) < thirtyDays
        })
    },
    enabled: !!user?.orgId && showDeletedModal
  })


  // Mutations
  const addMutation = useMutation({
    mutationFn: async (newEntries) => {
      const generatedIds = []
      for (const row of newEntries) {
        const emp = employees.find(e => e.id === row.employeeId)
        const resolvedCategory = row.category === 'custom' && row.customCategory
          ? row.customCategory.trim()
          : row.category

        // Auto-save custom category to organisation categories if not already present
        if (row.category === 'custom' && row.customCategory?.trim() && user?.orgId) {
          const newCat = row.customCategory.trim()
          const isPetrol = isPetrolCategory(newCat)
          try {
            const orgRef = doc(db, 'organisations', user.orgId)
            if (activeModule === 'Add Advance' && !isPetrol) {
              await setDoc(orgRef, {
                advanceCategories: arrayUnion(newCat)
              }, { merge: true })
              setAdvanceCategoriesList(prev => {
                if (prev.some(c => (typeof c === 'string' ? c : c?.name || '').toLowerCase() === newCat.toLowerCase())) return prev
                return [...prev, newCat]
              })
            } else {
              const newCatItem = { name: newCat, payableToOthers: false }
              await setDoc(orgRef, {
                expenseCategories: arrayUnion(newCatItem)
              }, { merge: true })
              setExpenseCategoriesList(prev => {
                if (prev.some(c => (typeof c === 'string' ? c : c?.name || '').toLowerCase() === newCat.toLowerCase())) return prev
                return [...prev, newCatItem]
              })
            }
          } catch (e) {
            console.error('Error auto-saving custom category to org:', e)
          }
        }

        const isGivenToOthers = isGivenToOthersCategory(resolvedCategory)
        const isPetrol = isPetrolCategory(resolvedCategory)
        const paymentSource = row.paymentSource || (activeModule === 'Add Advance' ? 'company_account' : 'employee')
        const isCompanyAccount = isGivenToOthers && paymentSource === 'company_account'
        const isExplicitAdvance = !isPetrol && (
          isAdvanceCategory(resolvedCategory, advanceCategoriesList) ||
          (resolvedCategory.toLowerCase().includes('advance') && !resolvedCategory.toLowerCase().includes('expense'))
        )
        let type = 'Expense'
        if (isPetrol) {
          type = 'Expense'
        } else if (isCompanyAccount) {
          // Advance directly from Company Bank Account - NEVER an expense!
          type = 'Advance'
        } else if (activeModule === 'Add Expense') {
          type = 'Expense'
        } else if (activeModule === 'Add Advance') {
          type = 'Advance'
        } else if (isExplicitAdvance) {
          type = 'Advance'
        } else {
          type = resolvedCategory.toLowerCase().includes('advance') ? 'Advance' : 'Expense'
        }

        // Generate Professional Transaction No: TYPE-YYMMDD-RAND
        const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '')
        const randPart = Math.random().toString(36).substring(2, 6).toUpperCase()
        const txnNo = `${type.slice(0, 3).toUpperCase()}-${datePart}-${randPart}`
        generatedIds.push(txnNo)

        const finalCategory = row.transferredToName 
          ? `${resolvedCategory} [${row.transferredToName}]`
          : resolvedCategory

        // Determine paidTo information
        const paidToEmp = row.paidToType === 'employee' ? employees.find(e => e.id === row.paidTo) : null
        const paidToName = row.paidToType === 'employee' ? (paidToEmp?.name || null) : (row.paidToCustomName || null)

        // Auto-link to employee advance ONLY for out-of-pocket employee expenses paid to another employee
        // (Company account advances and Advance module transfers are already Advances, not expenses!)
        let linkedAdvanceId = null
        const isPaidToEmployee = row.paidToType === 'employee' && row.paidTo
        if (type === 'Expense' && isPaidToEmployee && !isPetrol && !isCompanyAccount) {
          // Create linked Advance record for the receiving employee
          const advanceTxnNo = `ADV-${datePart}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`
          const advanceDoc = await addDoc(collection(db, 'organisations', user.orgId, 'advances_expenses'), {
            transactionNo: advanceTxnNo,
            employeeId: row.paidTo,
            employeeName: paidToEmp?.name || 'Unknown',
            type: 'Advance',
            category: 'Cash Advance (Paid)',
            requestType: 'Pre-Approval',
            payoutMethod: 'Immediate',
            amount: Number(row.amount),
            date: row.date,
            deductionMonth: row.deductionMonth || getDefaultAdvanceDeductionMonth(row.date),
            recoveryType: 'payroll',
            deductFromPayroll: true,
            reason: `Cash paid from ${emp?.name || user.name || user.email} - ${row.reason || row.category || ''}`,
            project: row.project || '',
            status: 'Approved',
            approved_by: user.name || user.email,
            approved_at: serverTimestamp(),
            hrApproval: 'Approved',
            mdApproval: 'Approved',
            paymentStatus: 'Paid',
            paidBy: user.uid,
            paidByName: emp?.name || user.name || user.email,
            givenByEmployeeId: row.fromEmployeeId || row.employeeId,
            givenByEmployeeName: emp?.name || 'Unknown',
            linkedExpenseId: null, // Will be updated after expense creation
            createdBy: user.name || user.email,
            createdAt: serverTimestamp()
          })
          linkedAdvanceId = advanceDoc.id
        }

        const recipientEmpForAdv = (row.paidToType === 'employee' && row.paidTo)
          ? paidToEmp
          : (row.transferredToName ? employees.find(e => e.name && e.name.toLowerCase().trim() === row.transferredToName.toLowerCase().trim()) : null)
        
        const isAdvanceTransfer = type === 'Advance' && (
          isCompanyAccount ||
          (row.paidToType === 'employee' && row.paidTo && row.paidTo !== row.employeeId) ||
          (row.transferredToName && row.transferredToName.toLowerCase().trim() !== String(emp?.name || '').toLowerCase().trim())
        )

        const selectedCompanyAccount = row.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account'

        const finalEmployeeId = isCompanyAccount
          ? (row.paidTo || row.employeeId)
          : (type === 'Expense' ? row.employeeId : (isAdvanceTransfer && recipientEmpForAdv ? recipientEmpForAdv.id : row.employeeId))

        const finalEmployeeName = isCompanyAccount
          ? (paidToEmp?.name || row.paidToCustomName || 'Unknown')
          : (type === 'Expense' ? (emp?.name || 'Unknown') : (isAdvanceTransfer && recipientEmpForAdv ? recipientEmpForAdv.name : (emp?.name || 'Unknown')))

        const finalGivenByEmployeeId = isCompanyAccount
          ? null
          : (type === 'Expense' ? (row.fromEmployeeId || row.employeeId) : (isAdvanceTransfer ? (row.fromEmployeeId || row.employeeId) : (row.givenByEmployeeId || null)))

        const finalGivenByEmployeeName = isCompanyAccount
          ? selectedCompanyAccount
          : (type === 'Expense' ? (emp?.name || 'Unknown') : (isAdvanceTransfer ? (emp?.name || 'Unknown') : (row.givenByEmployeeName || null)))

        const finalPaidByName = isCompanyAccount
          ? selectedCompanyAccount
          : (isAdvanceTransfer ? (emp?.name || user.name || user.email) : (user.name || user.email))

        const standardApprovalRequired = !portalMode && requiresStandardApproval(approvalSettings, type)
        const autoApproveStandardEntry = !portalMode && !standardApprovalRequired
        let initialStatus = autoApproveStandardEntry ? 'Approved' : 'Pending'
        let initialHrApproval = autoApproveStandardEntry ? 'Approved' : 'Pending'
        let initialMdApproval = autoApproveStandardEntry ? 'Approved' : 'Pending'
        let initialApprovedBy = autoApproveStandardEntry ? (user.name || user.email) : null
        let initialApprovedAt = autoApproveStandardEntry ? serverTimestamp() : null
        const portalApprovalFields = portalMode
          ? buildPortalApprovalFields(type, portalApprovalSettings.find((setting) => setting.moduleName === type))
          : {}

        const isMed = Boolean(row.isMedical || isMedicalCategory(finalCategory) || isMedicalCategory(resolvedCategory))
        const isDed = row.isDeductible !== undefined
          ? Boolean(row.isDeductible)
          : (type === 'Advance' ? true : false)
        const shouldDeductExpenseFromPayroll = isMed
          ? isDed
          : (type === 'Advance' ? (row.deductFromPayroll !== false) : Boolean(row.isDeductible === true && row.deductFromPayroll !== false))

        const expenseDoc = await addDoc(collection(db, 'organisations', user.orgId, 'advances_expenses'), {
          transactionNo: txnNo,
          employeeId: finalEmployeeId,
          employeeName: finalEmployeeName,
          type: type,
          category: finalCategory,
          isMedical: isMed,
          isDeductible: shouldDeductExpenseFromPayroll,
          siteName: row.siteName || null,
          vehicleId: row.vehicleId || null,
          vehicleNo: row.vehicleNo || null,
          vehicleName: row.vehicleName || null,
          vehicleNumber: row.vehicleNo || null,
          vehicleLabel: row.vehicleLabel || (row.vehicleNo ? `${row.vehicleName ? `${row.vehicleName} - ` : ''}${row.vehicleNo}` : null),
          requestType: row.requestType || 'Reimbursement',
          payoutMethod: row.payoutMethod || 'Immediate',
          amount: Number(row.amount),
          date: row.date,
          deductionMonth: row.deductionMonth || getDefaultAdvanceDeductionMonth(row.date),
          recoveryType: row.recoveryType || 'payroll',
          deductFromPayroll: shouldDeductExpenseFromPayroll,
          reason: row.reason || (isCompanyAccount ? `Advance from Company Account (${selectedCompanyAccount})` : ''),
          project: row.project || '',
          status: initialStatus,
          approved_by: initialApprovedBy,
          approved_at: initialApprovedAt,
          hrApproval: initialHrApproval,
          mdApproval: initialMdApproval,
          createdBy: user.name || user.email,
          submittedByUid: user.uid,
          createdAt: serverTimestamp(),
          approvalSource: portalMode ? 'my-portal' : 'advance-expense',
          approvalRequired: portalMode || standardApprovalRequired,
          approvalWorkflow: portalMode ? 'portal-config' : (standardApprovalRequired ? 'standard' : 'none'),
          paidTo: row.paidTo || (recipientEmpForAdv ? recipientEmpForAdv.id : null),
          paidToType: row.paidToType || (isAdvanceTransfer || isCompanyAccount ? 'employee' : null),
          paidToName: paidToName || (recipientEmpForAdv ? recipientEmpForAdv.name : null),
          paidToCustomName: row.paidToCustomName || null,
          ...(isSubcontractorCategory(resolvedCategory) && (row.paidToCustomName || paidToName) ? (() => {
            const targetSubName = String(row.paidToCustomName || paidToName || '').trim()
            const matchedSub = (subcontractors || []).find((s) => s.name?.toLowerCase().trim() === targetSubName.toLowerCase())
            return {
              subcontractorId: row.subcontractorId || matchedSub?.id || null,
              subcontractorName: targetSubName
            }
          })() : {}),
          paymentSource: isCompanyAccount ? 'company_account' : (paymentSource || 'employee'),
          companyAccount: isCompanyAccount ? selectedCompanyAccount : null,
          paidFromAccount: isCompanyAccount ? selectedCompanyAccount : null,
          isCompanyAccountAdvance: isCompanyAccount,
          givenByEmployeeId: finalGivenByEmployeeId,
          givenByEmployeeName: finalGivenByEmployeeName,
          paidByName: finalPaidByName,
          paidByEmployeeId: row.paidByEmployeeId || null,
          beneficiaryEmployeeId: row.beneficiaryEmployeeId || (isMed && row.paidToType === 'employee' ? row.paidTo : null) || null,
          beneficiaryEmployeeName: row.beneficiaryEmployeeName || (isMed && row.paidToName ? row.paidToName : null) || null,
          submittedByEmployeeId: row.submittedByEmployeeId || null,
          transferredToName: row.transferredToName || (recipientEmpForAdv ? recipientEmpForAdv.name : null),
          linkedAdvanceId: linkedAdvanceId,
          isCashAdvance: !!linkedAdvanceId,
          ...portalApprovalFields
        })

        if (isMed) {
          try {
            await addDoc(collection(db, 'organisations', user.orgId, 'audit_logs'), {
              module: 'Advance-Expense',
              action: 'Create Medical Claim',
              details: `Medical ${type} recorded: ${finalCategory} (₹${Number(row.amount)}) for ${finalEmployeeName}${row.beneficiaryEmployeeName ? ` (Beneficiary: ${row.beneficiaryEmployeeName})` : ''}. Deductible from Payroll: ${isDed ? 'Yes' : 'No'}.`,
              userName: user?.name || user?.email || 'User',
              userId: user?.uid || '',
              timestamp: serverTimestamp()
            })
          } catch (auditErr) {
            console.error('Failed to log medical audit:', auditErr)
          }
        }
        
        // Update the linked advance with expense ID
        if (linkedAdvanceId) {
          await updateDoc(doc(db, 'organisations', user.orgId, 'advances_expenses', linkedAdvanceId), {
            linkedExpenseId: expenseDoc.id
          })
        }
      }
      return generatedIds
    },
    onSuccess: (txnNos) => {
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      queryClient.invalidateQueries(['vehicle_expenses', user?.orgId])
      queryClient.invalidateQueries(['vehicle_history'])
      const todayDate = new Date().toISOString().split('T')[0]
      setAddRows([{ id: Date.now(), date: todayDate, deductionMonth: getDefaultAdvanceDeductionMonth(todayDate), manualDeductionMonth: false, employeeId: ['Add Expense', 'Add Advance'].includes(activeModule) && expenseMode === 'self' ? getMyEmpId() : (!canSelectAll ? getMyEmpId() : ''), category: '', amount: '', reason: '', project: '', requestType: 'Reimbursement', payoutMethod: 'Immediate', transferredToName: '', paidTo: '', paidToType: 'employee', paidToCustomName: '', siteName: '', vehicleId: null, vehicleNo: '', vehicleName: '', vehicleNumber: '', vehicleLabel: '', customVehicleNo: '', isMedical: false, isDeductible: activeModule === 'Add Advance' }])
      try { localStorage.removeItem('hrflow_expense_draft') } catch (e) { /* ignore */ }
      // Note: Drawer will open automatically showing submitted items
    }
  })

  const updateMutation = useMutation({
    mutationFn: async ({ id, data, revokeAdvFlag }) => {
      // Revoke logic for paid advances AND paid immediate expenses (if requested)
      const itemRef = doc(db, 'organisations', user.orgId, 'advances_expenses', id)
      const itemSnap = await getDoc(itemRef)
      const itemData = itemSnap.data()

      if (revokeAdvFlag && itemData?.paymentStatus === 'Paid' && 
         (itemData?.type === 'Advance' || (itemData?.type === 'Expense' && itemData?.payoutMethod !== 'With Salary'))) {
        const advQ = query(
          collection(db, 'organisations', user.orgId, 'advances'),
          where('linkedRequestId', '==', id)
        )
        const advSnap = await getDocs(advQ)
        for (const d of advSnap.docs) {
          await deleteDoc(doc(db, 'organisations', user.orgId, 'advances', d.id))
        }
      }

      // Reset approvals and status to Pending
      const updatedData = {
        ...data,
        status: 'Pending',
        hrApproval: 'Pending',
        mdApproval: 'Pending',
        paymentStatus: 'Unpaid',
        paidAt: null,
        paidBy: null,
        approved_at: null,
        approved_by: null,
        updatedAt: serverTimestamp()
      }
      delete updatedData.id
      await updateDoc(itemRef, updatedData)

      // Mutual link synchronization:
      // If this transaction has a linked advance or linked expense, keep it in sync!
      let linkedId = itemData?.linkedAdvanceId || itemData?.linkedExpenseId || data?.linkedAdvanceId || data?.linkedExpenseId
      if (!linkedId) {
        try {
          const qAdv = query(
            collection(db, 'organisations', user.orgId, 'advances_expenses'),
            where('linkedAdvanceId', '==', id)
          )
          const qExp = query(
            collection(db, 'organisations', user.orgId, 'advances_expenses'),
            where('linkedExpenseId', '==', id)
          )
          const [snapAdv, snapExp] = await Promise.all([getDocs(qAdv), getDocs(qExp)])
          const found = snapAdv.docs[0] || snapExp.docs[0]
          if (found) {
            linkedId = found.id
          }
        } catch (linkQueryErr) {
          console.warn('Failed to query reverse linked advance/expense on edit:', linkQueryErr)
        }
      }

      if (linkedId) {
        try {
          const linkedRef = doc(db, 'organisations', user.orgId, 'advances_expenses', linkedId)
          const linkedSnap = await getDoc(linkedRef)
          if (linkedSnap.exists()) {
            const linkedData = linkedSnap.data()
            const syncUpdates = {
              updatedAt: serverTimestamp()
            }
            if (data.amount != null) syncUpdates.amount = Number(data.amount)
            if (data.date) syncUpdates.date = data.date
            if (data.project !== undefined) syncUpdates.project = data.project
            if (data.siteName !== undefined) syncUpdates.siteName = data.siteName

            // If an Expense was edited, update receiver and giver details on the linked Advance
            if (data.type === 'Expense') {
              if (data.paidTo) {
                syncUpdates.employeeId = data.paidTo
                syncUpdates.employeeName = data.paidToName || linkedData.employeeName
              }
              if (data.employeeId || data.givenByEmployeeId) {
                syncUpdates.givenByEmployeeId = data.employeeId || data.givenByEmployeeId
                syncUpdates.givenByEmployeeName = data.employeeName || data.givenByEmployeeName
                syncUpdates.reason = `Cash paid from ${data.employeeName || user.name || user.email} - ${data.reason || data.category || ''}`
              }
              syncUpdates.linkedExpenseId = id
            } else if (data.type === 'Advance') {
              // If an Advance was edited, update receiver on the linked Expense
              if (data.employeeId) {
                syncUpdates.paidTo = data.employeeId
                syncUpdates.paidToName = data.employeeName
              }
              if (data.givenByEmployeeId) {
                syncUpdates.employeeId = data.givenByEmployeeId
                syncUpdates.employeeName = data.givenByEmployeeName || linkedData.employeeName
              }
              syncUpdates.linkedAdvanceId = id
            }
            await updateDoc(linkedRef, syncUpdates)
          }
        } catch (syncErr) {
          console.warn('Failed to sync linked advance/expense on edit:', syncErr)
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      queryClient.invalidateQueries(['vehicle_history'])
      queryClient.invalidateQueries(['vehicle_expenses'])
      setEditingId(null)
    }
  })

  const portalExpenseUpdateMutation = useMutation({
    mutationFn: async ({ id, changes }) => {
      if (!portalMode || !portalEmployeeId) throw new Error('Employee portal context is required.')
      const itemRef = doc(db, 'organisations', user.orgId, 'advances_expenses', id)
      const itemSnap = await getDoc(itemRef)
      const original = itemSnap.data()

      if (!original || original.employeeId !== portalEmployeeId || original.type !== 'Expense' || original.status !== 'Pending') {
        throw new Error('Only your own pending expenses can be edited.')
      }

      const nextValues = {
        date: changes.date,
        category: changes.category?.trim(),
        amount: Number(changes.amount),
        reason: changes.reason?.trim() || '',
        remarks: changes.remarks?.trim() || '',
        project: changes.project?.trim() || '',
      }
      if (!nextValues.date || !nextValues.category || !nextValues.amount || nextValues.amount <= 0) {
        throw new Error('Enter a date, category, and amount greater than zero.')
      }

      await updateDoc(itemRef, {
        ...nextValues,
        employeeEditedAt: serverTimestamp(),
        employeeEditedByUid: user.uid,
        employeeEditAudit: arrayUnion({
          at: new Date().toISOString(),
          byUid: user.uid,
          action: 'edited_pending_expense',
          previous: {
            date: original.date || '',
            category: original.category || '',
            amount: Number(original.amount || 0),
            reason: original.reason || '',
            remarks: original.remarks || original.mileageRemarks || '',
            project: original.project || '',
          },
          next: nextValues,
        }),
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      setPortalEditForm(null)
      setSuccessModal({ open: true, title: 'Expense Updated', message: 'Your pending expense has been updated and remains in the approval queue.' })
      setTimeout(() => setSuccessModal(prev => ({ ...prev, open: false })), 3000)
    },
  })

  const portalExpenseWithdrawMutation = useMutation({
    mutationFn: async (entry) => {
      if (!portalMode || !portalEmployeeId) throw new Error('Employee portal context is required.')
      const itemRef = doc(db, 'organisations', user.orgId, 'advances_expenses', entry.id)
      const itemSnap = await getDoc(itemRef)
      const original = itemSnap.data()

      if (!original || original.employeeId !== portalEmployeeId || original.type !== 'Expense' || original.status !== 'Pending') {
        throw new Error('Only your own pending expenses can be withdrawn.')
      }

      await updateDoc(itemRef, {
        status: 'Withdrawn',
        hrApproval: 'Withdrawn',
        mdApproval: 'Withdrawn',
        withdrawnAt: serverTimestamp(),
        withdrawnByUid: user.uid,
        employeeEditAudit: arrayUnion({ at: new Date().toISOString(), byUid: user.uid, action: 'withdrew_pending_expense' }),
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      setSuccessModal({ open: true, title: 'Expense Withdrawn', message: 'This pending expense has been withdrawn and will not move forward for approval.' })
      setTimeout(() => setSuccessModal(prev => ({ ...prev, open: false })), 3000)
    },
  })

  const finalizeMutation = useMutation({
    mutationFn: async ({ id, finalAmount }) => {
      const itemRef = doc(db, 'organisations', user.orgId, 'advances_expenses', id)
      await updateDoc(itemRef, {
        requestType: 'Reimbursement',
        amount: Number(finalAmount),
        finalizedAt: serverTimestamp(),
        finalizedBy: user.email || user.name,
        // If it was already MD approved, it will now show up in Accountant's Payment Queue
        // because it's no longer 'Pre-Approval'
        updatedAt: serverTimestamp()
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      setFinalizingId(null)
      alert('Bill submitted! It has been moved to the payment queue.')
    }
  })

  const getMyEmpId = () => {
    if (portalMode && portalEmployeeId) return portalEmployeeId
    const normalizedEmail = user?.email?.toLowerCase().trim() || ''
    const normalizedUid = user?.uid?.toLowerCase().trim() || ''
    const linkedEmployeeId = user?.employeeId?.toLowerCase().trim() || ''
    const me = employees.find((employee) => {
      const employeeId = employee.id?.toLowerCase().trim() || ''
      const employeeEmail = employee.email?.toLowerCase().trim() || ''
      const personalEmail = employee.personalEmail?.toLowerCase().trim() || ''
      const workEmail = employee.workEmail?.toLowerCase().trim() || ''
      const employeeCode = employee.empCode?.toLowerCase().trim() || ''
      return (
        (!!linkedEmployeeId && employeeId === linkedEmployeeId)
        || [employeeEmail, personalEmail, workEmail].includes(normalizedEmail)
        || (!!normalizedEmail && employeeCode === normalizedEmail)
        || (!!normalizedUid && employeeId === normalizedUid)
        || employee.uid === user?.uid
        || employee.userId === user?.uid
        || employee.authUid === user?.uid
      )
    })
    return me ? me.id : ''
  }

  // Paid To Dropdown Component Helper
  const PaidToDropdown = ({ rowId, row, isMobile = false }) => {
    const requiresPaidTo = isCategoryPayableToOthers(row.category) || isCategoryPayableToOthers(row.customCategory)
    const isSubcontractor = isSubcontractorCategory(row.category) || isSubcontractorCategory(row.customCategory)

    const selfExpenseEmployeeId = ['Add Expense', 'Add Advance'].includes(activeModule) && expenseMode === 'self' ? getMyEmpId() : ''
    const currentPaymentSource = row.paymentSource || (activeModule === 'Add Advance' ? 'company_account' : 'employee')
    const currentFromEmpId = row.fromEmployeeId || row.employeeId || getMyEmpId()

    const activeEmps = employees.filter((employee) => (
      (employee.status || 'Active').toLowerCase() === 'active'
      && (currentPaymentSource === 'company_account' || (employee.id !== currentFromEmpId && employee.id !== row.employeeId))
      && (currentPaymentSource === 'company_account' || employee.id !== selfExpenseEmployeeId)
    ))
    const employeeOptions = activeEmps.map(e => ({ label: e.name, value: e.id }))

    if (row.paidTo && !employeeOptions.some(o => o.value === row.paidTo)) {
      const selectedEmp = employees.find(e => e.id === row.paidTo)
      if (selectedEmp) {
        employeeOptions.unshift({ label: selectedEmp.name, value: selectedEmp.id })
      }
    }

    const subcontractorOptions = buildSubcontractorOptions(isSubcontractor ? row.paidToCustomName : '')

    const displayValue = (() => {
      if (row.paidToType === 'custom' && row.paidToCustomName) {
        return row.paidToCustomName
      }
      if (row.paidTo) {
        const emp = employees.find(e => e.id === row.paidTo)
        return emp ? emp.name : row.paidTo
      }
      return isSubcontractor
        ? (isMobile ? 'Select subcontractor...' : 'Select contractor...')
        : (isMobile ? 'Select recipient...' : 'Select...')
    })()

    if (!requiresPaidTo) {
      return (
        <div className="text-[10px] text-gray-400 italic">
          Select category first
        </div>
      )
    }

    const isCurrentCustomSaved = isSubcontractor && row.paidToCustomName && (subcontractorNames || []).some(
      name => name.toLowerCase() === (row.paidToCustomName || '').trim().toLowerCase()
    )

    return (
      <div className="space-y-1.5">
        {/* Source Toggle: Company Bank Account vs Employee */}
        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => {
              handleRowChange(rowId, 'paymentSource', 'company_account')
              if (!row.companyAccount) {
                handleRowChange(rowId, 'companyAccount', sessionAccount || companyAccountsList?.[0] || 'Main Bank Account')
              }
            }}
            className={`flex-1 py-0.5 px-1.5 rounded text-center transition-all ${
              currentPaymentSource === 'company_account'
                ? 'bg-white text-blue-700 font-bold shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            🏦 Company A/c
          </button>
          <button
            type="button"
            onClick={() => handleRowChange(rowId, 'paymentSource', 'employee')}
            className={`flex-1 py-0.5 px-1.5 rounded text-center transition-all ${
              currentPaymentSource === 'employee'
                ? 'bg-white text-blue-700 font-bold shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            👤 Employee
          </button>
        </div>

        {/* If Company Account: Bank selector */}
        {currentPaymentSource === 'company_account' && (
          <select
            value={row.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account'}
            onChange={(e) => handleRowChange(rowId, 'companyAccount', e.target.value)}
            className="w-full h-7 bg-white border border-slate-200 rounded px-1.5 text-[11px] font-semibold text-slate-800 outline-none"
          >
            {(companyAccountsList && companyAccountsList.length > 0 ? companyAccountsList : DEFAULT_COMPANY_ACCOUNTS).map(acc => (
              <option key={acc} value={acc}>{acc}</option>
            ))}
          </select>
        )}

        {/* If Employee: Giver / Payer Employee selector */}
        {currentPaymentSource === 'employee' && (
          <div className="space-y-0.5">
            <span className="text-[9.5px] text-slate-500 font-medium block">From (Payer):</span>
            <select
              value={row.fromEmployeeId || row.employeeId || ''}
              onChange={(e) => handleRowChange(rowId, 'fromEmployeeId', e.target.value)}
              className="w-full h-7 bg-white border border-slate-200 rounded px-1.5 text-[11px] font-semibold text-slate-800 outline-none"
            >
              <option value="">Select Payer Employee...</option>
              {sortedEmployees.map(e => (
                <option key={e.id} value={e.id}>{e.name} {!isEmployeeActiveStatus(e.status) ? '(Inactive)' : ''}</option>
              ))}
            </select>
          </div>
        )}

        {/* Recipient Dropdown: Shows Subcontractors when subcontractor category, else employees */}
        <Dropdown
          value={
            isSubcontractor
              ? (row.paidToCustomName || '')
              : (row.paidTo || '')
          }
          onChange={(val) => {
            if (isSubcontractor) {
              handleRowChange(rowId, 'paidToCustomName', val)
            } else {
              handleRowChange(rowId, 'paidTo', val)
            }
          }}
          options={isSubcontractor ? subcontractorOptions : employeeOptions}
          placeholder={displayValue}
          searchable
          allowCustom
          customActive={row.paidToType === 'custom' && (!isSubcontractor || !isCurrentCustomSaved)}
          onAddOther={() => {
            handleRowChange(rowId, 'paidToType', 'custom')
            if (!row.paidToCustomName) handleRowChange(rowId, 'paidToCustomName', '')
          }}
          size={isMobile ? 'sm' : 'xs'}
          panelWidth={isMobile ? 'w-[min(20rem,calc(100vw-2rem))]' : 'w-64'}
          mobileMenu={isMobile}
          autoFocusSearch={false}
          emptyText={isSubcontractor ? 'No contractors saved. Click "+ Add Other..." below' : 'No employees'}
          className="w-full [&>button]:h-10 [&>button]:rounded-xl [&>button]:border-slate-200 [&>button]:text-xs [&>button]:font-semibold [&>button]:shadow-2xs"
        />

        {/* Custom Name / Inline Save Input:
            When "Add Other..." is chosen, allows typing and saving to tenant organisation just like "add new category"! */}
        {row.paidToType === 'custom' && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 mt-1">
              <input
                type="text"
                value={row.paidToCustomName || ''}
                onChange={(e) => handleRowChange(rowId, 'paidToCustomName', e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (isSubcontractor && row.paidToCustomName?.trim()) {
                      await quickAddSubcontractorName(row.paidToCustomName.trim())
                    }
                  }
                }}
                placeholder={isSubcontractor ? 'Type contractor & hit Enter...' : 'Enter recipient name...'}
                className={`w-full border border-slate-200 rounded-lg px-2.5 text-xs font-medium outline-none focus:border-blue-500 bg-white shadow-2xs ${
                  isMobile ? 'h-10 text-sm' : 'h-8 text-xs'
                }`}
                autoFocus={!row.paidToCustomName}
              />
              {isSubcontractor && (
                <button
                  type="button"
                  onClick={async () => {
                    if (row.paidToCustomName?.trim()) {
                      await quickAddSubcontractorName(row.paidToCustomName.trim())
                    }
                  }}
                  className={`h-8 px-2.5 rounded-lg text-[10px] font-bold shrink-0 transition-colors shadow-2xs font-heading cursor-pointer flex items-center gap-1 ${
                    isCurrentCustomSaved
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                  title={isCurrentCustomSaved ? 'Saved to organisation' : 'Save contractor to organisation'}
                >
                  {isCurrentCustomSaved ? '✓ Saved' : 'Save'}
                </button>
              )}
            </div>
            {isSubcontractor && isCurrentCustomSaved && (
              <span className="text-[10px] text-emerald-600 font-medium block">
                ✓ Saved contractor for this organisation
              </span>
            )}
          </div>
        )}
      </div>
    )
  }

  useEffect(() => {
    if (!hasUnsavedEntries) return
    const handler = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [hasUnsavedEntries])

  // Compute side panel data: Date-grouped recent entries & Current Month total
  const sidePanelData = useMemo(() => {
    if (!entries || !Array.isArray(entries)) return { groups: [], monthTotal: 0 }
    const isAdvance = activeModule === 'Add Advance'
    const isSelf = portalMode || expenseMode === 'self'
    const myEmpId = getMyEmpId()
    const currentMonthPrefix = format(new Date(), 'yyyy-MM')

    const isOwnItem = (item) => {
      const details = resolveReportEntryDetails(item, employees, entries)
      const effectiveEmpId = details?.effectiveEmployeeId || item.employeeId
      const effectiveEmpName = details?.displayEmployeeName || item.employeeName

      // For both Advance & Expense, resolveReportEntryDetails produces the exact target employee:
      // - Advance: effectiveEmployeeId is strictly the RECEIVER (beneficiary).
      //            If user gave advance to an employee, effectiveEmployeeId is the employee (Employee Advance).
      //            If user received the advance, effectiveEmployeeId is the user (Self Advance).
      // - Expense: effectiveEmployeeId is strictly the INCURRING employee (who paid/spent the cash).
      //            If user incurred expense (including cash given to others), effectiveEmployeeId is user (Self Expense).
      //            If employee incurred expense (even if paid advance to user), effectiveEmployeeId is employee (Employee Expense).
      const targetEmpId = effectiveEmpId || item.employeeId

      if (portalMode && portalEmployeeId) {
        return targetEmpId === portalEmployeeId
      }
      if (myEmpId) {
        return targetEmpId === myEmpId
      }
      if (user?.email) {
        const normEmail = user.email.toLowerCase().trim()
        const targetEmp = employees.find(e => e.id === targetEmpId)
        if (targetEmp) {
          if (
            (targetEmp.email && targetEmp.email.toLowerCase().trim() === normEmail) ||
            (targetEmp.workEmail && targetEmp.workEmail.toLowerCase().trim() === normEmail) ||
            (targetEmp.personalEmail && targetEmp.personalEmail.toLowerCase().trim() === normEmail)
          ) {
            return true
          }
        }
        if (item.employeeEmail && item.employeeEmail.toLowerCase().trim() === normEmail && targetEmpId === item.employeeId) {
          return true
        }
      }
      if (user?.name) {
        const normName = user.name.toLowerCase().trim()
        const dispName = (effectiveEmpName || '').toLowerCase().trim()
        if (dispName && dispName === normName) {
          return true
        }
      }
      return false
    }

    // Use the accounting classification, not only the stored type. A legacy
    // "Given to Others" giver record can have type=Advance, but it belongs to
    // the Expense side while its linked recipient record is the real Advance.
    const filtered = entries.filter((item) => {
      // Exclude rejected entries from totals and recent reports
      if (item.status === 'Rejected') return false

      // Scope based on mode: Self mode strictly shows the logged-in user's own items
      if (isSelf) {
        if (!isOwnItem(item)) return false
      } else {
        // Staff/employee mode shows items for other staff
        if (isOwnItem(item)) return false
      }

      const accountingType = getAccountingEntryType(item)
      return isAdvance ? accountingType === 'Advance' : accountingType === 'Expense'
    })

    const grouped = {}
    let monthTotal = 0

    const isCurrentMonthItem = (dStr, item) => {
      if (!dStr && !item?.createdAt) return false
      if (typeof dStr === 'string') {
        const clean = dStr.trim()
        if (clean.startsWith(currentMonthPrefix)) return true
        try {
          const parsed = parseISO(clean)
          if (!isNaN(parsed.getTime()) && format(parsed, 'yyyy-MM') === currentMonthPrefix) {
            return true
          }
        } catch {}
        try {
          const d = new Date(clean)
          if (!isNaN(d.getTime()) && format(d, 'yyyy-MM') === currentMonthPrefix) {
            return true
          }
        } catch {}
      }
      if (item?.createdAt?.toDate) {
        try {
          return format(item.createdAt.toDate(), 'yyyy-MM') === currentMonthPrefix
        } catch {}
      }
      return false
    }

    filtered.forEach(item => {
      const dStr = item.date || (item.createdAt?.toDate ? format(item.createdAt.toDate(), 'yyyy-MM-dd') : '') || item.createdAt?.slice?.(0, 10) || ''
      if (!dStr && !item.createdAt) return
      const amt = effectiveAmount(item)

      // Include all entries belonging to the current month in monthTotal
      if (isCurrentMonthItem(dStr, item)) {
        monthTotal += amt
      }

      const groupKey = dStr || 'Undated'
      if (!grouped[groupKey]) {
        grouped[groupKey] = { dateStr: groupKey, items: [], total: 0 }
      }
      grouped[groupKey].items.push(item)
      grouped[groupKey].total += amt
    })

    // Sort dates in descending order (most recent first)
    const sortedDates = Object.keys(grouped).sort((a, b) => b.localeCompare(a))
    const groups = sortedDates.map(dStr => grouped[dStr])

    return { groups, monthTotal }
  }, [entries, activeModule, expenseMode, portalMode, getAccountingEntryType, employees, user?.email, user?.uid, user?.name, user?.employeeId, portalEmployeeId])

  const formatDateTitle = (dStr) => {
    if (!dStr) return ''
    try {
      const d = parseISO(dStr)
      if (isNaN(d.getTime())) return dStr
      return format(d, 'dd-MMM-yyyy')
    } catch {
      return dStr
    }
  }

  const openPaidToPopover = (rowId, targetElem) => {
    if (!rowId) {
      setActivePaidToRowId(null)
      return
    }
    setActiveMedicalRowId(null)
    setActiveSiteRowId(null)
    setActiveVehicleRowId(null)
    setTimeout(() => {
      const cellElem = document.getElementById(`category-cell-${rowId}`) || targetElem
      if (cellElem) {
        const rect = cellElem.getBoundingClientRect()
        const popupHeight = 320
        const spaceBelow = window.innerHeight - rect.bottom
        let topPos = rect.bottom + 4

        // Always prefer opening directly below the row cell.
        // Only flip upwards if space below is extremely cramped (<140px)
        // AND opening upwards won't cover the top header/tabs (topPos >= 110px).
        if (spaceBelow < 140 && rect.top - popupHeight >= 110) {
          topPos = rect.top - popupHeight - 4
        } else if (spaceBelow < 280) {
          cellElem.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
          const updatedRect = cellElem.getBoundingClientRect()
          topPos = updatedRect.bottom + 4
        }

        setPaidToPopoverPos({
          top: Math.max(110, topPos),
          left: Math.min(window.innerWidth - 360, Math.max(10, rect.left))
        })
      }
      setActivePaidToRowId(rowId)
    }, 10)
  }

  const openSitePopover = (rowId, targetElem) => {
    if (!rowId) {
      setActiveSiteRowId(null)
      return
    }
    setActivePaidToRowId(null)
    setActiveMedicalRowId(null)
    setActiveVehicleRowId(null)
    setTimeout(() => {
      const cellElem = document.getElementById(`category-cell-${rowId}`) || targetElem
      if (cellElem) {
        const rect = cellElem.getBoundingClientRect()
        const popupHeight = 220
        const spaceBelow = window.innerHeight - rect.bottom
        let topPos = rect.bottom + 4
        if (spaceBelow < 120 && rect.top - popupHeight >= 110) {
          topPos = rect.top - popupHeight - 4
        }
        setSitePopoverPos({
          top: Math.max(110, topPos),
          left: Math.min(window.innerWidth - 330, Math.max(10, rect.left))
        })
      }
      setActiveSiteRowId(rowId)
      setIsCustomSiteActive(false)
      setSiteSearchTerm('')
    }, 10)
  }

  const openVehiclePopover = (rowId, targetElem) => {
    if (!rowId) {
      setActiveVehicleRowId(null)
      return
    }
    setActivePaidToRowId(null)
    setActiveMedicalRowId(null)
    setActiveSiteRowId(null)
    setTimeout(() => {
      const cellElem = document.getElementById(`category-cell-${rowId}`) || targetElem
      if (cellElem) {
        const rect = cellElem.getBoundingClientRect()
        const popupHeight = 260
        const spaceBelow = window.innerHeight - rect.bottom
        let topPos = rect.bottom + 4
        if (spaceBelow < 120 && rect.top - popupHeight >= 110) {
          topPos = rect.top - popupHeight - 4
        }
        setVehiclePopoverPos({
          top: Math.max(110, topPos),
          left: Math.min(window.innerWidth - 330, Math.max(10, rect.left))
        })
      }
      setActiveVehicleRowId(rowId)
      setIsCustomVehicleActive(false)
      setVehicleSearchTerm('')
    }, 10)
  }

  const openMedicalBeneficiaryPopover = (rowId, targetElem) => {
    if (!rowId) {
      setActiveMedicalRowId(null)
      return
    }
    setActivePaidToRowId(null)
    setActiveSiteRowId(null)
    setActiveVehicleRowId(null)
    setTimeout(() => {
      const cellElem = document.getElementById(`category-cell-${rowId}`) || targetElem
      if (cellElem) {
        const rect = cellElem.getBoundingClientRect()
        const popupHeight = 330
        const spaceBelow = window.innerHeight - rect.bottom
        let topPos = rect.bottom + 4

        if (spaceBelow < 140 && rect.top - popupHeight >= 110) {
          topPos = rect.top - popupHeight - 4
        } else if (spaceBelow < 280) {
          cellElem.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
          const updatedRect = cellElem.getBoundingClientRect()
          topPos = updatedRect.bottom + 4
        }

        setMedicalPopoverPos({
          top: Math.max(110, topPos),
          left: Math.min(window.innerWidth - 360, Math.max(10, rect.left))
        })
      }
      setActiveMedicalRowId(rowId)
      setMedicalSearchTerm('')
    }, 10)
  }

  const handleSelectVehicle = (rowId, vehicle) => {
    setAddRows(prev => prev.map(row => {
      if (row.id === rowId) {
        if (!vehicle) {
          return {
            ...row,
            vehicleId: null,
            vehicleNo: '',
            vehicleName: '',
            vehicleNumber: '',
            vehicleLabel: '',
            customVehicleNo: ''
          }
        }
        return {
          ...row,
          vehicleId: vehicle.id || null,
          vehicleNo: vehicle.number || vehicle.vehicleNo || '',
          vehicleName: vehicle.name || '',
          vehicleNumber: vehicle.number || vehicle.vehicleNo || '',
          vehicleLabel: vehicle.label || `${vehicle.name} - ${vehicle.number}`
        }
      }
      return row
    }))
  }

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        advanceFieldsDropdownRef.current &&
        !advanceFieldsDropdownRef.current.contains(event.target) &&
        advanceFieldsButtonRef.current &&
        !advanceFieldsButtonRef.current.contains(event.target)
      ) {
        setShowAdvanceFieldsDropdown(false)
      }
      if (paidToPopoverRef.current && !paidToPopoverRef.current.contains(event.target)) {
        setActivePaidToRowId(null)
      }
      if (sitePopoverRef.current && !sitePopoverRef.current.contains(event.target)) {
        setActiveSiteRowId(null)
      }
      if (vehiclePopoverRef.current && !vehiclePopoverRef.current.contains(event.target)) {
        setActiveVehicleRowId(null)
      }
      if (medicalPopoverRef.current && !medicalPopoverRef.current.contains(event.target)) {
        setActiveMedicalRowId(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleDuplicateRow = (rowId) => {
    const target = addRows.find(r => r.id === rowId)
    if (!target) return
    const newRow = {
      ...target,
      id: Date.now() + Math.floor(Math.random() * 1000)
    }
    const idx = addRows.findIndex(r => r.id === rowId)
    const updated = [...addRows]
    updated.splice(idx + 1, 0, newRow)
    setAddRows(updated)
  }

  const handleClearSession = () => {
    const todayStr = new Date().toISOString().split('T')[0]
    setSessionDate(todayStr)
    setSessionAccount(companyAccountsList?.[0] || 'Petty Cash - HO')
    setSessionDefaultEmp('')
    setSessionPayout('Immediate')
    setShowAdvanceFields(false)
    setShowProjectColumn(false)
    const myId = !canSelectAll ? getMyEmpId() : ''
    setAddRows([
      { id: Date.now(), date: todayStr, employeeId: myId, category: '', amount: '', reason: '', project: '', requestType: 'Reimbursement', payoutMethod: 'Immediate', transferredToName: '', paidTo: '', paidToType: 'employee', paidToCustomName: '', siteName: '', vehicleId: null, vehicleNo: '', vehicleName: '', vehicleNumber: '', vehicleLabel: '', customVehicleNo: '' }
    ])
    try { localStorage.removeItem('hrflow_expense_draft') } catch (e) { /* ignore */ }
  }

  useEffect(() => {
    if (employees.length > 0) {
      const myId = getMyEmpId()
      if (myId && !sessionDefaultEmp) {
        setSessionDefaultEmp(myId)
      }
      const activeEmp = sessionDefaultEmp || myId
      if (activeEmp) {
        setAddRows(rows => rows.map(r => (!r.employeeId ? { ...r, employeeId: activeEmp } : r)))
      }
    }
  }, [employees, user?.email])

  const [submitting, setSubmitting] = useState(false)

  const modules = portalMode
    ? ['Add Advance', 'Add Expense']
    : ['Add Advance', 'Add Expense', 'Cash Summary', 'Reports']

  const fetchCategories = async () => {
    if (!user?.orgId) return
    try {
      const orgSnap = await getDoc(doc(db, 'organisations', user.orgId))
      if (orgSnap.exists()) {
        const orgData = orgSnap.data()

        // Advance categories (strictly exclude any petrol/fuel categories)
        const rawAdvance = Array.isArray(orgData.advanceCategories) && orgData.advanceCategories.length > 0
          ? orgData.advanceCategories.filter(Boolean)
          : DEFAULT_ADVANCE_CATEGORIES

        const misplacedInAdvance = rawAdvance.filter(c => isPetrolCategory(c))
        const cleanedAdvance = rawAdvance.filter(c => !isPetrolCategory(c))

        setAdvanceCategoriesList(cleanedAdvance.length > 0 ? cleanedAdvance : DEFAULT_ADVANCE_CATEGORIES)

        // Expense categories
        let rawExpense = Array.isArray(orgData.expenseCategories) && orgData.expenseCategories.length > 0
          ? orgData.expenseCategories.map(normalizeExpenseCategory).filter(c => c.name)
          : DEFAULT_EXPENSE_CATEGORIES

        // If any petrol/sitepetrol categories were misplaced in advanceCategories, heal and move them to expenseCategories
        if (misplacedInAdvance.length > 0) {
          misplacedInAdvance.forEach(pCat => {
            const pName = typeof pCat === 'string' ? pCat : pCat?.name || ''
            if (pName && !rawExpense.some(e => e.name.toLowerCase() === pName.toLowerCase())) {
              rawExpense.push({ name: pName, payableToOthers: false })
            }
          })
          try {
            await updateDoc(doc(db, 'organisations', user.orgId), {
              advanceCategories: cleanedAdvance,
              expenseCategories: rawExpense
            })
          } catch (healErr) {
            console.warn('Auto-healing advanceCategories in Firestore failed:', healErr)
          }
        }

        setExpenseCategoriesList(rawExpense)

        // Company accounts
        if (Array.isArray(orgData.companyAccounts) && orgData.companyAccounts.length > 0) {
          setCompanyAccountsList(orgData.companyAccounts.filter(Boolean))
        } else {
          setCompanyAccountsList(DEFAULT_COMPANY_ACCOUNTS)
        }

        if (orgData.enableSiteRemarksInExpenseAdvance !== undefined) {
          setEnableSiteRemarks(orgData.enableSiteRemarksInExpenseAdvance !== false)
        }
        if (Array.isArray(orgData.remarksOptions)) {
          setOrgRemarksOptions(orgData.remarksOptions.filter(Boolean))
        }
      }
    } catch (err) {
      console.error('Error fetching categories & company accounts:', err)
      setAdvanceCategoriesList(DEFAULT_ADVANCE_CATEGORIES)
      setExpenseCategoriesList(DEFAULT_EXPENSE_CATEGORIES)
      setCompanyAccountsList(DEFAULT_COMPANY_ACCOUNTS)
    }
  }

  const saveNewCategory = async (rowId, categoryName) => {
    const trimmed = (categoryName || '').trim()
    if (!trimmed) return
    const isPetrol = isPetrolCategory(trimmed)
    const isMed = isMedicalCategory(trimmed)

    // 1. Immediately and atomically update row to use this new category and clear custom input
    setAddRows(prev => prev.map(row => {
      if (row.id === rowId) {
        return {
          ...row,
          category: trimmed,
          customCategory: '',
          isMedical: isMed,
          isDeductible: isMed
            ? (row.isDeductible !== undefined ? row.isDeductible : (activeModule === 'Add Advance' ? true : false))
            : row.isDeductible,
          ...(enableSiteRemarks && isPetrol && !row.siteName && availableSiteNames.length > 0
            ? { siteName: availableSiteNames[0] }
            : {})
        }
      }
      return row
    }))

    if (isMed) {
      openMedicalBeneficiaryPopover(rowId)
    }

    // 2. Add to appropriate local categories state and persist to Firestore
    if (!user?.orgId) return
    try {
      const orgRef = doc(db, 'organisations', user.orgId)
      if (activeModule === 'Add Advance' && !isPetrol) {
        setAdvanceCategoriesList(prev => {
          if (prev.some(c => (typeof c === 'string' ? c : c?.name || '').toLowerCase() === trimmed.toLowerCase())) return prev
          return [...prev, trimmed]
        })
        await setDoc(orgRef, {
          advanceCategories: arrayUnion(trimmed)
        }, { merge: true })
      } else {
        const newCatItem = { name: trimmed, isMedical: isMed, payableToOthers: false }
        setExpenseCategoriesList(prev => {
          if (prev.some(c => (typeof c === 'string' ? c : c?.name || '').toLowerCase() === trimmed.toLowerCase())) return prev
          return [...prev, newCatItem]
        })
        await setDoc(orgRef, {
          expenseCategories: arrayUnion(newCatItem)
        }, { merge: true })
      }
    } catch (err) {
      console.error('Error saving new category to organisation:', err)
    }
  }

  useEffect(() => { fetchCategories() }, [user?.orgId])

  useEffect(() => {
    if (!user?.orgId) return
    const q = query(collection(db, 'organisations', user.orgId, 'sites'), orderBy('siteName', 'asc'))
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(s => s.active !== false && s.siteName)
        .map(s => s.siteName.trim())
      setSites(list)
    }, (err) => {
      console.warn('Error fetching sites:', err)
    })
    return () => unsubscribe()
  }, [user?.orgId])

  // Auto-apply filters when any filter changes
  useEffect(() => {
    const autoApplyFilters = () => {
      const filtered = entries.filter(e => {
        // Date range filter
        let matchesDate = true
        if (reportFromDate && reportToDate) {
          matchesDate = e.date >= reportFromDate && e.date <= reportToDate
        } else if (reportFromDate) {
          matchesDate = e.date >= reportFromDate
        } else if (reportToDate) {
          matchesDate = e.date <= reportToDate
        } else {
          // Fallback to month filter if no date range selected
          matchesDate = e.date && e.date.startsWith(reportMonth)
        }
        
        // Employee multi-select filter
        // Transfers attribute advances to the recipient (Employee B) while preserving
        // the giver's expense (Employee A).
        const reportDetails = resolveReportEntryDetails(e, employees, entries)
        const effectiveEmpId = reportDetails.effectiveEmployeeId || e.employeeId
        const matchesEmployee = reportSelectedEmployees.length === 0 ||
          reportSelectedEmployees.includes(effectiveEmpId)
        
        // Category multi-select: OR within categories, AND with other filters
        const matchesCategory = matchesAnyCategory(e, reportFilterCategories, entries, employees)

        // Remarks search filter
        const matchesRemarks = !reportFilterRemarks ||
          (e.remarks && e.remarks.toLowerCase().includes(reportFilterRemarks.toLowerCase()))

        // Transaction number filter
        const matchesTxn = !reportFilterTxn ||
          (e.transactionNo && e.transactionNo.toLowerCase().includes(reportFilterTxn.toLowerCase()))

        // Type filter
        const matchesType = reportFilterType === 'All' || getAccountingEntryType(e) === reportFilterType

        // Payout filter
        const matchesPayout = reportFilterPayout === 'All' || e.payoutMethod === reportFilterPayout

        // Project filter
        const matchesProject = !reportFilterProject ||
          (e.project && e.project.toLowerCase().includes(reportFilterProject.toLowerCase()))

        // Medical filter
        let matchesMedical = true
        if (reportFilterMedical === 'Medical') {
          matchesMedical = isMedicalClaim(e)
        } else if (reportFilterMedical === 'Deductible') {
          matchesMedical = isMedicalClaim(e) && isMedicalDeductible(e)
        } else if (reportFilterMedical === 'Non-Deductible') {
          matchesMedical = isMedicalClaim(e) && !isMedicalDeductible(e)
        }

        return matchesDate && matchesEmployee && matchesCategory && matchesRemarks && matchesTxn && matchesType && matchesPayout && matchesProject && matchesMedical
      })

      setFilteredEntries(filtered)
      setReportApplied(true)
    }

    if (entries.length > 0) {
      autoApplyFilters()
    }
  }, [entries, employees, reportFromDate, reportToDate, reportSelectedEmployees, reportFilterCategories, reportFilterRemarks, reportFilterTxn, reportFilterType, reportFilterPayout, reportMonth, reportFilterProject, reportFilterMedical])

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      // Check if click is outside all dropdown containers
      const isOutsideEmployee = employeeDropdownRef.current && !employeeDropdownRef.current.contains(event.target)
      const isOutsideFromDate = fromDateDropdownRef.current && !fromDateDropdownRef.current.contains(event.target)
      const isOutsideToDate = toDateDropdownRef.current && !toDateDropdownRef.current.contains(event.target)
      const isOutsideCategory = categoryDropdownRef.current && !categoryDropdownRef.current.contains(event.target)
      const isOutsideMore = moreDropdownRef.current && !moreDropdownRef.current.contains(event.target)
      
      // Only close if at least one dropdown is open and click is outside all of them
      if ((employeeDropdownOpen || fromDateDropdownOpen || toDateDropdownOpen || categoryDropdownOpen || moreDropdownOpen) &&
          isOutsideEmployee && isOutsideFromDate && isOutsideToDate && isOutsideCategory && isOutsideMore) {
        closeAllDropdowns()
      }
      if (exportDropdownOpen && exportDropdownRef.current && !exportDropdownRef.current.contains(event.target)) {
        setExportDropdownOpen(false)
      }
    }
    
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [employeeDropdownOpen, fromDateDropdownOpen, toDateDropdownOpen, categoryDropdownOpen, moreDropdownOpen, exportDropdownOpen])

  // Auto-open date picker when dropdown opens
  useEffect(() => {
    if (fromDateDropdownOpen && fromDateInputRef.current) {
      // Small delay to ensure the input is rendered
      setTimeout(() => {
        fromDateInputRef.current?.showPicker?.()
      }, 100)
    }
  }, [fromDateDropdownOpen])
  
  useEffect(() => {
    if (toDateDropdownOpen && toDateInputRef.current) {
      // Small delay to ensure the input is rendered
      setTimeout(() => {
        toDateInputRef.current?.showPicker?.()
      }, 100)
    }
  }, [toDateDropdownOpen])

  const handleAddRow = () => {
    const isSelfEntry = ['Add Expense', 'Add Advance'].includes(activeModule) && expenseMode === 'self'
    const isEmployeeEntry = !portalMode && ['Add Expense', 'Add Advance'].includes(activeModule) && expenseMode === 'employee'
    const activeEmp = isSelfEntry ? getMyEmpId() : (sessionDefaultEmp || getMyEmpId() || '')
    const newId = Date.now() + Math.floor(Math.random() * 1000)
    setAddRows(prev => [...prev, { id: newId, date: sessionDate || new Date().toISOString().split('T')[0], employeeId: activeEmp, category: '', amount: '', reason: '', project: '', requestType: 'Reimbursement', payoutMethod: sessionPayout || 'Immediate', transferredToName: '', paidTo: '', paidToType: 'employee', paidToCustomName: '', siteName: '', vehicleId: null, vehicleNo: '', vehicleName: '', vehicleNumber: '', vehicleLabel: '', customVehicleNo: '', isMedical: false, isDeductible: activeModule === 'Add Advance' }])
    // Employee-entry grids intentionally begin the next row in Employee;
    // self-entry grids keep the faster Category-first data-entry flow.
    setTimeout(() => {
      const mobileCard = document.getElementById(`mobile-card-${newId}`)
      if (mobileCard) {
        mobileCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
      if (isEmployeeEntry) {
        const employeeCell = document.getElementById(`employee-cell-${newId}`)
        const employeeSelector = employeeCell ? employeeCell.querySelector('select') : null
        if (employeeSelector) {
          employeeSelector.focus()
          return
        }
      }
      const catCell = document.getElementById(`category-cell-${newId}`)
      if (catCell) {
        const categoryTrigger = catCell.querySelector('button')
        if (categoryTrigger) categoryTrigger.focus()
      }
    }, 50)
    return newId
  }

  // Opening Add Expense should place the keyboard on the first real Category
  // cell. The visible continuation rows below are presentation-only and never
  // enter addRows, so they cannot be submitted as empty expenses.
  useEffect(() => {
    if (activeModule !== 'Add Expense') return undefined
    const firstBlankRow = addRows.find((row) => !row.category && !row.amount && !row.reason)
    if (!firstBlankRow) return undefined
    const timer = window.setTimeout(() => {
      const blankCatCell = document.getElementById(`category-cell-${firstBlankRow.id}`)
      if (blankCatCell) {
        blankCatCell.querySelector('button')?.focus()
      }
    }, 120)
    return () => window.clearTimeout(timer)
  }, [activeModule, expenseMode])

  const handleSelfExpense = (confirmReassignment = activeModule === 'Add Expense') => {
    const empId = getMyEmpId()
    if (!empId) {
      alert('Your employee record is not linked to this account yet. Ask HR to link your employee profile before using Self Entry.')
      return false
    }
    const hasOtherEmployeeRows = addRows.some((row) => row.employeeId && row.employeeId !== empId)
    if (confirmReassignment && hasOtherEmployeeRows && !window.confirm('Switch to Self Expense? All current rows will be assigned to your employee record.')) return false
    setSessionDefaultEmp(empId)
    setAddRows(addRows.map(row => ({ ...row, employeeId: empId })))
    return true
  }

  useEffect(() => {
    if (!['Add Expense', 'Add Advance'].includes(activeModule) || expenseMode !== 'self') return
    const ownEmployeeId = getMyEmpId()
    if (!ownEmployeeId) return
    setSessionDefaultEmp((current) => current || ownEmployeeId)
    setAddRows((rows) => rows.map((row) => (
      row.employeeId ? row : { ...row, employeeId: ownEmployeeId }
    )))
  }, [activeModule, expenseMode, employees, user?.email, user?.uid])

  const handleCSVImport = (event) => {
    const file = event.target.files[0]
    if (!file) return
    
    if (!file.name.endsWith('.csv')) {
      alert('Please select a CSV file')
      return
    }
    
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const text = e.target.result
        const lines = text.split('\n').filter(line => line.trim())
        
        if (lines.length < 2) {
          alert('CSV file must have a header row and at least one data row')
          return
        }
        
        // Parse header
        const header = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g, ''))
        
        // Find column indices
        const dateIdx = header.findIndex(h => h.includes('date'))
        const empIdx = header.findIndex(h => h.includes('employee') || h.includes('name') || h.includes('emp'))
        const catIdx = header.findIndex(h => h.includes('category') || h.includes('type'))
        const amtIdx = header.findIndex(h => h.includes('amount') || h.includes('amt'))
        const reasonIdx = header.findIndex(h => h.includes('reason') || h.includes('remark') || h.includes('note'))
        const projectIdx = header.findIndex(h => h.includes('project'))
        
        if (amtIdx === -1) {
          alert('CSV must have an "Amount" column')
          return
        }
        
        const newRows = []
        const errors = []
        
        for (let i = 1; i < lines.length; i++) {
          const line = lines[i].trim()
          if (!line) continue
          
          // Parse CSV row (handle quoted values)
          const values = []
          let current = ''
          let inQuotes = false
          for (const char of line) {
            if (char === '"') {
              inQuotes = !inQuotes
            } else if (char === ',' && !inQuotes) {
              values.push(current.trim())
              current = ''
            } else {
              current += char
            }
          }
          values.push(current.trim())
          
          const amount = parseFloat(values[amtIdx]?.replace(/[₹,]/g, ''))
          if (isNaN(amount) || amount <= 0) {
            errors.push(`Row ${i + 1}: Invalid amount "${values[amtIdx]}"`)
            continue
          }
          
          // Find employee by name
          let employeeId = ''
          if (empIdx !== -1 && values[empIdx]) {
            const empName = values[empIdx].toLowerCase()
            const foundEmp = employees.find(e => 
              e.name?.toLowerCase().includes(empName) || 
              empName.includes(e.name?.toLowerCase())
            )
            if (foundEmp) {
              employeeId = foundEmp.id
            } else {
              errors.push(`Row ${i + 1}: Employee "${values[empIdx]}" not found`)
              continue
            }
          }
          
          // Parse date
          let date = new Date().toISOString().split('T')[0]
          if (dateIdx !== -1 && values[dateIdx]) {
            const parsedDate = new Date(values[dateIdx])
            if (!isNaN(parsedDate.getTime())) {
              date = parsedDate.toISOString().split('T')[0]
            }
          }
          
          const row = {
            id: Date.now() + i,
            date,
            employeeId,
            category: catIdx !== -1 ? values[catIdx] || '' : '',
            amount,
            reason: reasonIdx !== -1 ? values[reasonIdx] || '' : '',
            project: projectIdx !== -1 ? values[projectIdx] || '' : '',
            requestType: 'Reimbursement',
            payoutMethod: 'Immediate',
            transferredToName: '',
            paidTo: '',
            paidToType: 'employee',
            paidToCustomName: ''
          }
          
          newRows.push(row)
        }
        
        if (errors.length > 0) {
          const proceed = confirm(`Import errors:\n${errors.slice(0, 10).join('\n')}${errors.length > 10 ? `\n... and ${errors.length - 10} more` : ''}\n\nProceed with ${newRows.length} valid rows?`)
          if (!proceed) return
        }
        
        if (newRows.length === 0) {
          alert('No valid rows found in CSV')
          return
        }
        
        setAddRows([...addRows, ...newRows])
        alert(`Successfully imported ${newRows.length} rows from CSV`)
      } catch (err) {
        console.error('CSV parse error:', err)
        alert('Failed to parse CSV file: ' + err.message)
      }
    }
    reader.readAsText(file)
    event.target.value = ''
  }

  const handleRowChange = (id, field, value) => {
    setAddRows(prev => prev.map(row => {
      if (row.id === id) {
        if (field === 'category') {
          if (value === 'Others') {
            setTransferModalRowId(id)
          }
          const isMed = isMedicalCategory(value)
          return {
            ...row,
            category: value,
            isMedical: isMed,
            isDeductible: isMed
              ? (row.isDeductible !== undefined ? row.isDeductible : (activeModule === 'Add Advance' ? true : false))
              : row.isDeductible
          }
        }
        if (field === 'customCategory') {
          const isMed = isMedicalCategory(value) || isMedicalCategory(row.category)
          return {
            ...row,
            customCategory: value,
            isMedical: isMed,
            isDeductible: isMed
              ? (row.isDeductible !== undefined ? row.isDeductible : (activeModule === 'Add Advance' ? true : false))
              : row.isDeductible
          }
        }
        if (field === 'employeeId') {
          const isMed = Boolean(row.isMedical || isMedicalCategory(row.category) || isMedicalCategory(row.customCategory))
          const selfId = getMyEmpId()
          return {
            ...row,
            employeeId: value,
            paidByEmployeeId: isMed && value && value !== selfId ? (row.paidByEmployeeId || selfId) : (value === selfId ? '' : row.paidByEmployeeId)
          }
        }
        // Handle paidToType changes - reset values when switching types
        if (field === 'paidToType') {
          return { 
            ...row, 
            paidToType: value,
            paidTo: value === 'custom' ? '' : row.paidTo,
            paidToName: value === 'custom' ? (row.paidToCustomName || '') : (row.paidToName || ''),
            paidToCustomName: value === 'employee' ? '' : row.paidToCustomName
          }
        }
        // Handle paidTo employee selection
        if (field === 'paidTo') {
          const emp = employees.find(e => e.id === value)
          return { 
            ...row, 
            paidTo: value,
            paidToName: emp ? emp.name : (value || ''),
            paidToType: 'employee',
            paidToCustomName: ''
          }
        }
        // Handle paidToCustomName
        if (field === 'paidToCustomName') {
          return { 
            ...row, 
            paidToCustomName: value,
            paidToName: value || '',
            paidToType: 'custom',
            paidTo: ''
          }
        }
        // Handle siteName selection
        if (field === 'siteName') {
          return {
            ...row,
            siteName: value,
            isCustomSite: false
          }
        }
        // Handle date selection: auto-update deductionMonth if not manually overridden
        if (field === 'date') {
          const nextDeductionMonth = (!row.manualDeductionMonth || !row.deductionMonth)
            ? getDefaultAdvanceDeductionMonth(value)
            : row.deductionMonth
          return {
            ...row,
            date: value,
            deductionMonth: nextDeductionMonth
          }
        }
        // Handle explicit deductionMonth selection
        if (field === 'deductionMonth') {
          return {
            ...row,
            deductionMonth: value,
            manualDeductionMonth: true
          }
        }
        return { ...row, [field]: value }
      }
      return row
    }))
  }

  const handleEdit = (entry) => {
    setEditingId(entry.id)

    // Detect if payment was from company bank account
    const isCompany = entry.paymentSource === 'company_account' ||
      entry.isCompanyAccountAdvance ||
      !!entry.paidFromAccount ||
      (companyAccountsList && companyAccountsList.includes(entry.paidByName))

    const resolvedPaymentSource = isCompany ? 'company_account' : (entry.paymentSource || 'employee')
    const resolvedCompanyAccount = entry.companyAccount || entry.paidFromAccount || (companyAccountsList && companyAccountsList.includes(entry.paidByName) ? entry.paidByName : (companyAccountsList?.[0] || 'Main Bank Account'))

    // Determine recipient
    const resolvedPaidTo = entry.paidTo ||
      (entry.transferredToName ? (employees.find(e => e.name && e.name.toLowerCase().trim() === entry.transferredToName.toLowerCase().trim())?.id || '') : '') ||
      (entry.givenByEmployeeId && entry.givenByEmployeeId !== entry.employeeId ? entry.employeeId : '')

    // Determine payer / giver
    const resolvedGivenBy = entry.givenByEmployeeId ||
      (entry.paymentSource === 'employee' && entry.givenByEmployeeName ? (employees.find(e => e.name && e.name.toLowerCase().trim() === entry.givenByEmployeeName.toLowerCase().trim())?.id || '') : '') ||
      (!isCompany && entry.employeeId && entry.employeeId !== resolvedPaidTo ? entry.employeeId : '')

    const recEmp = employees.find(e => e.id === resolvedPaidTo)
    const payerEmp = employees.find(e => e.id === resolvedGivenBy)

    // For out-of-pocket expenses, the primary employee is the giver
    const effectivePrimaryEmpId = (!isCompany && resolvedGivenBy) ? resolvedGivenBy : (resolvedPaidTo || entry.employeeId)

    const isMed = isMedicalClaim(entry) || isMedicalCategory(entry.category)
    const isDed = entry.isDeductible !== undefined
      ? Boolean(entry.isDeductible)
      : (entry.type === 'Advance' ? (entry.deductFromPayroll !== false) : false)

    setEditForm({
      ...entry,
      isMedical: isMed,
      isDeductible: isDed,
      deductionMonth: entry.deductionMonth || getDefaultAdvanceDeductionMonth(entry.date),
      recoveryType: entry.recoveryType || 'payroll',
      paymentSource: resolvedPaymentSource,
      companyAccount: resolvedCompanyAccount,
      paidTo: resolvedPaidTo,
      paidToName: entry.paidToName || entry.transferredToName || recEmp?.name || '',
      paidToType: entry.paidToType || (entry.paidToCustomName ? 'custom' : 'employee'),
      paidToCustomName: entry.paidToCustomName || '',
      givenByEmployeeId: resolvedGivenBy,
      givenByEmployeeName: entry.givenByEmployeeName || payerEmp?.name || '',
      employeeId: effectivePrimaryEmpId
    })
    setIsEditCustomSite(Boolean(entry?.siteName && !availableSiteNames.includes(entry.siteName)))
    setRevokeAdvance(true)
  }

  const handleUpdate = async () => {
    try {
      const category = editForm.category || ''
      const type = isPetrolCategory(category)
        ? 'Expense'
        : resolveAccountingEntryType({ ...editForm, category }, advanceCategoriesList, expenseCategoriesList)

      const isExpense = type === 'Expense'
      const isPayableCatEdit = isCategoryPayableToOthers(category) || isSubcontractorCategory(category)
      const isEditTransfer = (!isExpense && (editForm.category?.toLowerCase().includes('given to others') || editForm.category?.toLowerCase().includes('cash advance') || editForm.paymentSource === 'company_account')) || isPayableCatEdit
      const isCompanyAccount = isEditTransfer && editForm.paymentSource === 'company_account'

      const selectedCompanyAccount = editForm.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account'

      const recipientEmp = employees.find(e => e.id === editForm.paidTo)
      const payerEmp = employees.find(e => e.id === editForm.givenByEmployeeId)

      const finalEmployeeId = isCompanyAccount
        ? (editForm.paidTo || editForm.employeeId)
        : (isExpense ? (editForm.givenByEmployeeId || editForm.employeeId) : (isEditTransfer ? (editForm.paidTo || editForm.employeeId) : editForm.employeeId))

      const finalEmployeeName = isCompanyAccount
        ? (recipientEmp?.name || editForm.paidToCustomName || 'Unknown')
        : (isExpense ? (payerEmp?.name || editForm.employeeName || 'Unknown') : (isEditTransfer ? (recipientEmp?.name || editForm.employeeName || 'Unknown') : (editForm.employeeName || 'Unknown')))

      const finalPaidToName = editForm.paidToType === 'custom'
        ? editForm.paidToCustomName
        : (recipientEmp?.name || editForm.paidToName || finalEmployeeName)

      const finalGivenByEmployeeId = isCompanyAccount ? null : (payerEmp?.id || editForm.givenByEmployeeId || null)
      const finalGivenByEmployeeName = isCompanyAccount ? selectedCompanyAccount : (payerEmp?.name || editForm.givenByEmployeeName || null)
      const finalPaidByName = isCompanyAccount ? selectedCompanyAccount : (payerEmp?.name || editForm.paidByName || user.name || user.email)

      const isMed = Boolean(editForm.isMedical || isMedicalCategory(category))
      const isDed = editForm.isDeductible !== undefined
        ? Boolean(editForm.isDeductible)
        : (type === 'Advance' ? true : false)
      const shouldDeductPayroll = isMed
        ? isDed
        : (type === 'Advance'
            ? (editForm.recoveryType !== 'loan' && editForm.deductFromPayroll !== false)
            : Boolean(editForm.isDeductible === true && editForm.deductFromPayroll !== false))

      const updatedData = {
        ...editForm,
        type: type,
        category: category,
        isMedical: isMed,
        isDeductible: shouldDeductPayroll,
        employeeId: finalEmployeeId,
        employeeName: finalEmployeeName,
        amount: Number(editForm.amount),
        deductionMonth: editForm.deductionMonth || getDefaultAdvanceDeductionMonth(editForm.date),
        recoveryType: editForm.recoveryType || 'payroll',
        deductFromPayroll: shouldDeductPayroll,
        paymentSource: isEditTransfer ? (isCompanyAccount ? 'company_account' : 'employee') : (editForm.paymentSource || 'employee'),
        companyAccount: isCompanyAccount ? selectedCompanyAccount : null,
        paidFromAccount: isCompanyAccount ? selectedCompanyAccount : null,
        isCompanyAccountAdvance: isCompanyAccount && type === 'Advance',
        givenByEmployeeId: finalGivenByEmployeeId,
        givenByEmployeeName: finalGivenByEmployeeName,
        paidByName: finalPaidByName,
        paidTo: isEditTransfer ? (editForm.paidToType === 'custom' ? null : (editForm.paidTo || finalEmployeeId)) : null,
        paidToName: isEditTransfer ? finalPaidToName : null,
        paidToType: isEditTransfer ? (editForm.paidToType || 'employee') : null,
        paidToCustomName: isEditTransfer ? (editForm.paidToCustomName || null) : null,
        transferredToName: isEditTransfer ? finalPaidToName : null,
        ...(isSubcontractorCategory(category) && (editForm.paidToCustomName || finalPaidToName)
          ? { subcontractorName: String(editForm.paidToCustomName || finalPaidToName || '').trim() }
          : {})
      }

      await updateMutation.mutateAsync({ id: editingId, data: updatedData, revokeAdvFlag: revokeAdvance })

      if (isMed) {
        try {
          await addDoc(collection(db, 'organisations', user.orgId, 'audit_logs'), {
            module: 'Advance-Expense',
            action: 'Update Medical Claim',
            details: `Medical claim updated: ${category} (₹${Number(editForm.amount)}) for ${finalEmployeeName}. Deductible from Payroll: ${isDed ? 'Yes' : 'No'}.`,
            userName: user?.name || user?.email || 'User',
            userId: user?.uid || '',
            timestamp: serverTimestamp()
          })
        } catch (auditErr) {
          console.error('Failed to log medical edit audit:', auditErr)
        }
      }
      setEditingId(null)
      setEditForm({})
      setIsEditCustomSite(false)
      alert('Updated successfully and reset for re-approval')
    } catch (err) {
      console.error('Failed to update transaction:', err)
      alert('Failed to update transaction: ' + (err.message || 'Unknown error'))
    }
  }

  const handleSubmitAll = async () => {
    if (submitting) return
    // Check for future dates in Expenses
    const todayStr = new Date().toISOString().split('T')[0]
    const isExpenseModule = activeModule === 'Add Expense' || activeModule === 'Expense'
    const isSelfEntrySubmission = ['Add Expense', 'Add Advance'].includes(activeModule) && expenseMode === 'self'
    const selfEmployeeId = isSelfEntrySubmission ? getMyEmpId() : ''
    if (isSelfEntrySubmission && !selfEmployeeId) {
      const entryLabel = activeModule === 'Add Advance' ? 'Self Advance' : 'Self Expense'
      return alert(`Your employee record is not linked to this account yet. Ask HR to link your employee profile before submitting a ${entryLabel}.`)
    }
    const rowsForSubmission = isSelfEntrySubmission
      ? addRows.map((row) => {
          const isMed = isMedicalClaim(row) || isMedicalCategory(row.category) || isMedicalCategory(row.customCategory) || Boolean(row.isMedical)
          if (isMed) {
            const rawBenId = row.beneficiaryEmployeeId || (row.employeeId && row.employeeId !== selfEmployeeId ? row.employeeId : null)
            const benEmp = rawBenId ? employees.find(e => e.id === rawBenId) : null
            const benName = row.beneficiaryEmployeeName || benEmp?.name || null
            return {
              ...row,
              employeeId: selfEmployeeId,
              paidByEmployeeId: selfEmployeeId,
              submittedByEmployeeId: selfEmployeeId,
              beneficiaryEmployeeId: rawBenId,
              beneficiaryEmployeeName: benName,
              paidTo: rawBenId || row.paidTo || null,
              paidToName: benName || row.paidToName || null,
              paidToType: rawBenId ? 'employee' : row.paidToType || null
            }
          }
          return { ...row, employeeId: selfEmployeeId }
        })
      : addRows
    if (isExpenseModule) {
      if (sessionDate > todayStr || rowsForSubmission.some(r => r.date && r.date > todayStr)) {
        return alert('Expenses cannot be created for future dates.')
      }
    }

    // Check for required fields
    const rowsWithMissingFields = rowsForSubmission.filter(r => !r.date || !r.employeeId || !r.amount || !r.category)
    if (rowsWithMissingFields.length > 0) {
      return alert('Please fill in required fields (Date, Employee, Category, Amount) for all rows.')
    }
    
    // Check for "Paid To" requirement in specific categories
    const rowsMissingPaidTo = rowsForSubmission.filter(r => {
      const requiresPaidTo = isCategoryPayableToOthers(r.category)
      return requiresPaidTo && (!r.paidTo || r.paidTo === '') && (!r.paidToCustomName || r.paidToCustomName.trim() === '')
    })
    
    if (rowsMissingPaidTo.length > 0) {
      return alert(`The following categories require a recipient / payee:\n\n${rowsMissingPaidTo.map(r => `• ${r.category} (Employee: ${employees.find(e => e.id === r.employeeId)?.name || 'Unknown'})`).join('\n')}\n\nPlease select or enter who the money is being paid to.`)
    }
    
    // Check for over-advance cap (Advances only)
    const maxCap = parseFloat(orgSettings.maxAdvanceAmount)
    if (maxCap > 0) {
      const rowsOverCap = rowsForSubmission.filter(r => {
        const isAdvance = r.category?.toLowerCase().includes('advance') || r.type === 'Advance'
        return isAdvance && parseFloat(r.amount) > maxCap
      })
      if (rowsOverCap.length > 0) {
        const msg = rowsOverCap.map(r => {
          const emp = employees.find(e => e.id === r.employeeId)
          return `• ${emp?.name || 'Unknown'}: ₹${parseFloat(r.amount).toLocaleString('en-IN')} (Max: ₹${maxCap.toLocaleString('en-IN')})`
        }).join('\n')
        if (!confirm(`The following advance requests exceed the maximum limit of ₹${maxCap.toLocaleString('en-IN')}:\n\n${msg}\n\nSubmit anyway?`)) {
          return
        }
      }
    }
    
    // Check for expense category limits
    const expenseLimits = orgSettings.expenseCategoryLimits || {}
    const rowsOverExpenseLimit = rowsForSubmission.filter(r => {
      const isExpense = r.category?.toLowerCase().includes('expense') || r.type === 'Expense'
      if (!isExpense) return false
      const limit = parseFloat(expenseLimits[r.category])
      return limit > 0 && parseFloat(r.amount) > limit
    })
    if (rowsOverExpenseLimit.length > 0) {
      const msg = rowsOverExpenseLimit.map(r => {
        const emp = employees.find(e => e.id === r.employeeId)
        const limit = parseFloat(expenseLimits[r.category])
        return `• ${emp?.name || 'Unknown'}: ${r.category} ₹${parseFloat(r.amount).toLocaleString('en-IN')} (Max: ₹${limit.toLocaleString('en-IN')})`
      }).join('\n')
      if (!confirm(`The following expense requests exceed category limits:\n\n${msg}\n\nSubmit anyway?`)) {
        return
      }
    }
    
    // All rows are valid
    const validRows = rowsForSubmission
    
    // Exact duplicate check within the current submission batch. This catches
    // an accidental copied row without blocking two genuinely different bills.
    const submittedFingerprints = new Map()
    const duplicateDraftRows = []
    validRows.forEach((row, index) => {
      const fingerprint = [
        row.employeeId,
        row.date,
        String(row.category || '').trim().toLowerCase(),
        Number(row.amount || 0).toFixed(2),
        String(row.reason || '').trim().toLowerCase(),
        row.paidTo || String(row.paidToCustomName || '').trim().toLowerCase()
      ].join('|')
      const firstIndex = submittedFingerprints.get(fingerprint)
      if (firstIndex !== undefined) {
        duplicateDraftRows.push(`Row ${index + 1} duplicates row ${firstIndex + 1}: ${row.date}, ${row.category}, ₹${Number(row.amount).toLocaleString('en-IN')}`)
      } else {
        submittedFingerprints.set(fingerprint, index)
      }
    })
    if (duplicateDraftRows.length > 0 && !window.confirm(`DUPLICATE ROWS DETECTED:\n\n${duplicateDraftRows.join('\n')}\n\nSubmit them anyway?`)) return

    // Enhanced persisted-record duplicate detection with fuzzy matching
    const duplicates = []
    const AMOUNT_TOLERANCE = 0.05 // 5% tolerance for amount matching
    const DATE_TOLERANCE_DAYS = 2 // Within 2 days for date proximity
    
    validRows.forEach(row => {
      const rowAmount = Number(row.amount)
      const rowDate = new Date(row.date)
      const rowCategory = row.category?.toLowerCase().trim() || ''
      
      const isDuplicate = entries.find(existing => {
        if (existing.employeeId !== row.employeeId) return false
        if (existing.status === 'Rejected') return false
        
        // Exact amount match
        const exactAmountMatch = Number(existing.amount) === rowAmount
        
        // Fuzzy amount match (within tolerance)
        const existingAmount = Number(existing.amount)
        const amountDiff = Math.abs(rowAmount - existingAmount)
        const avgAmount = (rowAmount + existingAmount) / 2
        const fuzzyAmountMatch = avgAmount > 0 && (amountDiff / avgAmount) <= AMOUNT_TOLERANCE
        
        if (!exactAmountMatch && !fuzzyAmountMatch) return false
        
        // Exact date match
        const exactDateMatch = existing.date === row.date
        
        // Proximity date match
        const existingDate = new Date(existing.date)
        const daysDiff = Math.abs((rowDate - existingDate) / (1000 * 60 * 60 * 24))
        const proximityDateMatch = daysDiff <= DATE_TOLERANCE_DAYS
        
        if (!exactDateMatch && !proximityDateMatch) return false
        
        // Category match (exact or fuzzy)
        const existingCategory = existing.category?.toLowerCase().trim() || ''
        const exactCategoryMatch = existingCategory === rowCategory
        const fuzzyCategoryMatch = existingCategory.includes(rowCategory) || rowCategory.includes(existingCategory)
        
        if (!exactCategoryMatch && !fuzzyCategoryMatch) return false
        
        return true
      })
      
      if (isDuplicate) {
        const emp = employees.find(e => e.id === row.employeeId)
        const matchType = []
        if (Number(isDuplicate.amount) === rowAmount) matchType.push('exact amount')
        else matchType.push('similar amount')
        if (isDuplicate.date === row.date) matchType.push('same date')
        else matchType.push('nearby date')
        duplicates.push(`${emp?.name || 'Employee'} - ₹${row.amount} on ${row.date} (${row.category}) [${matchType.join(', ')}]`)
      }
    })

    if (duplicates.length > 0) {
      const confirmMsg = `POTENTIAL DUPLICATES DETECTED:\n\n${duplicates.join('\n')}\n\nThe above transactions already exist in the system. Are you sure you want to submit them again?`
      if (!window.confirm(confirmMsg)) return
    }

    setSubmitting(true)
    try {
      const result = await addMutation.mutateAsync(validRows)
      console.log('Submission result:', result)
      console.log('Valid rows:', validRows)
      
      // After successful submission
      if (result && result.length > 0) {
        // Clear the dirty ref synchronously before any post-submit navigation.
        // React state updates from resetting rows are asynchronous, so relying on
        // them alone could still make setActiveModule show a false leave warning.
        draftDirtyRef.current = false
        onDirtyChange?.(false)
        try { localStorage.removeItem('hrflow_expense_draft') } catch (e) { /* ignore */ }

        const rowType = activeModule === 'Add Advance' ? 'Advance' : 'Expense'
        setSuccessModal({
          open: true,
          title: `${rowType} Submitted`,
          message: `${validRows.length} ${rowType.toLowerCase()}(s) recorded successfully.`
        })
        setTimeout(() => {
          setSuccessModal(prev => ({ ...prev, open: false }))
        }, 3000)

        // Employees submit from My Portal. They should remain on the entry form
        // after the confirmation rather than inheriting admin report or approval-drawer behavior.
        if (portalMode) return

        const moduleSetting = approvalSettings.find(s => {
          const mName = String(s.moduleName || '').toLowerCase()
          const tName = String(rowType || '').toLowerCase()
          return mName === tName || mName.includes(tName) || tName.includes(mName)
        })
        const appType = moduleSetting?.type || 'multi'
        const isNoAppr = appType === 'none'

        if (isNoAppr) {
          // If No Approval is configured in Settings, do NOT open the Approval Drawer.
          // Remain on the current active tab (e.g. 'Add Advance')
          return
        }

        // If Single or Multi-stage approval is required, open approval drawer
        const justSubmitted = validRows.map((row, idx) => ({
          id: result[idx], // Transaction number
          transactionNo: result[idx],
          employeeName: employees.find(e => e.id === row.employeeId)?.name || 'Unknown',
          employeeId: row.employeeId,
          category: row.category,
          siteName: row.siteName || null,
          amount: row.amount,
          date: row.date,
          type: rowType,
          hrApproval: 'Pending',
          mdApproval: 'Pending',
          status: 'Pending',
          payoutMethod: row.payoutMethod,
          requestType: row.requestType,
          _isNew: true // Flag to identify just-submitted items
        }))
        
        setSubmittedItems(justSubmitted)
        setApprovalDrawerOpen(true)
      }
    } catch (err) {
      console.error('Submission error:', err)
      alert(`Failed to save: ${err.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  // Approve/Reject/Hold from drawer
  const approveFromDrawer = async (itemId, approvalType, action = 'approve') => {
    try {
      // Find the item in our submitted list
      const item = submittedItems.find(i => i.id === itemId || i.transactionNo === itemId)
      if (!item) {
        alert('Item not found in submitted list')
        return
      }

      // Find the actual document ID from Firestore by transaction number
      const q = query(
        collection(db, 'organisations', user.orgId, 'advances_expenses'),
        where('transactionNo', '==', itemId)
      )
      const snap = await getDocs(q)
      
      if (snap.empty) {
        alert('Document not found')
        return
      }

      const docId = snap.docs[0].id
      const currentData = snap.docs[0].data()
      const docRef = doc(db, 'organisations', user.orgId, 'advances_expenses', docId)

      const moduleSetting = approvalSettings.find(s => s.moduleName === (currentData.type || 'Expense'))
      const isSingleApproval = moduleSetting?.type === 'single'

      let updateData = {
        updatedAt: serverTimestamp()
      }

      // Handle different approval actions
      switch (action) {
        case 'approve':
          if (approvalType === 'hr') {
            updateData.hrApproval = 'Approved'
            updateData.hrApprovedBy = user.uid
            updateData.hrApprovedAt = serverTimestamp()
            if (isSingleApproval || currentData.mdApproval === 'Approved') {
              updateData.status = 'Approved'
              if (isSingleApproval) updateData.mdApproval = 'Approved'
            }
          } else {
            updateData.mdApproval = 'Approved'
            updateData.mdApprovedBy = user.uid
            updateData.mdApprovedAt = serverTimestamp()
            if (isSingleApproval || currentData.hrApproval === 'Approved') {
              updateData.status = 'Approved'
              if (isSingleApproval) updateData.hrApproval = 'Approved'
            }
          }
          break
        case 'reject':
          if (approvalType === 'hr') {
            updateData.hrApproval = 'Rejected'
            updateData.hrRejectedBy = user.uid
            updateData.hrRejectedAt = serverTimestamp()
          } else {
            updateData.mdApproval = 'Rejected'
            updateData.mdRejectedBy = user.uid
            updateData.mdRejectedAt = serverTimestamp()
          }
          updateData.status = 'Rejected'
          break
        case 'hold':
          if (approvalType === 'hr') {
            updateData.hrApproval = 'Hold'
            updateData.hrHoldBy = user.uid
            updateData.hrHoldAt = serverTimestamp()
          } else {
            updateData.mdApproval = 'Hold'
            updateData.mdHoldBy = user.uid
            updateData.mdHoldAt = serverTimestamp()
          }
          updateData.status = 'Hold'
          break
        default:
          return
      }

      await updateDoc(docRef, updateData)

      // Invalidate queries to refresh Approvals tab
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])

      // Update local state
      setSubmittedItems(prev => 
        prev.map(item => 
          (item.id === itemId || item.transactionNo === itemId)
            ? { 
                ...item, 
                [approvalType === 'hr' ? 'hrApproval' : 'mdApproval']: 
                  action === 'approve' ? 'Approved' : 
                  action === 'reject' ? 'Rejected' : 
                  action === 'hold' ? 'Hold' : 'Pending',
                _approved: action === 'approve'
              }
            : item
        )
      )
    } catch (err) {
      console.error('Approval action error:', err)
      alert('Failed to process: ' + err.message)
    }
  }

  // Close drawer and refresh data
  const closeApprovalDrawer = () => {
    setApprovalDrawerOpen(false)
    setSubmittedItems([])
    setSelectedForApproval([])
  }

  // Toggle item selection for bulk approval
  const toggleItemSelection = (transactionNo) => {
    setSelectedForApproval(prev => 
      prev.includes(transactionNo) 
        ? prev.filter(t => t !== transactionNo)
        : [...prev, transactionNo]
    )
  }

  // Select/deselect all items
  const toggleSelectAll = () => {
    if (selectedForApproval.length === submittedItems.length) {
      setSelectedForApproval([])
    } else {
      setSelectedForApproval(submittedItems.map(item => item.transactionNo))
    }
  }

  // Bulk approve selected items
  const bulkApprove = async (approvalType, action = 'approve') => {
    if (selectedForApproval.length === 0) {
      alert('Please select at least one item')
      return
    }
    
    const actionLabels = {
      'approve': 'Approve',
      'reject': 'Reject',
      'hold': 'Hold'
    }
    
    const confirmMsg = `${actionLabels[action]} ${selectedForApproval.length} item${selectedForApproval.length > 1 ? 's' : ''} for ${approvalType.toUpperCase()}?`
    if (!window.confirm(confirmMsg)) return
    
    setBulkProcessing(true)
    const approved = []
    const failed = []
    
    for (const txnNo of selectedForApproval) {
      try {
        await approveFromDrawer(txnNo, approvalType, action)
        approved.push(txnNo)
      } catch (err) {
        failed.push(txnNo)
      }
    }
    
    setBulkProcessing(false)
    setSelectedForApproval([]) // Clear selection after action
    
    if (failed.length > 0) {
      alert(`${approved.length} ${action}ed, ${failed.length} failed`)
    } else {
      alert(`${approved.length} item${approved.length > 1 ? 's' : ''} ${action}ed successfully`)
    }
  }

  const deleteMutation = useMutation({
    mutationFn: async ({ id, keepAdvanceRecord }) => {
      const itemRef = doc(db, 'organisations', user.orgId, 'advances_expenses', id)
      const itemSnap = await getDoc(itemRef)
      const itemData = itemSnap.data()

      if (!itemData) return

      // Identify linked counterpart (e.g. out-of-pocket cash advance / expense pair)
      let linkedId = itemData.linkedAdvanceId || itemData.linkedExpenseId
      if (!linkedId) {
        try {
          const qAdv = query(
            collection(db, 'organisations', user.orgId, 'advances_expenses'),
            where('linkedAdvanceId', '==', id)
          )
          const qExp = query(
            collection(db, 'organisations', user.orgId, 'advances_expenses'),
            where('linkedExpenseId', '==', id)
          )
          const [snapAdv, snapExp] = await Promise.all([getDocs(qAdv), getDocs(qExp)])
          const found = snapAdv.docs[0] || snapExp.docs[0]
          if (found) linkedId = found.id
        } catch (e) {
          console.warn('Could not query linked records on delete:', e)
        }
      }

      // Copy primary item to deleted_advances_expenses
      await setDoc(doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', id), {
        ...itemData,
        deletedAt: serverTimestamp(),
        deletedBy: user.email || user.name,
        deletedWithLinkedId: linkedId || null
      })

      // Revoke logic for paid advances AND paid immediate expenses (unless user chose to keep it)
      if (!keepAdvanceRecord && itemData?.paymentStatus === 'Paid' && 
         (itemData?.type === 'Advance' || (itemData?.type === 'Expense' && itemData?.payoutMethod !== 'With Salary'))) {
        const advQ = query(
          collection(db, 'organisations', user.orgId, 'advances'),
          where('linkedRequestId', '==', id)
        )
        const advSnap = await getDocs(advQ)
        for (const d of advSnap.docs) {
          await deleteDoc(doc(db, 'organisations', user.orgId, 'advances', d.id))
        }
      }
      
      await deleteDoc(itemRef)

      // Mutual link deletion: also delete linked counterpart from advances_expenses if it exists
      if (linkedId) {
        try {
          const linkedRef = doc(db, 'organisations', user.orgId, 'advances_expenses', linkedId)
          const linkedSnap = await getDoc(linkedRef)
          if (linkedSnap.exists()) {
            const linkedData = linkedSnap.data()
            await setDoc(doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', linkedId), {
              ...linkedData,
              deletedAt: serverTimestamp(),
              deletedBy: user.email || user.name,
              deletedWithLinkedId: id
            })

            if (!keepAdvanceRecord && linkedData?.paymentStatus === 'Paid' && 
               (linkedData?.type === 'Advance' || (linkedData?.type === 'Expense' && linkedData?.payoutMethod !== 'With Salary'))) {
              const advQ = query(
                collection(db, 'organisations', user.orgId, 'advances'),
                where('linkedRequestId', '==', linkedId)
              )
              const advSnap = await getDocs(advQ)
              for (const d of advSnap.docs) {
                await deleteDoc(doc(db, 'organisations', user.orgId, 'advances', d.id))
              }
            }

            await deleteDoc(linkedRef)
          }
        } catch (linkErr) {
          console.warn('Failed to delete linked counterpart:', linkErr)
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      queryClient.invalidateQueries(['deleted_advances_expenses', user?.orgId])
    }
  })

  const restoreMutation = useMutation({
    mutationFn: async (id) => {
      const itemRef = doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', id)
      const itemSnap = await getDoc(itemRef)
      const itemData = itemSnap.data()

      if (!itemData) return

      let linkedId = itemData.linkedAdvanceId || itemData.linkedExpenseId || itemData.deletedWithLinkedId
      if (!linkedId) {
        try {
          const qAdv = query(
            collection(db, 'organisations', user.orgId, 'deleted_advances_expenses'),
            where('linkedAdvanceId', '==', id)
          )
          const qExp = query(
            collection(db, 'organisations', user.orgId, 'deleted_advances_expenses'),
            where('linkedExpenseId', '==', id)
          )
          const qWith = query(
            collection(db, 'organisations', user.orgId, 'deleted_advances_expenses'),
            where('deletedWithLinkedId', '==', id)
          )
          const [snapAdv, snapExp, snapWith] = await Promise.all([getDocs(qAdv), getDocs(qExp), getDocs(qWith)])
          const foundDoc = snapAdv.docs[0] || snapExp.docs[0] || snapWith.docs[0]
          if (foundDoc) {
            linkedId = foundDoc.id
          }
        } catch (e) {
          console.warn('Could not query deleted linked records on restore:', e)
        }
      }

      // Remove deleted metadata
      const { deletedAt, deletedBy, deletedWithLinkedId, ...originalData } = itemData

      // Restore to advances_expenses
      await setDoc(doc(db, 'organisations', user.orgId, 'advances_expenses', id), {
        ...originalData,
        updatedAt: serverTimestamp(),
        restoredAt: serverTimestamp(),
        restoredBy: user.email || user.name
      })

      // If it was a paid Advance, re-add to advances collection
      if ((originalData.type === 'Advance' || (originalData.type === 'Expense' && originalData.payoutMethod !== 'With Salary')) && originalData.paymentStatus === 'Paid') {
        const finalAmount = originalData.partialAmount || originalData.amount
        await addDoc(collection(db, 'organisations', user.orgId, 'advances'), {
          employeeId: originalData.employeeId,
          employeeName: originalData.employeeName,
          amount: finalAmount,
          type: 'Advance',
          date: originalData.date || new Date().toISOString().split('T')[0],
          reason: `Auto-restored from deleted request: ${originalData.reason || originalData.category || 'No Reason'}`,
          status: 'Pending',
          linkedRequestId: id,
          createdAt: serverTimestamp(),
          createdBy: user.uid
        })
      }

      await deleteDoc(itemRef)

      // Mutual link restoration: also restore linked counterpart if present in deleted_advances_expenses
      if (linkedId) {
        try {
          const linkedDelRef = doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', linkedId)
          const linkedDelSnap = await getDoc(linkedDelRef)
          if (linkedDelSnap.exists()) {
            const linkedDelData = linkedDelSnap.data()
            const { deletedAt: dAt, deletedBy: dBy, deletedWithLinkedId: dWith, ...linkedOriginalData } = linkedDelData
            await setDoc(doc(db, 'organisations', user.orgId, 'advances_expenses', linkedId), {
              ...linkedOriginalData,
              updatedAt: serverTimestamp(),
              restoredAt: serverTimestamp(),
              restoredBy: user.email || user.name
            })

            if ((linkedOriginalData.type === 'Advance' || (linkedOriginalData.type === 'Expense' && linkedOriginalData.payoutMethod !== 'With Salary')) && linkedOriginalData.paymentStatus === 'Paid') {
              const finalAmount = linkedOriginalData.partialAmount || linkedOriginalData.amount
              await addDoc(collection(db, 'organisations', user.orgId, 'advances'), {
                employeeId: linkedOriginalData.employeeId,
                employeeName: linkedOriginalData.employeeName,
                amount: finalAmount,
                type: 'Advance',
                date: linkedOriginalData.date || new Date().toISOString().split('T')[0],
                reason: `Auto-restored from deleted request: ${linkedOriginalData.reason || linkedOriginalData.category || 'No Reason'}`,
                status: 'Pending',
                linkedRequestId: linkedId,
                createdAt: serverTimestamp(),
                createdBy: user.uid
              })
            }

            await deleteDoc(linkedDelRef)
          }
        } catch (linkErr) {
          console.warn('Failed to restore linked counterpart:', linkErr)
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      queryClient.invalidateQueries(['deleted_advances_expenses', user?.orgId])
      setShowDeletedModal(false)
    }
  })

  const permanentDeleteMutation = useMutation({
    mutationFn: async (id) => {
      const itemRef = doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', id)
      const itemSnap = await getDoc(itemRef)
      const itemData = itemSnap.data()
      await deleteDoc(itemRef)

      if (itemData) {
        let linkedId = itemData.linkedAdvanceId || itemData.linkedExpenseId || itemData.deletedWithLinkedId
        if (!linkedId) {
          try {
            const qAdv = query(
              collection(db, 'organisations', user.orgId, 'deleted_advances_expenses'),
              where('linkedAdvanceId', '==', id)
            )
            const qExp = query(
              collection(db, 'organisations', user.orgId, 'deleted_advances_expenses'),
              where('linkedExpenseId', '==', id)
            )
            const qWith = query(
              collection(db, 'organisations', user.orgId, 'deleted_advances_expenses'),
              where('deletedWithLinkedId', '==', id)
            )
            const [snapAdv, snapExp, snapWith] = await Promise.all([getDocs(qAdv), getDocs(qExp), getDocs(qWith)])
            const foundDoc = snapAdv.docs[0] || snapExp.docs[0] || snapWith.docs[0]
            if (foundDoc) {
              linkedId = foundDoc.id
            }
          } catch (e) {
            // ignore
          }
        }

        if (linkedId) {
          try {
            await deleteDoc(doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', linkedId))
          } catch (e) {
            // ignore
          }
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['deleted_advances_expenses', user?.orgId])
    }
  })

  const handlePermanentDelete = async (id) => {
    if (!window.confirm('Are you sure you want to PERMANENTLY DELETE this record? This action cannot be undone.')) return
    try {
      await permanentDeleteMutation.mutateAsync(id)
      setSelectedDeletedEntryIds((current) => current.filter((entryId) => entryId !== id))
      alert('Record permanently deleted')
    } catch (err) {
      alert('Failed to delete')
    }
  }

  const toggleDeletedEntrySelection = (id) => {
    setSelectedDeletedEntryIds((current) => (
      current.includes(id) ? current.filter((entryId) => entryId !== id) : [...current, id]
    ))
  }

  const toggleAllDeletedEntrySelection = () => {
    setSelectedDeletedEntryIds((current) => (
      deletedEntries.length > 0 && deletedEntries.every((entry) => current.includes(entry.id))
        ? []
        : deletedEntries.map((entry) => entry.id)
    ))
  }

  const handleBulkPermanentDelete = async () => {
    const selectedIds = selectedDeletedEntryIds.filter((id) => deletedEntries.some((entry) => entry.id === id))
    if (!selectedIds.length || permanentDeleteMutation.isPending) return
    if (!window.confirm(`Permanently delete ${selectedIds.length} selected record${selectedIds.length === 1 ? '' : 's'}? This cannot be undone.`)) return
    try {
      const outcomes = await Promise.allSettled(selectedIds.map((id) => permanentDeleteMutation.mutateAsync(id)))
      const removedIds = selectedIds.filter((_, index) => outcomes[index].status === 'fulfilled')
      setSelectedDeletedEntryIds((current) => current.filter((id) => !removedIds.includes(id)))
      const failed = selectedIds.length - removedIds.length
      alert(failed ? `${removedIds.length} records permanently deleted; ${failed} could not be deleted.` : `${removedIds.length} records permanently deleted.`)
    } catch (error) {
      alert(error?.message || 'Unable to permanently delete the selected records.')
    }
  }

  // Add state for delete confirmation modal
  const [deletingItem, setDeletingItem] = useState(null)

  const confirmDelete = (item) => {
    if (item.paymentStatus === 'Paid' && (item.type === 'Advance' || item.type === 'Expense')) {
      // It's paid and has a mirrored advance, show custom prompt
      setDeletingItem(item)
    } else {
      // Standard delete
      if (window.confirm('Are you sure you want to delete this transaction?')) {
        executeDelete(item.id, false)
      }
    }
  }

  const executeDelete = async (id, keepAdvanceRecord) => {
    try {
      await deleteMutation.mutateAsync({ id, keepAdvanceRecord })
      alert('Transaction moved to "Recently Deleted" (available for 30 days)')
      setDeletingItem(null)
    } catch (err) {
      alert('Failed to delete')
    }
  }

  const handleDelete = (id) => {
    const item = entries.find(e => e.id === id)
    if (item) confirmDelete(item)
  }

  const handleDeferAdvance = async (adv) => {
    if (!adv?.id || !user?.orgId) return
    const curMonth = getAdvanceDeductionMonth(adv)
    const nextM = getNextMonth(curMonth)
    if (!window.confirm(`Defer this advance of ₹${Number(adv.amount).toLocaleString('en-IN')} to ${formatMonthLabel(nextM)} payroll?`)) return
    try {
      await updateDoc(doc(db, 'organisations', user.orgId, 'advances_expenses', adv.id), {
        deductionMonth: nextM,
        updatedAt: serverTimestamp()
      })
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      queryClient.invalidateQueries(['attendanceSummary', user?.orgId])
      alert(`Advance deferred to ${formatMonthLabel(nextM)} payroll`)
    } catch (e) {
      alert(`Error deferring advance: ${e.message}`)
    }
  }

  const handleConvertAdvanceToLoan = async () => {
    if (!convertingLoanAdvance || !loanConvertForm.emiAmount || !user?.orgId) return
    const emi = Number(loanConvertForm.emiAmount)
    if (isNaN(emi) || emi <= 0) return alert('Please enter a valid monthly EMI')
    setLoanConvertSubmitting(true)
    try {
      const empId = convertingLoanAdvance.employeeId
      const empName = convertingLoanAdvance.employeeName
      const totalAmt = Number(convertingLoanAdvance.amount)

      const loanPayload = {
        employeeId: empId,
        employeeName: empName,
        totalAmount: totalAmt,
        emiAmount: emi,
        remainingAmount: totalAmt,
        remarks: loanConvertForm.remarks || `Advance converted to loan - Txn #${convertingLoanAdvance.transactionNo || convertingLoanAdvance.id}`,
        status: 'Active',
        sourceAdvanceId: convertingLoanAdvance.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }
      const loanDoc = await addDoc(collection(db, 'organisations', user.orgId, 'loans'), loanPayload)

      await updateDoc(doc(db, 'organisations', user.orgId, 'advances_expenses', convertingLoanAdvance.id), {
        recoveryType: 'loan',
        deductFromPayroll: false,
        linkedLoanId: loanDoc.id,
        updatedAt: serverTimestamp()
      })

      queryClient.invalidateQueries(['loans', user?.orgId])
      queryClient.invalidateQueries(['advances_expenses', user?.orgId])
      queryClient.invalidateQueries(['attendanceSummary', user?.orgId])

      setConvertingLoanAdvance(null)
      setLoanConvertForm({ emiAmount: '', remarks: '' })
      alert('Advance successfully converted to active loan schedule!')
    } catch (e) {
      alert(`Error converting to loan: ${e.message}`)
    } finally {
      setLoanConvertSubmitting(false)
    }
  }

  const toggleReportEntrySelection = (id) => {
    setReportSelectedEntryIds((current) => current.includes(id) ? current.filter((entryId) => entryId !== id) : [...current, id])
  }

  const toggleReportSectionSelection = (items) => {
    const itemIds = items.map((item) => item.id)
    setReportSelectedEntryIds((current) => {
      const allSelected = itemIds.length > 0 && itemIds.every((id) => current.includes(id))
      return allSelected ? current.filter((id) => !itemIds.includes(id)) : [...new Set([...current, ...itemIds])]
    })
  }

  const handleBulkReportDelete = async (items) => {
    const selectedItems = items.filter((item) => !item.isTransferredAdvance && reportSelectedEntryIds.includes(item.id))
    if (!selectedItems.length || bulkDeletingReports) return
    const hasPaidItems = selectedItems.some((item) => item.paymentStatus === 'Paid')
    const paidNotice = hasPaidItems ? ' Paid entries will also revoke their linked advance records; delete those individually if you need to keep a linked advance.' : ''
    if (!window.confirm(`Move ${selectedItems.length} selected transaction${selectedItems.length === 1 ? '' : 's'} to Recently Deleted?${paidNotice}`)) return

    setBulkDeletingReports(true)
    try {
      const outcomes = await Promise.allSettled(selectedItems.map((item) => deleteMutation.mutateAsync({ id: item.id, keepAdvanceRecord: false })))
      const deletedIds = selectedItems.filter((_, index) => outcomes[index].status === 'fulfilled').map((item) => item.id)
      setReportSelectedEntryIds((current) => current.filter((id) => !deletedIds.includes(id)))
      const failed = outcomes.length - deletedIds.length
      alert(failed ? `${deletedIds.length} moved to Recently Deleted; ${failed} could not be deleted.` : `${deletedIds.length} transaction${deletedIds.length === 1 ? '' : 's'} moved to Recently Deleted.`)
    } catch (error) {
      alert(error?.message || 'Unable to delete the selected transactions.')
    } finally {
      setBulkDeletingReports(false)
    }
  }

  const handleRestore = async (id) => {
    if (!window.confirm('Are you sure you want to revoke this deletion? It will return to reports and re-link with employee data if it was paid.')) return
    try {
      await restoreMutation.mutateAsync(id)
      alert('Transaction restored successfully')
    } catch (err) {
      alert('Failed to restore')
    }
  }

  const advances = entries.filter(e => getAccountingEntryType(e) === 'Advance')
  const expenses = entries.filter(e => getAccountingEntryType(e) === 'Expense')
  const portalExpenses = portalMode
    ? expenses.filter((entry) => entry.employeeId === portalEmployeeId).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    : []

  const openPortalExpenseEdit = (entry) => {
    setPortalEditForm({
      id: entry.id,
      date: entry.date || '',
      category: entry.category || '',
      amount: String(entry.amount || ''),
      reason: entry.reason || '',
      remarks: entry.remarks || entry.mileageRemarks || '',
      project: entry.project || '',
    })
  }

  const handlePortalExpenseWithdraw = async (entry) => {
    if (!window.confirm(`Withdraw the pending ${entry.category || 'expense'} request for ${formatINR(entry.amount)}?`)) return
    try {
      await portalExpenseWithdrawMutation.mutateAsync(entry)
    } catch (error) {
      alert(error.message || 'Unable to withdraw this expense.')
    }
  }

  const summary = useMemo(() => {
    const adv = entries.filter((e) => getAccountingEntryType(e) === 'Advance')
    const exp = entries.filter((e) => getAccountingEntryType(e) === 'Expense')
    const statusKey = (e) => e.status || 'Pending'
    const roll = (list) => {
      const map = {}
      for (const e of list) {
        const k = statusKey(e)
        if (!map[k]) map[k] = { count: 0, sum: 0 }
        map[k].count += 1
        map[k].sum += effectiveAmount(e)
      }
      return map
    }
    const advSum = adv.reduce((s, e) => s + effectiveAmount(e), 0)
    const expSum = exp.reduce((s, e) => s + effectiveAmount(e), 0)
    const awaitingPay = entries.filter(
      (e) =>
        (e.mdApproval === 'Approved' || e.mdApproval === 'Partial') &&
        e.paymentStatus !== 'Paid'
    )
    const paid = entries.filter((e) => e.paymentStatus === 'Paid')

    // PHASE 3: Accrued Salary Reimbursements (Approved but Unpaid 'With Salary' items)
    const accrued = entries.filter(
      (e) => e.payoutMethod === 'With Salary' && e.status === 'Approved' && e.paymentStatus !== 'Paid'
    )
    const accruedSum = accrued.reduce((s, e) => s + effectiveAmount(e), 0)
    const accruedCount = accrued.length

    return {
      advSum,
      expSum,
      advCount: adv.length,
      expCount: exp.length,
      byStatus: roll(entries),
      awaitingPaymentSum: awaitingPay.reduce((s, e) => s + effectiveAmount(e), 0),
      awaitingPaymentCount: awaitingPay.length,
      paidSum: paid.reduce((s, e) => s + effectiveAmount(e), 0),
      paidCount: paid.length,
      accruedSum,
      accruedCount
    }
  }, [entries, getAccountingEntryType])

  const statementCutoffMonth = useMemo(() => {
    if (summaryPeriodMode === 'range') {
      return summaryFromDate ? summaryFromDate.slice(0, 7) : summaryMonth
    }
    return summaryMonth
  }, [summaryPeriodMode, summaryFromDate, summaryMonth])

  const periodDisplayLabel = useMemo(() => {
    if (summaryPeriodMode === 'range') {
      try {
        const fromStr = summaryFromDate ? format(parseISO(summaryFromDate), 'dd MMM yyyy') : ''
        const toStr = summaryToDate ? format(parseISO(summaryToDate), 'dd MMM yyyy') : ''
        if (fromStr && toStr) return `${fromStr} to ${toStr}`
        if (fromStr) return `from ${fromStr}`
        if (toStr) return `up to ${toStr}`
        return 'custom period'
      } catch {
        return `${summaryFromDate || 'Start'} to ${summaryToDate || 'End'}`
      }
    }
    try {
      return format(parseISO(`${summaryMonth}-01`), 'MMMM yyyy')
    } catch {
      return summaryMonth
    }
  }, [summaryPeriodMode, summaryMonth, summaryFromDate, summaryToDate])

  const summaryMonthDate = useMemo(() => {
    if (!summaryMonth) return new Date()
    try {
      const [y, m] = summaryMonth.split('-').map(Number)
      return new Date(y, (m || 1) - 1, 1)
    } catch {
      return new Date()
    }
  }, [summaryMonth])

  const monthlyStatement = useMemo(() => {
    const isRangeMode = summaryPeriodMode === 'range'
    const periodRows = entries
      .filter((entry) => {
        if (entry.status === 'Rejected') return false
        const entryDate = String(entry.date || '').trim()
        if (!entryDate) return false
        if (isRangeMode) {
          if (summaryFromDate && entryDate < summaryFromDate) return false
          if (summaryToDate && entryDate > summaryToDate) return false
          return true
        }
        return entryDate.startsWith(summaryMonth)
      })
      .map((entry) => {
        const details = resolveReportEntryDetails(entry, employees, entries)
        const effectiveId = details.effectiveEmployeeId || entry.employeeId
        const employee = employees.find((candidate) => candidate.id === effectiveId)
        return {
          ...entry,
          accountingType: getAccountingEntryType(entry),
          statementAmount: effectiveAmount(entry),
          statementEmployeeId: effectiveId,
          statementEmployeeName: details.displayEmployeeName || entry.employeeName || employee?.name || employee?.empCode || 'Unassigned employee',
          statementCategory: details.displayCategory || entry.category || 'Uncategorised'
        }
      })
      .sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')) || Number(right.createdAt?.seconds || 0) - Number(left.createdAt?.seconds || 0))

    const expenseRows = periodRows.filter(
      (entry) => entry.accountingType === 'Expense' && !isTransferPairGtoExpense(entry, entries)
    )
    const advanceRows = periodRows.filter((entry) => entry.accountingType === 'Advance')
    const categoryMap = new Map()
    expenseRows.forEach((entry) => {
      const category = entry.statementCategory || entry.category || 'Uncategorised'
      const current = categoryMap.get(category) || { category, count: 0, amount: 0, paid: 0, outstanding: 0 }
      current.count += 1
      current.amount += entry.statementAmount
      if (entry.paymentStatus === 'Paid') current.paid += entry.statementAmount
      else current.outstanding += entry.statementAmount
      categoryMap.set(category, current)
    })

    const categoryRows = [...categoryMap.values()].sort((left, right) => right.amount - left.amount || left.category.localeCompare(right.category))
    const expenseTotal = expenseRows.reduce((sum, entry) => sum + entry.statementAmount, 0)
    const advanceTotal = advanceRows.reduce((sum, entry) => sum + entry.statementAmount, 0)
    // Paid total includes transfer-pair GTO (cash left the books as settled vouchers)
    const paidTotal = periodRows.filter((entry) => entry.paymentStatus === 'Paid').reduce((sum, entry) => sum + entry.statementAmount, 0)
    const outstandingTotal = expenseRows.filter((entry) => entry.paymentStatus !== 'Paid').reduce((sum, entry) => sum + entry.statementAmount, 0)

    // Employee Summary for the period — includes transfer-pair GTO as Expense for the giver (Rahul)
    const employeeMap = new Map()
    periodRows.forEach((entry) => {
      const empId = entry.statementEmployeeId || entry.employeeId || entry.statementEmployeeName || 'unassigned'
      const empName = entry.statementEmployeeName || 'Unassigned employee'
      const current = employeeMap.get(empId) || {
        id: empId,
        name: empName,
        advance: 0,
        expense: 0,
        count: 0,
        deductedInPrevMonth: 0,
        deductedInPrevMonthTarget: null
      }
      if (entry.accountingType === 'Advance') {
        current.advance += entry.statementAmount
        current.count += 1
        if (entry.deductionMonth && String(entry.deductionMonth).trim() < statementCutoffMonth) {
          current.deductedInPrevMonth = (current.deductedInPrevMonth || 0) + entry.statementAmount
          current.deductedInPrevMonthTarget = String(entry.deductionMonth).trim()
        }
      } else if (entry.accountingType === 'Expense') {
        current.expense += entry.statementAmount
        current.count += 1
      }
      employeeMap.set(empId, current)
    })

    const employeeRows = [...employeeMap.values()]
      .map((row) => {
        const effectiveAdvance = Math.max(0, row.advance - (row.deductedInPrevMonth || 0))
        return {
          ...row,
          effectiveAdvance,
          net: effectiveAdvance - row.expense
        }
      })
      .sort((left, right) => (right.advance + right.expense) - (left.advance + left.expense) || left.name.localeCompare(right.name))

    return { periodRows, expenseRows, advanceRows, categoryRows, employeeRows, expenseTotal, advanceTotal, paidTotal, outstandingTotal }
  }, [employees, entries, summaryMonth, summaryPeriodMode, summaryFromDate, summaryToDate, statementCutoffMonth, getAccountingEntryType])

  const expenseCategoryChart = useMemo(() => {
    const chartRows = monthlyStatement.categoryRows.map((category) => ({
      category: category.category,
      amount: category.amount,
      vouchers: category.count,
    }))

    // Dynamic bar padding so 1, 2, or 3 categories don't produce excessively thick bars
    const count = chartRows.length
    const barPadding = count <= 1 ? 0.88 : count === 2 ? 0.78 : count === 3 ? 0.68 : count === 4 ? 0.58 : 0.45

    return defineChart({
      marks: [
        barY(chartRows, {
          id: 'expense-category-bars',
          x: 'category',
          y: 'amount',
          fill: '#e11d48',
          radius: 6,
        }),
      ],
      scales: {
        x: {
          scale: () => scaleBand().padding(barPadding),
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 10,
              format: (value) => String(value).length > 14 ? `${String(value).slice(0, 14)}…` : String(value),
            },
          },
        },
        y: {
          scale: scaleLinear,
          nice: true,
          grid: true,
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 8,
              format: (value) => formatINR(Number(value)),
            },
          },
        },
      },
      margin: { top: 12, right: 12, bottom: 50, left: 76 },
      tooltip,
      focus: 'group-x',
      svgAnimation: true,
    })
  }, [monthlyStatement.categoryRows])

  const filteredEmployeeRows = useMemo(() => {
    const rows = monthlyStatement.employeeRows || []
    if (!summaryEmployeeSearch.trim()) return rows
    const q = summaryEmployeeSearch.toLowerCase()
    return rows.filter((r) => r.name.toLowerCase().includes(q))
  }, [monthlyStatement.employeeRows, summaryEmployeeSearch])

  const employeeSummaryTotals = useMemo(() => {
    const rows = monthlyStatement.employeeRows || []
    const totalAdvance = rows.reduce((acc, r) => acc + r.advance, 0)
    const totalExpense = rows.reduce((acc, r) => acc + r.expense, 0)
    const totalDeductedInPrevMonth = rows.reduce((acc, r) => acc + (r.deductedInPrevMonth || 0), 0)
    const prevTargets = [...new Set(rows.map((r) => r.deductedInPrevMonthTarget).filter(Boolean))]
    const prevMonthName = prevTargets.length === 1
      ? (formatOnlyMonthName(prevTargets[0]) || 'prev')
      : prevTargets.length > 1
      ? prevTargets.map((m) => formatOnlyMonthName(m)).filter(Boolean).join(', ')
      : (formatOnlyMonthName(getPreviousMonth(statementCutoffMonth)) || 'prev')
    const effectiveTotalAdvance = Math.max(0, totalAdvance - totalDeductedInPrevMonth)
    const totalNet = effectiveTotalAdvance - totalExpense
    return { totalAdvance, totalExpense, totalNet, totalDeductedInPrevMonth, effectiveTotalAdvance, prevMonthName }
  }, [monthlyStatement.employeeRows, statementCutoffMonth])

  const advancesReceivedStatement = useMemo(() => {
    const periodRows = monthlyStatement.periodRows || []
    const empAdvanceMap = new Map()

    const getOrInit = (empId, empName) => {
      const cleanId = empId || empName || 'unassigned'
      const cleanName = empName || 'Unassigned employee'
      if (!empAdvanceMap.has(cleanId)) {
        empAdvanceMap.set(cleanId, {
          employeeId: cleanId,
          employeeName: cleanName,
          cashAdvance: 0,
          salaryAdvance: 0,
          gtoAdvance: 0,
          otherAdvance: 0,
          totalAdvance: 0,
          count: 0,
          vouchers: []
        })
      }
      return empAdvanceMap.get(cleanId)
    }

    periodRows.forEach((entry) => {
      const details = resolveReportEntryDetails(entry, employees, periodRows)
      const amt = Number(effectiveAmount(entry) || 0)
      if (amt <= 0) return

      if (entry.accountingType === 'Advance') {
        const targetEmpId = entry.statementEmployeeId || entry.employeeId
        const targetEmpName = entry.statementEmployeeName || entry.employeeName
        const target = getOrInit(targetEmpId, targetEmpName)
        
        target.count += 1
        target.totalAdvance += amt
        target.vouchers.push({
          id: entry.id,
          date: entry.date,
          transactionNo: entry.transactionNo,
          amount: amt,
          category: entry.statementCategory || entry.category || 'Advance',
          reason: entry.reason || entry.remarks || '',
          givenBy: details.displayGivenBy || null,
          isTransfer: !!details.isTransferAdvance
        })

        const catLower = String(entry.statementCategory || entry.category || '').toLowerCase()
        const isTransfer = !!details.isTransferAdvance || !!entry.linkedExpenseId || catLower.includes('given to others') || catLower.includes('transfer')
        
        if (isTransfer) {
          target.gtoAdvance += amt
        } else if (catLower.includes('salary advance') || catLower === 'salary') {
          target.salaryAdvance += amt
        } else if (catLower.includes('cash advance') || catLower === 'cash') {
          target.cashAdvance += amt
        } else {
          target.otherAdvance += amt
        }
      } else if (
        entry.accountingType === 'Expense' && 
        isGivenToOthersCategory(entry.category) &&
        !isTransferPairGtoExpense(entry, periodRows)
      ) {
        const recipientName = details.recipientName || entry.paidToName || entry.paidToCustomName
        const recipientId = details.effectiveEmployeeId !== entry.employeeId ? details.effectiveEmployeeId : (entry.paidTo || recipientName)
        if (recipientName || recipientId) {
          const target = getOrInit(recipientId, recipientName || 'Employee')
          target.count += 1
          target.totalAdvance += amt
          target.gtoAdvance += amt
          target.vouchers.push({
            id: entry.id,
            date: entry.date,
            transactionNo: entry.transactionNo,
            amount: amt,
            category: 'Given to Others (Transfer)',
            reason: entry.reason || entry.remarks || '',
            givenBy: entry.statementEmployeeName || entry.employeeName || 'Colleague',
            isTransfer: true
          })
        }
      }
    })

    const rows = [...empAdvanceMap.values()]
      .sort((a, b) => b.totalAdvance - a.totalAdvance || a.employeeName.localeCompare(b.employeeName))

    const totals = rows.reduce(
      (acc, r) => ({
        totalAdvance: acc.totalAdvance + r.totalAdvance,
        cashAdvance: acc.cashAdvance + r.cashAdvance,
        salaryAdvance: acc.salaryAdvance + r.salaryAdvance,
        gtoAdvance: acc.gtoAdvance + r.gtoAdvance,
        otherAdvance: acc.otherAdvance + r.otherAdvance,
        count: acc.count + r.count
      }),
      { totalAdvance: 0, cashAdvance: 0, salaryAdvance: 0, gtoAdvance: 0, otherAdvance: 0, count: 0 }
    )

    return { rows, totals }
  }, [monthlyStatement.periodRows, employees])

  const advanceTypeBreakdown = useMemo(() => {
    const { totals } = advancesReceivedStatement
    return [
      { type: 'Cash Advance', amount: totals.cashAdvance, color: '#059669' },
      { type: 'Salary Advance', amount: totals.salaryAdvance, color: '#2563eb' },
      { type: 'Given to Others', amount: totals.gtoAdvance, color: '#7c3aed' },
      { type: 'Other Advances', amount: totals.otherAdvance, color: '#ea580c' }
    ].filter(t => t.amount > 0 || totals.totalAdvance === 0)
  }, [advancesReceivedStatement])

  const advanceEmployeeChart = useMemo(() => {
    const chartRows = advancesReceivedStatement.rows.slice(0, 10).map((r) => ({
      name: r.employeeName,
      amount: r.totalAdvance,
      cash: r.cashAdvance,
      salary: r.salaryAdvance,
      gto: r.gtoAdvance,
      other: r.otherAdvance,
      vouchers: r.count
    }))

    const empCount = chartRows.length
    const empBarPadding = empCount <= 1 ? 0.88 : empCount === 2 ? 0.78 : empCount === 3 ? 0.68 : empCount === 4 ? 0.58 : 0.40

    return defineChart({
      marks: [
        barY(chartRows, {
          id: 'advance-employee-bars',
          x: 'name',
          y: 'amount',
          fill: '#059669',
          radius: 6,
        }),
      ],
      scales: {
        x: {
          scale: () => scaleBand().padding(empBarPadding),
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 10,
              format: (value) => String(value).length > 12 ? `${String(value).slice(0, 12)}…` : String(value),
            },
          },
        },
        y: {
          scale: scaleLinear,
          nice: true,
          grid: true,
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 8,
              format: (value) => formatINR(Number(value)),
            },
          },
        },
      },
      margin: { top: 12, right: 12, bottom: 50, left: 76 },
      tooltip,
      focus: 'group-x',
      svgAnimation: true,
    })
  }, [advancesReceivedStatement.rows])

  const advanceTypeChart = useMemo(() => {
    const chartRows = advanceTypeBreakdown.map((item) => ({
      type: item.type,
      amount: item.amount,
    }))

    const typeCount = chartRows.length
    const typeBarPadding = typeCount <= 1 ? 0.88 : typeCount === 2 ? 0.78 : typeCount === 3 ? 0.68 : typeCount === 4 ? 0.58 : 0.45

    return defineChart({
      marks: [
        barY(chartRows, {
          id: 'advance-type-bars',
          x: 'type',
          y: 'amount',
          fill: '#059669',
          radius: 6,
        }),
      ],
      scales: {
        x: {
          scale: () => scaleBand().padding(typeBarPadding),
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 10,
              format: (value) => String(value),
            },
          },
        },
        y: {
          scale: scaleLinear,
          nice: true,
          grid: true,
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 8,
              format: (value) => formatINR(Number(value)),
            },
          },
        },
      },
      margin: { top: 12, right: 12, bottom: 50, left: 76 },
      tooltip,
      focus: 'group-x',
      svgAnimation: true,
    })
  }, [advanceTypeBreakdown])

  const empSwitchTimerRef = useRef(null)
  useEffect(() => {
    return () => {
      if (empSwitchTimerRef.current) clearTimeout(empSwitchTimerRef.current)
    }
  }, [])

  const activeSummaryEmployee = useMemo(() => {
    if (!filteredEmployeeRows || filteredEmployeeRows.length === 0) return null
    if (selectedSummaryEmployeeId) {
      const found = filteredEmployeeRows.find((e) => e.id === selectedSummaryEmployeeId || e.name === selectedSummaryEmployeeId)
      if (found) return found
    }
    return filteredEmployeeRows[0]
  }, [filteredEmployeeRows, selectedSummaryEmployeeId])

  const handleSelectSummaryEmployee = useCallback((emp) => {
    if (!emp) return
    if (activeSummaryEmployee && (emp.id === activeSummaryEmployee.id || emp.name === activeSummaryEmployee.name)) return
    if (empSwitchTimerRef.current) clearTimeout(empSwitchTimerRef.current)
    setIsSwitchingSummaryEmp(true)
    setSelectedSummaryEmployeeId(emp.id || emp.name)
    empSwitchTimerRef.current = setTimeout(() => {
      setIsSwitchingSummaryEmp(false)
    }, 280)
  }, [activeSummaryEmployee])

  const selectedEmpAdvanceData = useMemo(() => {
    if (!activeSummaryEmployee) return null
    const rows = advancesReceivedStatement.rows || []
    return (
      rows.find(
        (r) =>
          r.employeeId === activeSummaryEmployee.id ||
          (r.employeeName &&
            activeSummaryEmployee.name &&
            r.employeeName.trim().toLowerCase() === activeSummaryEmployee.name.trim().toLowerCase())
      ) || null
    )
  }, [advancesReceivedStatement.rows, activeSummaryEmployee])

  const filteredSelectedEmpVouchers = useMemo(() => {
    const vouchers = selectedEmpAdvanceData?.vouchers || []
    if (!cashSummaryRightSearch.trim()) return vouchers
    const q = cashSummaryRightSearch.toLowerCase()
    return vouchers.filter(
      (v) =>
        (v.date && formatShortReportDate(v.date).toLowerCase().includes(q)) ||
        (v.givenBy && String(v.givenBy).toLowerCase().includes(q)) ||
        (v.category && String(v.category).toLowerCase().includes(q)) ||
        (v.reason && String(v.reason).toLowerCase().includes(q)) ||
        (v.transactionNo && String(v.transactionNo).toLowerCase().includes(q)) ||
        String(v.amount).includes(q)
    )
  }, [selectedEmpAdvanceData, cashSummaryRightSearch])

  const filteredAdvancesBreakdownRows = useMemo(() => {
    const rows = advancesReceivedStatement.rows || []
    if (!cashSummaryRightSearch.trim()) return rows
    const q = cashSummaryRightSearch.toLowerCase()
    return rows.filter((r) => r.employeeName.toLowerCase().includes(q))
  }, [advancesReceivedStatement.rows, cashSummaryRightSearch])

  const filteredCategoriesBreakdownRows = useMemo(() => {
    const rows = monthlyStatement.categoryRows || []
    if (!cashSummaryRightSearch.trim()) return rows
    const q = cashSummaryRightSearch.toLowerCase()
    return rows.filter((r) => r.category.toLowerCase().includes(q))
  }, [monthlyStatement.categoryRows, cashSummaryRightSearch])

  const filteredVoucherRegisterRows = useMemo(() => {
    const rows = monthlyStatement.periodRows || []
    if (!voucherRegisterSearch.trim()) return rows
    const q = voucherRegisterSearch.toLowerCase()
    return rows.filter((r) =>
      String(r.statementEmployeeName || '').toLowerCase().includes(q) ||
      String(r.category || '').toLowerCase().includes(q) ||
      String(r.transactionNo || '').toLowerCase().includes(q) ||
      String(r.reason || '').toLowerCase().includes(q)
    )
  }, [monthlyStatement.periodRows, voucherRegisterSearch])

  const handleMonthChange = (direction) => {
    const [year, month] = reportMonth.split('-').map(Number)
    const d = new Date(year, month - 1 + direction, 1)
    const newYear = d.getFullYear()
    const newMonth = String(d.getMonth() + 1).padStart(2, '0')
    setReportMonth(`${newYear}-${newMonth}`)
  }

  const applyReportFilters = () => {
    // This is now handled by useEffect auto-apply, but kept for manual refresh
    setReportApplied(true)
  }

  const clearAllFilters = () => {
    const today = new Date().toISOString().split('T')[0]
    const firstDayOfMonth = new Date().toISOString().slice(0, 8) + '01'
    
    setReportFromDate(firstDayOfMonth)
    setReportToDate(today)
    setReportSelectedEmployees([])
    setReportFilterCategories([])
    setReportFilterRemarks('')
    setReportFilterTxn('')
    setReportFilterType('All')
    setReportFilterPayout('All')
    setReportFilterProject('')
    setReportFilterMedical('All')
    setReportMonth(new Date().toISOString().slice(0, 7))
  }

  const advForReport = useMemo(() => {
    return filteredEntries.filter((entry) => {
      if (getAccountingEntryType(entry) !== 'Advance') return false
      const details = resolveReportEntryDetails(entry, employees, entries)
      const empId = details.effectiveEmployeeId || entry.employeeId
      return reportSelectedEmployees.length === 0 || reportSelectedEmployees.includes(empId)
    })
  }, [filteredEntries, reportSelectedEmployees, employees, entries])

  const expForReport = useMemo(() => {
    return filteredEntries.filter((entry) => {
      if (getAccountingEntryType(entry) !== 'Expense') return false
      const details = resolveReportEntryDetails(entry, employees, entries)
      const empId = details.effectiveEmployeeId || entry.employeeId
      return reportSelectedEmployees.length === 0 || reportSelectedEmployees.includes(empId)
    })
  }, [filteredEntries, reportSelectedEmployees, employees, entries])
  const reportAdvanceRows = reportApplied ? advForReport : advances
  const reportExpenseRows = reportApplied ? expForReport : expenses
  const reportUnifiedRows = useMemo(() => {
    const list = reportApplied
      ? filteredEntries.filter((entry) => {
          const details = resolveReportEntryDetails(entry, employees, entries)
          const empId = details.effectiveEmployeeId || entry.employeeId
          return reportSelectedEmployees.length === 0 || reportSelectedEmployees.includes(empId)
        })
      : entries
    return [...list].sort((a, b) => {
      const dateDiff = (b.date || '').localeCompare(a.date || '')
      if (dateDiff !== 0) return dateDiff
      const aType = getAccountingEntryType(a) === 'Advance' ? 0 : 1
      const bType = getAccountingEntryType(b) === 'Advance' ? 0 : 1
      if (aType !== bType) return aType - bType
      const aTime = a.createdAt?.seconds || 0
      const bTime = b.createdAt?.seconds || 0
      if (bTime !== aTime) return bTime - aTime
      return (b.id || '').localeCompare(a.id || '')
    })
  }, [reportApplied, filteredEntries, entries, reportSelectedEmployees, employees])

  const isCrossEmployeeTransferEntry = useCallback((entry) => {
    if (!entry) return false
    // Company bank / petty cash advances are company disbursements, not employee-to-employee transfers
    if (entry.paymentSource === 'company_account' || entry.isCompanyAccountAdvance || entry.paidFromAccount) {
      return false
    }
    if (getAccountingEntryType(entry) === 'Expense') {
      return isTransferPairGtoExpense(entry, entries)
    }
    // Advance side of a cross-employee transfer pair
    if (entry.isTransferredAdvance || entry.linkedExpenseId) return true
    if (entry.id && entries.some((e) => e.linkedAdvanceId === entry.id)) return true

    // Legacy paired advance: matched by a transfer-pair GTO expense on the same date & amount
    const amt = effectiveAmount(entry)
    return entries.some((e) => {
      if (getAccountingEntryType(e) !== 'Expense') return false
      if (!isTransferPairGtoExpense(e, entries)) return false
      if (e.date !== entry.date) return false
      if (Math.abs(effectiveAmount(e) - amt) >= 0.01) return false
      if (e.employeeId === entry.employeeId) return false
      if (e.paidTo && entry.employeeId && e.paidTo === entry.employeeId) return true
      const bracket = String(e.category || '').match(/\[(.*?)\]/)
      const targetName = String(
        e.paidToName || e.paidToCustomName || e.transferredToName || (bracket ? bracket[1] : '')
      ).toLowerCase().trim()
      return Boolean(targetName && entry.employeeName && targetName === String(entry.employeeName).toLowerCase().trim())
    })
  }, [entries])

  const reportRegisterTotals = useMemo(() => {
    const isAllEmployeesView = reportSelectedEmployees.length === 0
    let grossAdvance = 0
    let transferAdvance = 0
    let grossExpense = 0
    let transferExpense = 0
    reportUnifiedRows.forEach((entry) => {
      const amt = effectiveAmount(entry)
      const isTransfer = isCrossEmployeeTransferEntry(entry)
      if (getAccountingEntryType(entry) === 'Advance') {
        grossAdvance += amt
        if (isTransfer) transferAdvance += amt
      } else {
        grossExpense += amt
        if (isTransfer) transferExpense += amt
      }
    })
    const netAdvance = grossAdvance - transferAdvance
    const netExpense = grossExpense - transferExpense
    const displayAdvance = isAllEmployeesView ? netAdvance : grossAdvance
    const displayExpense = isAllEmployeesView ? netExpense : grossExpense
    return {
      isAllEmployeesView,
      grossAdvance,
      transferAdvance,
      netAdvance,
      grossExpense,
      transferExpense,
      netExpense,
      displayAdvance,
      displayExpense,
      cashInHand: displayAdvance - displayExpense
    }
  }, [reportUnifiedRows, reportSelectedEmployees, isCrossEmployeeTransferEntry])

  const reportDateGroups = useMemo(() => {
    const groups = []
    const groupMap = new Map()
    reportUnifiedRows.forEach((entry) => {
      const dateKey = String(entry.date || '').slice(0, 10) || 'Undated'
      let group = groupMap.get(dateKey)
      if (!group) {
        let shortLabel = dateKey
        let fullLabel = dateKey
        if (dateKey !== 'Undated') {
          try {
            const parsed = parseISO(dateKey)
            if (!isNaN(parsed.getTime())) {
              shortLabel = format(parsed, 'dd MMM')
              fullLabel = format(parsed, 'dd MMM yyyy')
            }
          } catch {
            // keep raw dateKey fallback
          }
        }
        group = {
          dateKey,
          shortLabel,
          fullLabel,
          advanceTotal: 0,
          transferAdvanceTotal: 0,
          netAdvanceTotal: 0,
          expenseTotal: 0,
          transferExpenseTotal: 0,
          netExpenseTotal: 0,
          items: []
        }
        groupMap.set(dateKey, group)
        groups.push(group)
      }
      const amt = effectiveAmount(entry)
      const isTransfer = isCrossEmployeeTransferEntry(entry)
      if (getAccountingEntryType(entry) === 'Advance') {
        group.advanceTotal += amt
        if (isTransfer) group.transferAdvanceTotal += amt
        else group.netAdvanceTotal += amt
      } else {
        group.expenseTotal += amt
        if (isTransfer) group.transferExpenseTotal += amt
        else group.netExpenseTotal += amt
      }
      group.items.push(entry)
    })
    return groups
  }, [reportUnifiedRows, isCrossEmployeeTransferEntry])

  const getRecipientRoute = useCallback((entry, details = null) => {
    if (!entry) return null
    const resolved = details || resolveReportEntryDetails(entry, employees, entries)
    const rawCat = String(resolved?.displayCategory || entry.category || entry.type || '')
    const cleanCat = rawCat.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
    const bracketMatch = String(entry.category || '').match(/\[(.*?)\]/)
    const bracketName = bracketMatch ? bracketMatch[1].trim() : null
    const empLookup = entry.paidTo ? employees.find(e => e.id === entry.paidTo)?.name : null

    const recipientName =
      resolved?.recipientName ||
      entry.paidToName ||
      entry.paidToCustomName ||
      entry.subcontractorName ||
      entry.transferredToName ||
      empLookup ||
      bracketName ||
      null

    if (!recipientName) return null

    const fromName =
      resolved?.displayEmployeeName ||
      entry.givenByEmployeeName ||
      entry.employeeName ||
      '—'

    const isPayableCat =
      isGivenToOthersCategory(cleanCat) ||
      isSubcontractorCategory(cleanCat) ||
      isCategoryPayableToOthers(cleanCat)

    const isDifferentRecipient =
      String(recipientName).toLowerCase().trim() !== String(fromName).toLowerCase().trim()

    if (!isPayableCat && !isDifferentRecipient) return null
    return { fromName, toName: recipientName }
  }, [employees, entries, isCategoryPayableToOthers])

  const calendarMonthPrefix = useMemo(() => {
    const d = calendarDisplayMonth instanceof Date && !isNaN(calendarDisplayMonth.getTime())
      ? calendarDisplayMonth
      : new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  }, [calendarDisplayMonth])

  const calendarMonthEntries = useMemo(() => {
    return entries.filter((e) => {
      if (!e?.date || !e.date.startsWith(calendarMonthPrefix)) return false
      const details = resolveReportEntryDetails(e, employees, entries)
      const effectiveEmpId = details.effectiveEmployeeId || e.employeeId
      const matchesEmployee = reportSelectedEmployees.length === 0 ||
        reportSelectedEmployees.includes(effectiveEmpId)
      const matchesCategory = matchesAnyCategory(e, reportFilterCategories, entries, employees)
      const matchesRemarks = !reportFilterRemarks ||
        (e.remarks && e.remarks.toLowerCase().includes(reportFilterRemarks.toLowerCase()))
      const matchesTxn = !reportFilterTxn ||
        (e.transactionNo && e.transactionNo.toLowerCase().includes(reportFilterTxn.toLowerCase()))
      const matchesType = reportFilterType === 'All' || getAccountingEntryType(e) === reportFilterType
      const matchesPayout = reportFilterPayout === 'All' || e.payoutMethod === reportFilterPayout
      const matchesProject = !reportFilterProject ||
        (e.project && e.project.toLowerCase().includes(reportFilterProject.toLowerCase()))
      let matchesMedical = true
      if (reportFilterMedical === 'Medical') {
        matchesMedical = isMedicalClaim(e)
      } else if (reportFilterMedical === 'Deductible') {
        matchesMedical = isMedicalClaim(e) && isMedicalDeductible(e)
      } else if (reportFilterMedical === 'Non-Deductible') {
        matchesMedical = isMedicalClaim(e) && !isMedicalDeductible(e)
      }
      return matchesEmployee && matchesCategory && matchesRemarks && matchesTxn && matchesType && matchesPayout && matchesProject && matchesMedical
    })
  }, [entries, employees, calendarMonthPrefix, reportSelectedEmployees, reportFilterCategories, reportFilterRemarks, reportFilterTxn, reportFilterType, reportFilterPayout, reportFilterProject, reportFilterMedical])

  const calendarDailyStats = useMemo(() => {
    const byDate = new Map()
    calendarMonthEntries.forEach((entry) => {
      const key = entry.date
      if (!key) return
      if (!byDate.has(key)) {
        byDate.set(key, {
          expenseTotal: 0,
          advanceTotal: 0,
          expenseCount: 0,
          advanceCount: 0,
          entries: []
        })
      }
      const bucket = byDate.get(key)
      const amt = effectiveAmount(entry)
      const isAdvance = getAccountingEntryType(entry) === 'Advance'
      if (isAdvance) {
        bucket.advanceTotal += amt
        bucket.advanceCount += 1
      } else {
        bucket.expenseTotal += amt
        bucket.expenseCount += 1
      }
      bucket.entries.push(entry)
    })
    return byDate
  }, [calendarMonthEntries])

  const calendarMonthSummary = useMemo(() => {
    const isAllEmployeesView = reportSelectedEmployees.length === 0
    let expenseTotal = 0
    let transferExpenseTotal = 0
    let advanceTotal = 0
    let transferAdvanceTotal = 0
    let expenseDays = 0
    calendarDailyStats.forEach((stat) => {
      let dayNetExpense = 0
      stat.entries.forEach((entry) => {
        const amt = effectiveAmount(entry)
        const isTransfer = isCrossEmployeeTransferEntry(entry)
        if (getAccountingEntryType(entry) === 'Advance') {
          if (isTransfer) transferAdvanceTotal += amt
          if (!isAllEmployeesView || !isTransfer) advanceTotal += amt
        } else {
          if (isTransfer) transferExpenseTotal += amt
          if (!isAllEmployeesView || !isTransfer) {
            expenseTotal += amt
            dayNetExpense += amt
          }
        }
      })
      if (dayNetExpense > 0) expenseDays += 1
    })
    return {
      isAllEmployeesView,
      expenseTotal,
      transferExpenseTotal,
      advanceTotal,
      transferAdvanceTotal,
      expenseDays,
      totalRecords: calendarMonthEntries.length
    }
  }, [calendarDailyStats, calendarMonthEntries.length, reportSelectedEmployees, isCrossEmployeeTransferEntry])

  const selectedCalendarDateKey = useMemo(() => {
    const d = calendarSelectedDate instanceof Date && !isNaN(calendarSelectedDate.getTime())
      ? calendarSelectedDate
      : new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }, [calendarSelectedDate])

  const selectedDayBreakdown = useMemo(() => {
    const dayStat = calendarDailyStats.get(selectedCalendarDateKey)
    const rawDayEntries = dayStat?.entries || []
    const visibleDayEntries = rawDayEntries.filter((entry) => {
      if (calendarSideTypeFilter === 'All') return true
      return getAccountingEntryType(entry) === calendarSideTypeFilter
    })

    const categoryMap = new Map()
    const employeeMap = new Map()

    visibleDayEntries.forEach((entry) => {
      const details = resolveReportEntryDetails(entry, employees, entries)
      const isAdvance = getAccountingEntryType(entry) === 'Advance'
      const amt = effectiveAmount(entry)
      const catName = details.displayCategory || entry.category || entry.type || 'Uncategorized'
      const empId = details.effectiveEmployeeId || entry.employeeId || 'unassigned'
      const empName = details.displayEmployeeName || entry.employeeName || 'General / Unassigned'
      const route = !isAdvance ? getRecipientRoute(entry, details) : null

      if (!categoryMap.has(catName)) {
        categoryMap.set(catName, { name: catName, expenseTotal: 0, advanceTotal: 0, total: 0, count: 0, items: [] })
      }
      const catRow = categoryMap.get(catName)
      if (isAdvance) catRow.advanceTotal += amt
      else catRow.expenseTotal += amt
      catRow.total += amt
      catRow.count += 1
      catRow.items.push({ entry, details, isAdvance, amt, empName, catName, route })

      if (!employeeMap.has(empId)) {
        employeeMap.set(empId, { id: empId, name: empName, expenseTotal: 0, advanceTotal: 0, total: 0, count: 0, categories: new Set(), items: [] })
      }
      const empRow = employeeMap.get(empId)
      if (isAdvance) empRow.advanceTotal += amt
      else empRow.expenseTotal += amt
      empRow.total += amt
      empRow.count += 1
      empRow.categories.add(catName)
      empRow.items.push({ entry, details, isAdvance, amt, empName, catName, route })
    })

    const byCategory = Array.from(categoryMap.values()).sort((a, b) => b.total - a.total)
    const byEmployee = Array.from(employeeMap.values())
      .map((e) => ({ ...e, categories: Array.from(e.categories) }))
      .sort((a, b) => b.total - a.total)
    const filteredTotal = visibleDayEntries.reduce((sum, entry) => sum + effectiveAmount(entry), 0)

    return {
      expenseTotal: dayStat?.expenseTotal || 0,
      advanceTotal: dayStat?.advanceTotal || 0,
      expenseCount: dayStat?.expenseCount || 0,
      advanceCount: dayStat?.advanceCount || 0,
      allCount: rawDayEntries.length,
      filteredTotal,
      entries: visibleDayEntries,
      byCategory,
      byEmployee
    }
  }, [calendarDailyStats, selectedCalendarDateKey, calendarSideTypeFilter, employees, entries, getRecipientRoute])

  const visibleReportEntries = reportUnifiedRows
  const selectableReportEntries = visibleReportEntries.filter((entry) => !entry.isTransferredAdvance)
  const selectedVisibleReportCount = selectableReportEntries.filter((entry) => reportSelectedEntryIds.includes(entry.id)).length

  const medicalAuditRows = useMemo(() => {
    return reportUnifiedRows.filter(isMedicalClaim)
  }, [reportUnifiedRows])

  const medicalKpiMetrics = useMemo(() => {
    const activeClaims = medicalAuditRows.filter((r) => r.status !== 'Rejected')
    const totalAmount = activeClaims.reduce((sum, r) => sum + effectiveAmount(r), 0)
    const deductibleAmount = activeClaims
      .filter(isMedicalDeductible)
      .reduce((sum, r) => sum + effectiveAmount(r), 0)
    const nonDeductibleAmount = activeClaims
      .filter((r) => !isMedicalDeductible(r))
      .reduce((sum, r) => sum + effectiveAmount(r), 0)
    const claimantIds = new Set(
      activeClaims
        .map((r) => r.employeeId || employees?.find((emp) => emp.name === (r.employeeName || r.employee))?.id)
        .filter(Boolean)
    )
    return {
      totalAmount,
      deductibleAmount,
      nonDeductibleAmount,
      claimantsCount: claimantIds.size,
      totalCount: activeClaims.length
    }
  }, [medicalAuditRows, employees])

  const medicalQuotaList = useMemo(() => {
    const currentMonth = reportMonth || new Date().toISOString().slice(0, 7)
    const policy = orgSettings?.medicalEligibility || DEFAULT_MEDICAL_ELIGIBILITY
    const summary = calculateMedicalQuotaSummary(entries, employees || [], currentMonth, policy)

    if (!medicalQuotaSearch?.trim()) {
      return summary
    }
    const q = medicalQuotaSearch.trim().toLowerCase()
    return summary.filter((item) => {
      const name = String(item.employee?.name || '').toLowerCase()
      const code = String(item.employee?.employeeId || item.employee?.id || '').toLowerCase()
      const dept = String(item.employee?.department || '').toLowerCase()
      return name.includes(q) || code.includes(q) || dept.includes(q)
    })
  }, [entries, employees, reportMonth, orgSettings, medicalQuotaSearch])

  const handleScreenshot = async () => {
    const button = document.querySelector('button[title="Take Screenshot"]')
    try {
      if (!reportsContainerRef.current) {
        alert('No content to capture')
        return
      }
      
      // Show loading indicator
      if (button) {
        button.innerHTML = '<span class="animate-spin">⟳</span> Capturing...'
        button.disabled = true
      }
      
      // Dynamically load html2canvas-pro to avoid initial module graph conflicts
      const { default: html2canvas } = await import('html2canvas-pro')
      
      // Capture the reports container
      const canvas = await html2canvas(reportsContainerRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        allowTaint: true,
        logging: false,
        foreignObjectRendering: false,
        removeContainer: true
      })
      
      // Check if canvas was created
      if (!canvas) {
        throw new Error('Canvas creation failed')
      }
      
      // Convert to PNG and download
      const dataUrl = canvas.toDataURL('image/png')
      if (!dataUrl || dataUrl === 'data:,') {
        throw new Error('Canvas toDataURL failed')
      }
      
      const link = document.createElement('a')
      const timestamp = new Date().toISOString().slice(0, 10)
      link.download = `Adv_Exp_Reports_${timestamp}.png`
      link.href = dataUrl
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (err) {
      console.error('Screenshot Error:', err)
      console.error('Error details:', err.message)
      console.error('Error stack:', err.stack)
      alert(`Failed to capture screenshot: ${err.message || 'Unknown error'}. Please check console for details.`)
    } finally {
      // Reset button
      if (button) {
        button.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-camera"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg> Screenshot'
        button.disabled = false
      }
    }
  }


  const exportPDF = async () => {
    try {
      if (!filteredEntries || filteredEntries.length === 0) {
        alert('No data to export. Please apply filters first.')
        return
      }

      // Helper function to fetch base64 logo
      const getBase64FromUrl = async (url) => {
        try {
          const response = await fetch(url)
          const blob = await response.blob()
          return new Promise((resolve) => {
            const reader = new FileReader()
            reader.onloadend = () => resolve(reader.result)
            reader.onerror = () => resolve(null)
            reader.readAsDataURL(blob)
          })
        } catch {
          return null
        }
      }

      // Initialize Portrait A4 Document
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      })
      const currencyFont = await registerPdfCurrencyFont(doc)

      const pageWidth = doc.internal.pageSize.width || 210
      const pageHeight = doc.internal.pageSize.height || 297
      const margin = 14
      const contentWidth = pageWidth - margin * 2 // 182mm

      // Fetch org logo if available
      let logoData = null
      if (orgSettings?.logoURL) {
        logoData = await getBase64FromUrl(orgSettings.logoURL)
      }

      let startY = 14

      // Header Section with Logo and Enterprise Title
      const orgTitleName = orgSettings?.displayName || orgSettings?.name || user?.orgName || 'HRFlow Enterprise'
      
      if (logoData) {
        try {
          doc.addImage(logoData, 'PNG', margin, startY, 20, 12)
          doc.setFontSize(14)
          doc.setFont('helvetica', 'bold')
          doc.setTextColor(15, 23, 42) // Slate 900
          doc.text(orgTitleName, margin + 24, startY + 5)
          
          doc.setFontSize(9)
          doc.setFont('helvetica', 'bold')
          doc.setTextColor(100, 116, 139) // Slate 500
          doc.text('ADVANCES & EXPENSES FINANCIAL REPORT', margin + 24, startY + 10)
        } catch {
          doc.setFontSize(15)
          doc.setFont('helvetica', 'bold')
          doc.setTextColor(15, 23, 42)
          doc.text(orgTitleName, margin, startY + 5)
          
          doc.setFontSize(9)
          doc.setFont('helvetica', 'bold')
          doc.setTextColor(100, 116, 139)
          doc.text('ADVANCES & EXPENSES FINANCIAL REPORT', margin, startY + 10)
        }
      } else {
        doc.setFontSize(15)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(15, 23, 42)
        doc.text(orgTitleName, margin, startY + 5)
        
        doc.setFontSize(9)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(100, 116, 139)
        doc.text('ADVANCES & EXPENSES FINANCIAL REPORT', margin, startY + 10)
      }

      // Generated timestamp on top-right
      const nowStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      doc.setFontSize(8)
      doc.setFont('helvetica', 'normal')
      doc.setTextColor(100, 116, 139)
      doc.text(`Generated: ${nowStr}`, pageWidth - margin, startY + 5, { align: 'right' })

      startY += 16

      // Divider Line
      doc.setDrawColor(226, 232, 240)
      doc.setLineWidth(0.4)
      doc.line(margin, startY, pageWidth - margin, startY)

      startY += 5

      // Report Period Subtitle & Filters Summary
      let periodStr = 'Period: All Time'
      if (reportFromDate && reportToDate) {
        const from = new Date(reportFromDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        const to = new Date(reportToDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        periodStr = `Period: ${from} — ${to}`
      } else if (reportFromDate) {
        const from = new Date(reportFromDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        periodStr = `Period: From ${from}`
      } else if (reportToDate) {
        const to = new Date(reportToDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        periodStr = `Period: To ${to}`
      }

      const activeFilters = []
      if (reportSelectedEmployees.length > 0) activeFilters.push(`${reportSelectedEmployees.length} Employee(s)`)
      if (reportFilterCategories.length > 0) {
        activeFilters.push(`Category: ${reportFilterCategories.join(', ')}`)
      }
      if (reportFilterRemarks) activeFilters.push(`Remarks: "${reportFilterRemarks}"`)
      if (reportFilterType !== 'All') activeFilters.push(`Type: ${reportFilterType}`)
      if (reportFilterPayout !== 'All') activeFilters.push(`Payout: ${reportFilterPayout}`)

      doc.setFontSize(8.5)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(30, 41, 59)
      doc.text(periodStr, margin, startY)

      if (activeFilters.length > 0) {
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(100, 116, 139)
        doc.text(`Active Filters: ${activeFilters.join(' | ')}`, margin, startY + 4)
        startY += 8
      } else {
        startY += 5
      }

      // KPI Summary Cards
      const dataToUseAdv = advForReport || []
      const dataToUseExp = expForReport || []

      const totalAdvSum = dataToUseAdv.reduce((sum, a) => sum + effectiveAmount(a), 0)
      const totalExpSum = dataToUseExp.reduce((sum, e) => sum + effectiveAmount(e), 0)
      const cashInHand = totalAdvSum - totalExpSum

      const formatCurrency = (num) => `₹ ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num)}`
      const neutralSurface = [238, 237, 236] // #EEEDEC
      const neutralBorder = [211, 210, 208]

      const cardW = (contentWidth - 8) / 3 // ~58mm each
      const cardH = 11

      // Neutral KPI surfaces keep printed statements legible without colour blocks.
      doc.setFillColor(...neutralSurface)
      doc.setDrawColor(...neutralBorder)
      doc.roundedRect(margin, startY, cardW, cardH, 1, 1, 'FD')
      doc.setFontSize(7)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(51, 65, 85)
      doc.text('TOTAL ADVANCES', margin + 3, startY + 3.8)
      doc.setFontSize(9)
      doc.setFont(currencyFont, 'normal')
      doc.setTextColor(15, 23, 42)
      doc.text(formatCurrency(totalAdvSum), margin + 3, startY + 8.8)

      doc.setFillColor(...neutralSurface)
      doc.setDrawColor(...neutralBorder)
      doc.roundedRect(margin + cardW + 4, startY, cardW, cardH, 1, 1, 'FD')
      doc.setFontSize(7)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(51, 65, 85)
      doc.text('TOTAL EXPENSES', margin + cardW + 7, startY + 3.8)
      doc.setFontSize(9)
      doc.setFont(currencyFont, 'normal')
      doc.setTextColor(15, 23, 42)
      doc.text(formatCurrency(totalExpSum), margin + cardW + 7, startY + 8.8)

      doc.setFillColor(...neutralSurface)
      doc.setDrawColor(...neutralBorder)
      doc.roundedRect(margin + (cardW + 4) * 2, startY, cardW, cardH, 1, 1, 'FD')
      doc.setFontSize(7)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(51, 65, 85)
      doc.text('CASH IN HAND', margin + (cardW + 4) * 2 + 3, startY + 3.8)
      doc.setFontSize(9)
      doc.setFont(currencyFont, 'normal')
      doc.setTextColor(15, 23, 42)
      doc.text(formatCurrency(cashInHand), margin + (cardW + 4) * 2 + 3, startY + 8.8)

      startY += cardH + 6

      // Date formatter
      const formatDateSafe = (dateStr) => {
        try {
          if (!dateStr) return '—'
          const date = new Date(dateStr)
          if (isNaN(date.getTime())) return '—'
          return date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' })
        } catch {
          return '—'
        }
      }

      // Advances Table
      if (dataToUseAdv.length > 0) {
        doc.setFontSize(9.5)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(30, 41, 59)
        doc.text(`Advances (${dataToUseAdv.length} records)`, margin, startY)
        startY += 3

        const advBody = dataToUseAdv.map(a => {
          const details = resolveReportEntryDetails(a, employees, entries)
          let categoryDisplay = details.displayCategory || a.category || a.type || '—'
          if (details.displayGivenBy) {
            categoryDisplay += `\n(Given by ${details.displayGivenBy})`
          }
          if (isMedicalClaim(a)) {
            categoryDisplay += `\n[Medical: ${isMedicalDeductible(a) ? 'Deductible' : 'Grant'}]`
          }
          return [
            formatDateSafe(a.date),
            details.displayEmployeeName || a.employeeName || '—',
            categoryDisplay,
            (details.displayRemarks || a.remarks || a.reason || '—').toString(),
            formatCurrency(effectiveAmount(a)),
            a.status || 'Approved'
          ]
        })

        autoTable(doc, {
          startY: startY,
          margin: { left: margin, right: margin },
          head: [['Date', 'Name', 'Category Type', 'Remarks', 'Amount', 'Status']],
          body: advBody,
          theme: 'grid',
          styles: { 
            font: 'helvetica',
            fontSize: 7.5, 
            cellPadding: 2,
            textColor: [51, 65, 85],
            valign: 'middle',
            lineWidth: 0.15,
            borderColor: [226, 232, 240]
          },
          headStyles: { 
            fillColor: neutralSurface,
            textColor: [51, 65, 85],
            fontSize: 8,
            fontStyle: 'bold',
            halign: 'left'
          },
          alternateRowStyles: {
            fillColor: neutralSurface
          },
          columnStyles: {
            0: { cellWidth: 18 },
            1: { cellWidth: 42 }, // Equal width
            2: { cellWidth: 42 }, // Equal width
            3: { cellWidth: 42 }, // Equal width
            4: { cellWidth: 22, halign: 'right', font: currencyFont, fontStyle: 'normal' },
            5: { cellWidth: 16, halign: 'center', overflow: 'linebreak' }
          }
        })

        startY = (doc.lastAutoTable?.finalY || startY) + 8
      }

      // Expenses Table
      if (dataToUseExp.length > 0) {
        if (startY > pageHeight - 40) {
          doc.addPage()
          startY = 14
        }

        doc.setFontSize(9.5)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(30, 41, 59)
        doc.text(`Expenses (${dataToUseExp.length} records)`, margin, startY)
        startY += 3

        const expBody = dataToUseExp.map(e => {
          const details = resolveReportEntryDetails(e, employees, entries)
          let categoryDisplay = details.displayCategory || e.category || e.type || '—'
          const recipientName = e.paidToName || e.paidToCustomName || details.recipientName
          const isGivenToOthers = (e.category && e.category.toLowerCase().includes('given to others')) || (recipientName && recipientName !== (details.displayEmployeeName || e.employeeName))
          if (isGivenToOthers && recipientName) {
            categoryDisplay += `\n(${details.displayEmployeeName || e.employeeName} -> ${recipientName})`
          }
          if (isMedicalClaim(e)) {
            const benName = details.beneficiaryName || e.beneficiaryEmployeeName
            const forStr = benName && benName.toLowerCase().trim() !== String(details.displayEmployeeName || e.employeeName || '').toLowerCase().trim() ? ` For: ${benName}` : ''
            categoryDisplay += `\n[Medical: ${isMedicalDeductible(e) ? 'Deductible' : 'Grant'}${forStr}]`
          }

          return [
            formatDateSafe(e.date),
            details.displayEmployeeName || e.employeeName || '—',
            categoryDisplay,
            (details.displayRemarks || e.remarks || e.reason || '—').toString(),
            formatCurrency(effectiveAmount(e)),
            e.status || 'Approved'
          ]
        })

        autoTable(doc, {
          startY: startY,
          margin: { left: margin, right: margin },
          head: [['Date', 'Name', 'Category Type', 'Remarks', 'Amount', 'Status']],
          body: expBody,
          theme: 'grid',
          styles: { 
            font: 'helvetica',
            fontSize: 7.5, 
            cellPadding: 2,
            textColor: [51, 65, 85],
            valign: 'middle',
            lineWidth: 0.15,
            borderColor: [226, 232, 240]
          },
          headStyles: { 
            fillColor: neutralSurface,
            textColor: [51, 65, 85],
            fontSize: 8,
            fontStyle: 'bold',
            halign: 'left'
          },
          alternateRowStyles: {
            fillColor: neutralSurface
          },
          columnStyles: {
            0: { cellWidth: 18 },
            1: { cellWidth: 42 }, // Equal width
            2: { cellWidth: 42 }, // Equal width
            3: { cellWidth: 42 }, // Equal width
            4: { cellWidth: 22, halign: 'right', font: currencyFont, fontStyle: 'normal' },
            5: { cellWidth: 16, halign: 'center', overflow: 'linebreak' }
          }
        })
      }

      // Page numbers & Footer on every page
      const totalPages = doc.internal.getNumberOfPages()
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i)
        doc.setFontSize(7.5)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(148, 163, 184)
        doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 6, { align: 'right' })
        doc.text(`${orgTitleName} | Confidential Financial Report`, margin, pageHeight - 6)
      }

      // Filename generation
      let filenameDate = reportMonth
      try {
        if (reportFromDate || reportToDate) {
          const from = reportFromDate ? reportFromDate.replace(/-/g, '') : 'start'
          const to = reportToDate ? reportToDate.replace(/-/g, '') : 'end'
          filenameDate = `${from}_to_${to}`
        }
      } catch {
        filenameDate = new Date().toISOString().slice(0, 10)
      }

      doc.save(`Adv_Exp_Report_${filenameDate}.pdf`)
    } catch (err) {
      console.error('PDF Export Error:', err)
      alert(`Failed to generate PDF: ${err.message}`)
    }
  }

  const exportCSV = () => {
    try {
      if (!filteredEntries || filteredEntries.length === 0) {
        alert('No data to export. Please apply filters first.')
        return
      }

      const escapeCSV = (val) => {
        if (val === null || val === undefined) return ''
        const str = String(val)
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return '"' + str.replace(/"/g, '""') + '"'
        }
        return str
      }

      const formatAmount = (amount) => {
        try {
          const num = parseFloat(amount)
          if (isNaN(num)) return '0.00'
          return new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num)
        } catch { return '0.00' }
      }

      const formatDate = (dateStr) => {
        try {
          if (!dateStr) return ''
          const date = new Date(dateStr)
          if (isNaN(date.getTime())) return ''
          return date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
        } catch { return '' }
      }

      const dataToUseAdv = advForReport || []
      const dataToUseExp = expForReport || []

      const rows = []
      rows.push(['Type', 'Date', 'Name', 'Category', 'Request Type', 'Payout Method', 'Remarks', 'Amount', 'Paid To', 'Project', 'Status', 'HR Approval', 'MD Approval', 'Payment Status', 'Transaction No', 'Medical Claim', 'Payroll Deductible'])

      dataToUseAdv.forEach(a => {
        const details = resolveReportEntryDetails(a, employees, entries)
        const catDisplay = details.displayGivenBy ? `${details.displayCategory} (Given by ${details.displayGivenBy})` : (details.displayCategory || a.category || '')
        const isMed = isMedicalClaim(a)
        rows.push([
          'Advance',
          formatDate(a.date),
          details.displayEmployeeName || a.employeeName || '',
          catDisplay,
          a.requestType || '',
          a.payoutMethod || '',
          details.displayRemarks || a.remarks || a.reason || '',
          formatAmount(effectiveAmount(a)),
          a.paidToName || a.paidToCustomName || '',
          a.project || '',
          a.status || '',
          a.hrApproval || '',
          a.mdApproval || '',
          a.paymentStatus || '',
          a.transactionNo || '',
          isMed ? 'Yes' : 'No',
          isMed ? (isMedicalDeductible(a) ? 'Deductible' : 'Non-Deductible') : 'N/A'
        ])
      })

      dataToUseExp.forEach(e => {
        const details = resolveReportEntryDetails(e, employees, entries)
        const catDisplay = details.displayCategory || e.category || ''
        const isMed = isMedicalClaim(e)
        rows.push([
          'Expense',
          formatDate(e.date),
          details.displayEmployeeName || e.employeeName || '',
          catDisplay,
          e.requestType || '',
          e.payoutMethod || '',
          details.displayRemarks || e.remarks || e.reason || '',
          formatAmount(effectiveAmount(e)),
          e.paidToName || e.paidToCustomName || details.recipientName || '',
          e.project || '',
          e.status || '',
          e.hrApproval || '',
          e.mdApproval || '',
          e.paymentStatus || '',
          e.transactionNo || '',
          isMed ? 'Yes' : 'No',
          isMed ? (isMedicalDeductible(e) ? 'Deductible' : 'Non-Deductible') : 'N/A'
        ])
      })

      const csvContent = rows.map(row => row.map(escapeCSV).join(',')).join('\n')
      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')

      let filenameDate = reportMonth
      if (reportFromDate || reportToDate) {
        const from = reportFromDate ? reportFromDate.replace(/-/g, '') : 'start'
        const to = reportToDate ? reportToDate.replace(/-/g, '') : 'end'
        filenameDate = `${from}_to_${to}`
      }

      link.href = url
      link.download = `Adv_Exp_Report_${filenameDate}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('CSV Export Error:', err)
      alert(`Failed to generate CSV. Error: ${err.message || 'Unknown error'}. Please check console for details.`)
    }
  }

  return (
    <div className="space-y-6 pb-20">
      <style>{`
        .no-arrow::-webkit-calendar-picker-indicator { display: none !important; }
      `}</style>
      

      {/* Transferred To Micro-Modal */}
      {transferModalRowId && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/20 backdrop-blur-[1px]" onClick={() => setTransferModalRowId(null)}>
          <div 
            className="bg-white rounded-xl shadow-2xl w-full max-w-xs p-4 border border-zinc-200 animate-in fade-in zoom-in duration-200" 
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-400">Transfer To?</h3>
              <button onClick={() => setTransferModalRowId(null)} className="text-zinc-300 hover:text-zinc-500"><X size={14}/></button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
              {sortedEmployees.map(emp => (
                <button
                  key={emp.id}
                  onClick={() => {
                    setAddRows(prev => prev.map(row => {
                      if (row.id !== transferModalRowId) return row
                      return {
                        ...row,
                        transferredToName: emp.name,
                        paidTo: emp.id,
                        paidToType: 'employee',
                        paidToName: emp.name
                      }
                    }))
                    setTransferModalRowId(null)
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-[12px] font-bold text-zinc-700 hover:bg-indigo-50 hover:text-indigo-600 transition-colors border border-transparent hover:border-indigo-100"
                >
                  {emp.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Submit Bill Modal */}
      {finalizingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 mx-4 border border-gray-100">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h2 className="text-xl font-bold text-gray-800">Submit Final Bill</h2>
                <p className="text-xs text-gray-400 mt-1">Confirm the final amount spent</p>
              </div>
              <button onClick={() => setFinalizingId(null)} className="text-gray-400 hover:text-gray-600"><X size={20}/></button>
            </div>
            
            <div className="space-y-4 mb-6">
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Actual Bill Amount (₹)</label>
                <input 
                  type="number" 
                  autoFocus
                  value={finalizeAmount} 
                  onChange={e => setFinalizeAmount(e.target.value)} 
                  className="w-full h-12 border border-gray-200 rounded-xl px-4 text-lg font-bold bg-gray-50 focus:ring-2 focus:ring-primary-500 outline-none" 
                  placeholder="0.00"
                />
              </div>
              <div className="bg-amber-50 border border-amber-100 p-3 rounded-lg flex gap-3">
                <AlertTriangle size={18} className="text-amber-600 shrink-0" />
                <p className="text-[11px] font-medium text-amber-800 leading-relaxed">
                  Submitting this bill will convert the request to a Reimbursement and notify the accountant for payment.
                </p>
              </div>
            </div>

            <div className="flex gap-3">
              <button onClick={() => setFinalizingId(null)} className="flex-1 h-11 bg-gray-100 text-gray-600 font-bold rounded-xl text-[10px] uppercase tracking-widest hover:bg-gray-200">Cancel</button>
              <button 
                onClick={() => finalizeMutation.mutate({ id: finalizingId, finalAmount: finalizeAmount })} 
                disabled={finalizeMutation.isPending || !finalizeAmount || Number(finalizeAmount) <= 0} 
                className="flex-1 h-11 bg-emerald-600 text-white font-bold rounded-xl text-[10px] uppercase tracking-widest hover:bg-emerald-700 shadow-lg shadow-emerald-200 disabled:opacity-50"
              >
                {finalizeMutation.isPending ? 'Processing...' : 'Submit & Finalize'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal for Paid Items */}
      {deletingItem && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 mx-4 border border-rose-100">
            <div className="flex items-center gap-3 text-rose-600 mb-6">
              <AlertTriangle size={24} />
              <h2 className="text-xl font-bold">Delete Paid Transaction?</h2>
            </div>
            
            <p className="text-sm text-gray-600 mb-6 leading-relaxed">
              This <span className="font-bold text-gray-800">{deletingItem.type}</span> has already been paid (₹{deletingItem.amount}). 
              How would you like to proceed with the linked salary advance?
            </p>

            <div className="space-y-3">
              <button 
                onClick={() => executeDelete(deletingItem.id, false)}
                className="w-full py-3 bg-rose-600 text-white font-bold rounded-xl text-[10px] uppercase tracking-widest hover:bg-rose-700 shadow-lg shadow-rose-200 transition-all"
              >
                Delete Both (Expense & Advance)
              </button>
              
              <button 
                onClick={() => executeDelete(deletingItem.id, true)}
                className="w-full py-3 bg-amber-50 text-amber-700 font-bold rounded-xl text-[10px] uppercase tracking-widest border border-amber-200 hover:bg-amber-100 transition-all"
              >
                Delete Expense Only (Keep Advance Debt)
              </button>

              <button 
                onClick={() => setDeletingItem(null)}
                className="w-full py-3 bg-gray-100 text-gray-500 font-bold rounded-xl text-[10px] uppercase tracking-widest hover:bg-gray-200 transition-all"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingId && (
        <Modal
          isOpen={!!editingId}
          onClose={() => { setEditingId(null); setEditForm({}); setIsEditCustomSite(false) }}
          title={`EDIT TRANSACTION: ${editForm.category || ''}`}
          size="3xl"
        >
          <div className="mx-auto flex max-w-3xl flex-col bg-white font-inter [&_input]:transition-all [&_select]:transition-all [&_input:hover]:border-gray-400 [&_select:hover]:border-gray-400 [&_input:hover]:shadow-sm [&_select:hover]:shadow-sm">
            <div className="space-y-5 px-6 py-6">
              <div className="flex items-start gap-3 border-b border-gray-100 pb-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-indigo-100 bg-indigo-50 text-indigo-500"><Receipt size={18} /></div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-800">Transaction details</p>
                  <p className="mt-0.5 text-[11px] text-gray-400">Saving changes resets the current approval decision.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-700">Date</label>
                <input type="date" value={editForm.date} onChange={e => setEditForm(f => ({ ...f, date: e.target.value }))} className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900" />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-700">Category ({getAccountingEntryType(editForm) === 'Advance' ? 'Advance' : 'Expense'})</label>
                <select
                  value={editForm.category || ''}
                  onChange={e => {
                    const newCat = e.target.value
                    setEditForm(f => {
                      const next = { ...f, category: newCat }
                      const newType = isPetrolCategory(newCat)
                        ? 'Expense'
                        : resolveAccountingEntryType(next, advanceCategoriesList, expenseCategoriesList)
                      next.type = newType
                      const isMed = isMedicalCategory(newCat)
                      if (isMed) {
                        next.isMedical = true
                        if (next.isDeductible === undefined) {
                          next.isDeductible = newType === 'Advance' ? true : false
                        }
                      }
                      const isTransfer = newCat.toLowerCase().includes('given to others') || newCat.toLowerCase().includes('cash advance')
                      if (isTransfer) {
                        if (!next.paymentSource) next.paymentSource = 'company_account'
                        if (!next.companyAccount) next.companyAccount = sessionAccount || companyAccountsList?.[0] || 'Main Bank Account'
                        if (!next.paidTo) next.paidTo = next.employeeId || ''
                      }
                      return next
                    })
                  }}
                  className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900 font-medium"
                >
                  <optgroup label="Advance Categories">
                    {editCategories.advance.map(c => (
                      <option key={`adv-${c}`} value={c}>{c}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Expense Categories">
                    {editCategories.expense.map(c => (
                      <option key={`exp-${c}`} value={c}>{c}</option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-700">Amount (₹)</label>
                <input type="number" value={editForm.amount} onChange={e => setEditForm(f => ({ ...f, amount: e.target.value }))} className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 font-semibold focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900" />
              </div>

              {getAccountingEntryType(editForm) === 'Advance' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-gray-700">Deduction Month (Payroll)</label>
                  <input
                    type="month"
                    value={editForm.deductionMonth || getDefaultAdvanceDeductionMonth(editForm.date)}
                    onChange={e => setEditForm(f => ({ ...f, deductionMonth: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900 font-medium cursor-pointer"
                  />
                  <p className="mt-1 text-[10px] text-slate-400">Target payroll deduction month (customizable, or set rule in Payroll Detailed Summary).</p>
                </div>
              )}

              {!isEditTransfer && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-gray-700">
                    {(editForm.isMedical || isMedicalCategory(editForm.category)) ? 'Beneficiary Staff Member' : 'Employee'}
                  </label>
                  <select
                    value={editForm.employeeId}
                    onChange={e => {
                      const empId = e.target.value
                      const emp = sortedEmployees.find(em => em.id === empId)
                      setEditForm(f => ({ ...f, employeeId: empId, employeeName: emp?.name || f.employeeName }))
                    }}
                    className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900"
                  >
                    {sortedEmployees.map(e => (
                      <option key={e.id} value={e.id}>
                        {e.name} {!isEmployeeActiveStatus(e.status) ? '(Inactive)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Medical Healthcare Claim & Deductibility Card */}
              {(editForm.isMedical || isMedicalCategory(editForm.category)) && (
                <div className="sm:col-span-2 rounded-xl border border-rose-200/80 bg-rose-50/50 p-4 space-y-3 shadow-xs font-body">
                  <div className="flex items-center justify-between border-b border-rose-100 pb-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-600 text-white shadow-xs">
                        <HeartPulse size={13} />
                      </span>
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 font-heading">Medical Healthcare Claim</h4>
                        <p className="text-[11px] text-slate-500 font-body">Manage healthcare beneficiary assignment and payroll recovery eligibility.</p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border bg-rose-100/70 text-rose-700 border-rose-200 font-mono">
                      Healthcare
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-gray-700">Beneficiary Staff Member</label>
                      <select
                        value={editForm.employeeId}
                        onChange={e => {
                          const empId = e.target.value
                          const emp = sortedEmployees.find(em => em.id === empId)
                          setEditForm(f => ({ ...f, employeeId: empId, employeeName: emp?.name || f.employeeName }))
                        }}
                        className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900 font-medium"
                      >
                        <option value="">Select Beneficiary...</option>
                        {sortedEmployees.map(e => (
                          <option key={e.id} value={e.id}>
                            {e.name} {!isEmployeeActiveStatus(e.status) ? '(Inactive)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col justify-center">
                      <label className="text-[11px] font-bold text-gray-700 mb-1">Payroll Deduction Status</label>
                      <label className="flex items-start gap-2 cursor-pointer bg-white p-2.5 rounded-lg border border-rose-200 shadow-2xs">
                        <input
                          type="checkbox"
                          checked={editForm.isDeductible !== false}
                          onChange={e => setEditForm(f => ({ ...f, isDeductible: e.target.checked }))}
                          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="text-xs">
                          <span className="font-semibold text-slate-800 block">Deductible from Payroll</span>
                          <span className="text-[10px] text-slate-500 block leading-tight">
                            {editForm.isDeductible !== false
                              ? 'Amount will be recovered through monthly salary deductions.'
                              : 'Non-deductible healthcare assistance (funded by company, zero payroll deduction).'}
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* Payment Flow & Names Assignment Card for Transfers / Given to Others / Cash Advances */}
              {isEditTransfer && (
                <div className="sm:col-span-2 rounded-xl border border-indigo-200/80 bg-slate-50/60 p-4 space-y-3.5 shadow-xs">
                  <div className="flex items-center justify-between border-b border-indigo-100/80 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white shadow-xs">⇄</span>
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 font-heading">Payment Flow & Names Assignment</h4>
                        <p className="text-[11px] text-slate-500 font-body">Assign who provided the funds and which employee receives this advance.</p>
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                      editForm.paymentSource === 'company_account'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    }`}>
                      {editForm.paymentSource === 'company_account' ? '🏦 Bank Advance' : '👤 Employee Transfer'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* 1. Paid From (Source) */}
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">1. Paid From (Source)</label>
                      </div>

                      {/* Source Toggle */}
                      <div className="flex rounded-md bg-slate-100 p-0.5 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => setEditForm(f => ({
                            ...f,
                            paymentSource: 'company_account',
                            companyAccount: f.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account',
                            paidFromAccount: f.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account',
                            givenByEmployeeId: null,
                            givenByEmployeeName: f.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account'
                          }))}
                          className={`flex-1 py-1 px-2 rounded text-center transition-all cursor-pointer ${
                            editForm.paymentSource === 'company_account'
                              ? 'bg-white text-blue-700 font-bold shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          🏦 Company Bank A/c
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditForm(f => {
                            const defaultPayerId = f.givenByEmployeeId || (f.employeeId !== f.paidTo ? f.employeeId : '')
                            const defaultPayer = sortedEmployees.find(e => e.id === defaultPayerId)
                            return {
                              ...f,
                              paymentSource: 'employee',
                              companyAccount: null,
                              paidFromAccount: null,
                              givenByEmployeeId: defaultPayerId,
                              givenByEmployeeName: defaultPayer?.name || ''
                            }
                          })}
                          className={`flex-1 py-1 px-2 rounded text-center transition-all cursor-pointer ${
                            editForm.paymentSource === 'employee'
                              ? 'bg-white text-blue-700 font-bold shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          👤 Employee (Giver)
                        </button>
                      </div>

                      {editForm.paymentSource === 'company_account' ? (
                        <div className="space-y-1 pt-1">
                          <label className="block text-[11px] font-medium text-slate-600">Company Bank Account</label>
                          <select
                            value={editForm.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account'}
                            onChange={e => setEditForm(f => ({
                              ...f,
                              companyAccount: e.target.value,
                              paidFromAccount: e.target.value,
                              givenByEmployeeName: e.target.value
                            }))}
                            className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          >
                            {(companyAccountsList && companyAccountsList.length > 0 ? companyAccountsList : DEFAULT_COMPANY_ACCOUNTS).map(acc => (
                              <option key={acc} value={acc}>{acc}</option>
                            ))}
                          </select>
                          <p className="text-[10px] text-emerald-700 font-medium flex items-center gap-1 pt-0.5">
                            <span className="font-bold">✓</span> Zero company expense • Recorded directly as Advance
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1 pt-1">
                          <label className="block text-[11px] font-medium text-slate-600">Payer Employee (Who gave the money?)</label>
                          <select
                            value={editForm.givenByEmployeeId || ''}
                            onChange={e => {
                              const payerId = e.target.value
                              const payerEmp = sortedEmployees.find(emp => emp.id === payerId)
                              setEditForm(f => ({
                                ...f,
                                givenByEmployeeId: payerId,
                                givenByEmployeeName: payerEmp?.name || ''
                              }))
                            }}
                            className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          >
                            <option value="">-- Select Payer Employee --</option>
                            {sortedEmployees.map(emp => (
                              <option key={emp.id} value={emp.id} disabled={emp.id === editForm.paidTo}>
                                {emp.name} {!isEmployeeActiveStatus(emp.status) ? '(Inactive)' : ''}
                              </option>
                            ))}
                          </select>
                          <p className="text-[10px] text-slate-400">
                            Employee who provided funds out of pocket or previous advance.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* 2. Received By (Recipient / Advance Holder) */}
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">2. Received By (Recipient)</label>
                        <button
                          type="button"
                          onClick={() => setEditForm(f => ({
                            ...f,
                            paidToType: f.paidToType === 'custom' ? 'employee' : 'custom'
                          }))}
                          className="text-[10.5px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                        >
                          {editForm.paidToType === 'custom' ? '← Choose Employee' : '+ External Recipient'}
                        </button>
                      </div>

                      {editForm.paidToType === 'custom' ? (
                        <div className="space-y-1.5 pt-1">
                          {isSubcontractorCategory(editForm.category) && (
                            <>
                              <label className="block text-[11px] font-medium text-slate-600">Select Sub-Contractor</label>
                              <select
                                value={editForm.paidToCustomName || ''}
                                onChange={e => setEditForm(f => ({
                                  ...f,
                                  paidToCustomName: e.target.value,
                                  paidToName: e.target.value,
                                  subcontractorName: e.target.value
                                }))}
                                className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              >
                                <option value="">-- Select Sub-Contractor --</option>
                                {buildSubcontractorOptions(editForm.paidToCustomName).map((opt) => (
                                  <option key={opt.id || opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                              </select>
                            </>
                          )}
                          <label className="block text-[11px] font-medium text-slate-600">External Recipient Name</label>
                          <input
                            type="text"
                            value={editForm.paidToCustomName || ''}
                            onChange={e => setEditForm(f => ({
                              ...f,
                              paidToCustomName: e.target.value,
                              paidToName: e.target.value,
                              ...(isSubcontractorCategory(f.category) ? { subcontractorName: e.target.value } : {})
                            }))}
                            placeholder="Enter recipient name..."
                            className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1 pt-1">
                          <label className="block text-[11px] font-medium text-slate-600">Beneficiary Employee (Advance Debited)</label>
                          <select
                            value={editForm.paidTo || editForm.employeeId || ''}
                            onChange={e => {
                              const recId = e.target.value
                              const recEmp = sortedEmployees.find(emp => emp.id === recId)
                              setEditForm(f => ({
                                ...f,
                                paidTo: recId,
                                paidToName: recEmp?.name || '',
                                transferredToName: recEmp?.name || '',
                                employeeId: recId,
                                employeeName: recEmp?.name || f.employeeName
                              }))
                            }}
                            className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          >
                            <option value="">-- Select Recipient Employee --</option>
                            {sortedEmployees.map(emp => (
                              <option key={emp.id} value={emp.id} disabled={editForm.paymentSource === 'employee' && emp.id === editForm.givenByEmployeeId}>
                                {emp.name} {!isEmployeeActiveStatus(emp.status) ? '(Inactive)' : ''}
                              </option>
                            ))}
                          </select>
                          <p className="text-[10px] text-slate-500">
                            This employee receives the advance and holds the repayment balance.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-700">Request type</label>
                <select value={editForm.requestType} onChange={e => setEditForm(f => ({ ...f, requestType: e.target.value }))} className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900">
                  <option value="Reimbursement">Reimbursement</option>
                  <option value="Pre-Approval">Pre-Approval</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-700">Payout</label>
                <select value={editForm.payoutMethod} onChange={e => setEditForm(f => ({ ...f, payoutMethod: e.target.value }))} className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900">
                  <option value="Immediate">Immediate</option>
                  <option value="With Salary">With Salary</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-700 flex items-center justify-between">
                  <span>Site Name</span>
                  {editForm.siteName && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditForm(f => ({ ...f, siteName: '' }))
                        setIsEditCustomSite(false)
                      }}
                      className="text-[10px] text-rose-600 hover:underline font-semibold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </label>
                <Dropdown
                  value={editForm.siteName === 'custom' ? '' : (editForm.siteName || '')}
                  onChange={(val) => {
                    setEditForm(f => ({ ...f, siteName: val }))
                    setIsEditCustomSite(false)
                  }}
                  options={availableSiteNames}
                  placeholder="Select site..."
                  searchable
                  allowCustom
                  columns={2}
                  panelWidth="w-80"
                  customActive={isEditCustomSite}
                  onAddOther={() => {
                    setIsEditCustomSite(true)
                    setEditForm(f => ({ ...f, siteName: '' }))
                  }}
                  size="sm"
                  autoFocusSearch={false}
                />
                {isEditCustomSite && (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={editForm.siteName || ''}
                      onChange={e => setEditForm(f => ({ ...f, siteName: e.target.value }))}
                      placeholder="Type custom site name..."
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 placeholder:text-gray-400 outline-none focus:border-transparent focus:ring-2 focus:ring-gray-900"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setIsEditCustomSite(false)}
                      className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1 font-semibold rounded hover:bg-gray-100 cursor-pointer shrink-0"
                    >
                      Done
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-700 flex items-center justify-between">
                  <span>Vehicle (Optional)</span>
                  {editForm.vehicleNo && (
                    <button
                      type="button"
                      onClick={() => setEditForm(f => ({
                        ...f,
                        vehicleId: null,
                        vehicleNo: '',
                        vehicleName: '',
                        vehicleNumber: '',
                        vehicleLabel: ''
                      }))}
                      className="text-[10px] text-rose-600 hover:underline font-semibold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </label>
                <select
                  value={editForm.vehicleId || (editForm.vehicleNo ? 'CUSTOM' : '')}
                  onChange={(e) => {
                    const val = e.target.value
                    if (!val) {
                      setEditForm(f => ({
                        ...f,
                        vehicleId: null,
                        vehicleNo: '',
                        vehicleName: '',
                        vehicleNumber: '',
                        vehicleLabel: ''
                      }))
                    } else if (val === 'CUSTOM') {
                      // Keep custom
                    } else {
                      const found = vehicleOptions.find(v => v.id === val)
                      if (found) {
                        setEditForm(f => ({
                          ...f,
                          vehicleId: found.id,
                          vehicleNo: found.number,
                          vehicleName: found.name,
                          vehicleNumber: found.number,
                          vehicleLabel: found.label
                        }))
                      }
                    }
                  }}
                  className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900"
                >
                  <option value="">-- None (No Vehicle) --</option>
                  {vehicleOptions.map(v => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                  {editForm.vehicleNo && !vehicleOptions.some(v => v.id === editForm.vehicleId || v.number === editForm.vehicleNo) && (
                    <option value="CUSTOM">Custom: {editForm.vehicleNo}</option>
                  )}
                </select>
                <div className="mt-1">
                  <input
                    type="text"
                    value={editForm.vehicleNo || ''}
                    onChange={(e) => {
                      const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                      const found = vehicleOptions.find(v => v.number === clean)
                      if (found) {
                        setEditForm(f => ({
                          ...f,
                          vehicleId: found.id,
                          vehicleNo: found.number,
                          vehicleName: found.name,
                          vehicleNumber: found.number,
                          vehicleLabel: found.label
                        }))
                      } else {
                        setEditForm(f => ({
                          ...f,
                          vehicleId: null,
                          vehicleNo: clean,
                          vehicleName: '',
                          vehicleNumber: clean,
                          vehicleLabel: clean
                        }))
                      }
                    }}
                    placeholder="Or type custom vehicle number (e.g. TN12AB1234)..."
                    className="h-8 w-full rounded-md border border-gray-200 bg-white px-2.5 text-xs font-mono text-gray-800 placeholder:text-gray-400 focus:border-transparent focus:outline-none focus:ring-1 focus:ring-gray-900"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold text-gray-700">Brief description</label>
                <input type="text" value={editForm.reason} onChange={e => setEditForm(f => ({ ...f, reason: e.target.value }))} className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-gray-900" placeholder="Brief description..." />
              </div>
              {getAccountingEntryType(editForm) === 'Expense' && !(editForm.isMedical || isMedicalCategory(editForm.category)) && (
                <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editForm.isDeductible)}
                      onChange={e => setEditForm(f => ({
                        ...f,
                        isDeductible: e.target.checked,
                        deductFromPayroll: e.target.checked,
                        deductionMonth: f.deductionMonth || getDefaultAdvanceDeductionMonth(f.date)
                      }))}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-slate-900 block">Deduct from Employee Final Salary Payable</span>
                      <span className="text-[11px] text-slate-600 block">
                        Records this as a company-paid expense (e.g. food) while deducting the amount from the employee&apos;s monthly payroll payable.
                      </span>
                    </div>
                  </label>
                  {Boolean(editForm.isDeductible) && (
                    <div className="shrink-0">
                      <label className="mb-1 block text-[10px] font-bold text-slate-700">Deduction Month</label>
                      <input
                        type="month"
                        value={editForm.deductionMonth || getDefaultAdvanceDeductionMonth(editForm.date)}
                        onChange={e => setEditForm(f => ({ ...f, deductionMonth: e.target.value }))}
                        className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800"
                      />
                    </div>
                  )}
                </div>
              )}
              </div>
            </div>

            <div className="flex gap-3 border-t border-gray-100 bg-white px-6 py-4">
              <button type="button" onClick={() => { setEditingId(null); setEditForm({}); setIsEditCustomSite(false) }} className="h-10 rounded-lg border border-gray-200 px-5 text-sm font-medium text-gray-500 transition-all hover:bg-gray-50">Cancel</button>
              <button type="button" onClick={handleUpdate} disabled={updateMutation.isPending} className="h-10 flex-1 rounded-lg bg-gray-900 text-sm font-semibold text-white transition-all hover:bg-gray-800 disabled:opacity-50">
                {updateMutation.isPending ? 'Updating...' : 'Save & Revoke Approval'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Convert Advance to Loan Modal */}
      {convertingLoanAdvance && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 font-heading tracking-tight">
                  Convert Advance to Loan Schedule
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-body">
                  Employee: <span className="font-semibold text-slate-800">{convertingLoanAdvance.employeeName || 'Unknown'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvertingLoanAdvance(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                title="Cancel"
              >
                <X size={18} />
              </button>
            </div>

            {/* Form */}
            <div className="p-6 space-y-4">
              <div className="rounded-lg bg-purple-50/60 border border-purple-100 p-3 text-xs text-purple-900 font-body">
                Converting this advance removes it from lump-sum payroll deduction and sets up an active loan recovery schedule with the monthly EMI you choose below.
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Total Principal Advance (₹)
                </label>
                <input
                  type="text"
                  disabled
                  value={`₹${Number(convertingLoanAdvance.amount || 0).toLocaleString('en-IN')}`}
                  className="h-9 w-full rounded-md border border-slate-200 bg-slate-100 px-3 text-sm font-bold tabular-nums text-slate-800 font-body"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Monthly EMI Deduction (₹) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  placeholder="e.g. 5000"
                  value={loanConvertForm.emiAmount}
                  onChange={(e) => setLoanConvertForm({ ...loanConvertForm, emiAmount: e.target.value })}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm font-medium tabular-nums text-slate-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 font-body"
                />
                {Number(loanConvertForm.emiAmount) > 0 && (
                  <p className="mt-1 text-[11px] text-slate-500 font-body">
                    Est. Installments: <span className="font-semibold text-slate-700">{Math.ceil(Number(convertingLoanAdvance.amount || 0) / Number(loanConvertForm.emiAmount))} months</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Recovery Remarks
                </label>
                <input
                  type="text"
                  placeholder="Reason / Agreement details..."
                  value={loanConvertForm.remarks}
                  onChange={(e) => setLoanConvertForm({ ...loanConvertForm, remarks: e.target.value })}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConvertingLoanAdvance(null)}
                className="h-9 px-4 border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 rounded-md text-sm font-medium font-body transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConvertAdvanceToLoan}
                disabled={loanConvertSubmitting || !loanConvertForm.emiAmount}
                className="h-9 px-6 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-md text-sm font-bold font-heading shadow-sm active:scale-[0.98] transition-all cursor-pointer"
              >
                {loanConvertSubmitting ? 'Converting...' : 'Confirm & Activate Loan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recently Deleted Modal */}
      {showDeletedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-[12px] shadow-xl w-full max-w-4xl mx-4 border border-slate-200 max-h-[90vh] overflow-hidden flex flex-col">
            <div className="flex flex-wrap justify-between items-center gap-3 px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-rose-50 rounded-lg text-rose-600">
                  <History size={20}/>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Recently Deleted</h2>
                  <p className="text-xs font-normal text-slate-400">Records available for 30 days since deletion</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleBulkPermanentDelete}
                  disabled={!selectedDeletedEntryIds.length || permanentDeleteMutation.isPending}
                  className="h-8 rounded-lg border border-rose-200 bg-rose-50 px-3 text-[10px] font-semibold uppercase tracking-wide text-rose-600 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Delete all{selectedDeletedEntryIds.length ? ` (${selectedDeletedEntryIds.length})` : ''}
                </button>
                <button type="button" onClick={() => { setShowDeletedModal(false); setSelectedDeletedEntryIds([]) }} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-700" aria-label="Close recently deleted"><X size={18}/></button>
              </div>
            </div>

            <div className="m-5 flex-1 overflow-auto rounded-[10px] border border-slate-100">
              {loadingDeleted ? (
                <div className="py-20 flex justify-center"><Spinner /></div>
              ) : deletedEntries.length === 0 ? (
                <div className="py-20 text-center space-y-3">
                   <p className="text-sm font-normal text-zinc-400">No recently deleted items</p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-[12px] font-normal text-slate-600">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-100">
                    <tr className="h-10">
                      <th className="w-10 px-3 text-center"><input type="checkbox" checked={deletedEntries.length > 0 && deletedEntries.every((entry) => selectedDeletedEntryIds.includes(entry.id))} onChange={toggleAllDeletedEntrySelection} className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500" aria-label="Select all recently deleted records" /></th>
                      <th className="px-4 text-[10px] font-normal text-slate-400 uppercase tracking-widest border-r border-slate-100">Trans. Date</th>
                      <th className="px-4 text-[10px] font-normal text-slate-400 uppercase tracking-widest border-r border-slate-100">Type</th>
                      <th className="px-4 text-[10px] font-normal text-slate-400 uppercase tracking-widest border-r border-slate-100">Employee</th>
                      <th className="px-4 text-[10px] font-normal text-slate-400 uppercase tracking-widest text-right border-r border-slate-100">Amount</th>
                      <th className="px-4 text-[10px] font-normal text-slate-400 uppercase tracking-widest text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {deletedEntries.map(item => (
                      <tr key={item.id} className="h-12 transition-colors hover:bg-slate-50/70">
                        <td className="px-3 text-center"><input type="checkbox" checked={selectedDeletedEntryIds.includes(item.id)} onChange={() => toggleDeletedEntrySelection(item.id)} className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500" aria-label={`Select ${item.employeeName || 'transaction'}`} /></td>
                        <td className="border-r border-slate-100 px-4 font-normal text-slate-600">{formatDeletedRecordDate(item.date)}</td>
                        <td className="border-r border-slate-100 px-4">
                          <span className={`rounded px-2 py-0.5 text-[9px] font-normal uppercase tracking-tight ${item.type === 'Advance' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
                            {item.type}
                          </span>
                        </td>
                        <td className="border-r border-slate-100 px-4 font-normal text-slate-700">{item.employeeName}</td>
                        <td className="border-r border-slate-100 px-4 text-right font-normal text-slate-800 tabular-nums">{formatINR(item.amount)}</td>
                        <td className="px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button 
                              onClick={() => handleRestore(item.id)}
                              disabled={restoreMutation.isPending}
                              className="flex h-8 items-center gap-1.5 rounded-lg border border-indigo-100 bg-indigo-50 px-3 text-[10px] font-medium text-indigo-600 transition-colors hover:bg-indigo-600 hover:text-white"
                            >
                              <RotateCcw size={13} /> Restore
                            </button>
                            <button 
                              onClick={() => handlePermanentDelete(item.id)}
                              disabled={permanentDeleteMutation.isPending}
                              className="flex h-8 items-center gap-1.5 rounded-lg border border-rose-100 bg-rose-50 px-3 text-[10px] font-medium text-rose-600 transition-colors hover:bg-rose-600 hover:text-white"
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile-Optimized Sticky Navigation */}
      <div className="sticky top-0 z-40 bg-white/80 backdrop-blur-lg border-b border-gray-200/80 shadow-sm md:hidden">
        {/* Desktop Navigation */}
        <div className="hidden md:flex border-b border-gray-200 overflow-x-auto relative">
          {modules.map(mod => {
            const isActive = activeModule === mod
            let colorClass = 'text-gray-600 hover:text-gray-800 hover:bg-gray-50'
            
            if (isActive) {
              if (mod === 'Add Advance') colorClass = 'border-b-2 border-amber-500 text-amber-700 bg-amber-50'
              else if (mod === 'Add Expense') colorClass = 'border-b-2 border-blue-500 text-blue-700 bg-blue-50'
              else if (mod === 'Cash Summary' || mod === 'Summary') colorClass = 'border-b-2 border-emerald-500 text-emerald-700 bg-emerald-50'
              else colorClass = 'border-b-2 border-primary-500 text-primary-700'
            }

            return (
              <button
                key={mod}
                onClick={() => setActiveModule(mod)}
                className={`whitespace-nowrap px-6 py-3 text-sm font-semibold transition-all ${colorClass}`}
              >
                {mod}
              </button>
            )
          })}

          {/* Recently Deleted Button - Positioned absolute right */}
          {activeModule === 'Reports' && (
            <button 
              onClick={() => setShowDeletedModal(true)}
              className="absolute right-0 top-1/2 -translate-y-1/2 h-8 px-3 bg-rose-50 text-rose-600 border border-rose-100 rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-rose-100 transition-all flex items-center gap-2 mr-2"
            >
              <History size={14} /> Recently Deleted
            </button>
          )}
        </div>

        {/* Mobile Navigation - Stitch Grid Pill Tabs */}
        <div className="md:hidden px-3 pt-2 pb-1.5">
          <nav aria-label="Modules" className="grid grid-cols-4 gap-1.5 w-full">
            {modules.map(mod => {
              const isActive = activeModule === mod
              const getFullLabel = () => {
                if (mod === 'Add Advance') return 'Advances'
                if (mod === 'Add Expense') return 'Expenses'
                if (mod === 'Cash Summary' || mod === 'Summary') return 'Cash Summary'
                return mod
              }

              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setActiveModule(mod)}
                  className={`w-full py-2 px-1 text-center text-xs rounded-full truncate active:scale-95 transition-all font-heading cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/20 font-bold'
                      : 'border border-slate-200 text-slate-600 bg-white hover:bg-slate-50 font-semibold'
                  }`}
                >
                  {getFullLabel()}
                </button>
              )
            })}
          </nav>
        </div>
      </div>

      {/* Add Expense Module (New Modern Design) */}
      {(activeModule === 'Add Expense' || activeModule === 'Add Advance') && (() => {
        const totalExpensesCount = addRows.length;
        const totalExpensesAmount = addRows.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
        const isSelfEntry = expenseMode === 'self'
        const entryLabel = activeModule === 'Add Advance' ? 'Advance' : 'Expense'

        const getCategoryIconDetails = (catName) => {
          const c = String(catName || '').toLowerCase()
          if (c.includes('fuel') || c.includes('petrol') || c.includes('diesel')) return { icon: Car, color: 'text-emerald-600 bg-emerald-50 border-emerald-200' }
          if (c.includes('tea') || c.includes('snack') || c.includes('coffee')) return { icon: Coffee, color: 'text-blue-600 bg-blue-50 border-blue-200' }
          if (c.includes('hotel') || c.includes('stay') || c.includes('lodging')) return { icon: Hotel, color: 'text-purple-600 bg-purple-50 border-purple-200' }
          if (c.includes('taxi') || c.includes('travel') || c.includes('cab')) return { icon: Car, color: 'text-sky-600 bg-sky-50 border-sky-200' }
          if (c.includes('stationery') || c.includes('office') || c.includes('paper')) return { icon: PenTool, color: 'text-indigo-600 bg-indigo-50 border-indigo-200' }
          if (c.includes('lunch') || c.includes('food') || c.includes('dinner')) return { icon: Utensils, color: 'text-amber-600 bg-amber-50 border-amber-200' }
          return { icon: Tag, color: 'text-slate-600 bg-slate-50 border-slate-200' }
        }

        const getEmpAvatarInitials = (empId) => {
          const empObj = employees.find(e => e.id === empId)
          if (!empObj || !empObj.name) return { initial: '?', name: 'Select Employee' }
          const name = empObj.name.trim()
          const parts = name.split(' ').filter(Boolean)
          const initial = parts.length > 1 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : parts[0][0].toUpperCase()
          const isCurrentUser = user && (user.email === empObj.email || user.uid === empObj.id)
          return { initial, name: isCurrentUser ? `${name} (You)` : name }
        }

        const modeSubTabs = [
          { id: 'self', label: `Self ${entryLabel}`, icon: <User size={13} /> },
          { id: 'employee', label: `Employee ${entryLabel}`, icon: <Users size={13} /> }
        ]

        const handleModeTabChange = (tab) => {
          if (tab.id === 'self') {
            if (handleSelfExpense()) setExpenseMode('self')
          } else {
            setExpenseMode('employee')
          }
        }

        return (
          <div className="space-y-2.5 pb-64 sm:pb-80">
            {/* 1. Subtabs Navigation: Self vs Employee mode (Stitch design for mobile, classic for desktop) */}
            {!portalMode && (
              <>
                {/* Mobile Stitch Segmented Toggle (dae3df6671fd4c67bd09c109fda69136) */}
                <div className="md:hidden">
                  <section className="bg-slate-200/80 p-1 rounded-xl flex items-center shadow-inner font-body" data-purpose="expense-type-toggle">
                    {modeSubTabs.map((tab) => {
                      const isActive = expenseMode === tab.id
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => handleModeTabChange(tab)}
                          className={`flex-1 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center space-x-1.5 transition-all cursor-pointer font-heading ${
                            isActive
                              ? 'bg-white text-slate-900 shadow-sm font-bold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.id === 'self' ? (
                            <User size={15} className={isActive ? 'text-blue-600' : 'text-slate-500'} />
                          ) : (
                            <Users size={15} className={isActive ? 'text-blue-600' : 'text-slate-500'} />
                          )}
                          <span>{tab.label}</span>
                        </button>
                      )
                    })}
                  </section>
                </div>

                {/* Desktop Subtabs Ribbon */}
                <div className="hidden md:block rounded-xl border border-slate-200/90 bg-[#F4FAFD] shadow-xs px-3 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label={`${entryLabel} entry mode`}>
                      {modeSubTabs.map((tab) => {
                        const isActive = expenseMode === tab.id
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            data-tab-id={tab.id}
                            aria-selected={isActive}
                            className={`fleet-two-row-pill ${isActive ? 'fleet-two-row-pill-active' : ''}`}
                            onClick={() => handleModeTabChange(tab)}
                          >
                            {tab.icon && <span className="fleet-secondary-tab-icon" aria-hidden="true">{tab.icon}</span>}
                            {tab.label}
                          </button>
                        )
                      })}
                    </div>
                    <div className="hidden sm:flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-600 border border-slate-200/80 shadow-2xs">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                        {expenseMode === 'self' ? `Personal ${entryLabel}` : `Staff & Team ${entryLabel}`}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Hidden CSV Import Input */}
            <input
              type="file"
              ref={csvFileInputRef}
              accept=".csv"
              onChange={handleCSVImport}
              className="hidden"
            />
            {/* Split Layout: Main Workspace (72%) + Right Side Panel (28%) */}
            <div className="flex flex-col lg:flex-row items-start gap-4">
              {/* Left Column: Ribbon Controls + Spreadsheet Table Grid (~72%) */}
              <div className="flex-1 w-full lg:w-[72%] min-w-0 space-y-3">
                {/* 2. Mobile Meta Selection Card (Stitch dae3df6671fd4c67bd09c109fda69136) */}
                <section className="md:hidden bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm space-y-3 font-body" data-purpose="meta-selection-card">
                  {(!portalMode && !isSelfEntry && showSessionEmployee) ? (
                    <div className="grid grid-cols-2 gap-3 items-end">
                      {/* Claim Date */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
                          Claim Date
                        </label>
                        <DatePicker
                          selected={sessionDate ? parseISO(sessionDate) : new Date()}
                          maxDate={activeModule === 'Add Expense' || activeModule === 'Expense' ? new Date() : undefined}
                          onChange={(date) => {
                            if (!date) return
                            const val = format(date, 'yyyy-MM-dd')
                            const todayStr = new Date().toISOString().split('T')[0]
                            if ((activeModule === 'Add Expense' || activeModule === 'Expense') && val > todayStr) {
                              alert('Expenses cannot be created for future dates.')
                              return
                            }
                            setSessionDate(val)
                            setAddRows(addRows.map(r => ({ ...r, date: val })))
                          }}
                          dateFormat="dd MMM yyyy"
                          popperClassName="z-[99999]"
                          popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                          customInput={
                            <div className="relative flex items-center justify-between bg-white border border-slate-200 rounded-xl px-3 py-2 h-10 shadow-2xs cursor-pointer hover:border-slate-300 transition">
                              <span className="text-xs font-semibold text-slate-800 truncate flex-1">
                                {sessionDate ? format(parseISO(sessionDate), 'dd MMM yyyy') : format(new Date(), 'dd MMM yyyy')}
                              </span>
                              <Calendar size={14} className="text-slate-400 shrink-0 ml-1.5" />
                            </div>
                          }
                        />
                      </div>

                      {/* Default Employee + Reset Button */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
                          Default Employee
                        </label>
                        <div className="flex items-center space-x-1.5">
                          <div className="relative flex-1 min-w-0">
                            <Dropdown
                              value={sessionDefaultEmp}
                              onChange={(val) => {
                                setSessionDefaultEmp(val)
                                if (val) setAddRows(addRows.map(r => ({ ...r, employeeId: val })))
                              }}
                              options={sortedEmployees.map(e => {
                                const isMe = e.id === getMyEmpId() || e.email === user?.email
                                const inactiveTag = !isEmployeeActiveStatus(e.status) ? ' (Inactive)' : ''
                                return { label: `${e.name} ${isMe ? '(You)' : ''}${inactiveTag}`, value: e.id }
                              })}
                              placeholder="Select employee..."
                              searchable
                              size="sm"
                              className="min-w-0 flex-1 [&>button]:h-10 [&>button]:rounded-xl [&>button]:border-slate-200 [&>button]:shadow-2xs"
                              panelWidth="w-[min(20rem,calc(100vw-2rem))]"
                              mobileMenu
                              autoFocusSearch={false}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={handleClearSession}
                            aria-label="Reset default employee filter"
                            title="Reset default employee filter"
                            className="h-10 w-10 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-600 transition active:scale-95 shrink-0 border border-slate-200/80 cursor-pointer"
                          >
                            <RotateCcw size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Self mode: Claim Date label & picker on same row, Reset button on same row - No empty space! */
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <label className="text-[11px] font-bold text-slate-500 tracking-wider uppercase shrink-0 font-heading">
                          Claim Date:
                        </label>
                        <div className="flex-1 max-w-[190px]">
                          <DatePicker
                            selected={sessionDate ? parseISO(sessionDate) : new Date()}
                            maxDate={activeModule === 'Add Expense' || activeModule === 'Expense' ? new Date() : undefined}
                            onChange={(date) => {
                              if (!date) return
                              const val = format(date, 'yyyy-MM-dd')
                              const todayStr = new Date().toISOString().split('T')[0]
                              if ((activeModule === 'Add Expense' || activeModule === 'Expense') && val > todayStr) {
                                alert('Expenses cannot be created for future dates.')
                                return
                              }
                              setSessionDate(val)
                              setAddRows(addRows.map(r => ({ ...r, date: val })))
                            }}
                            dateFormat="dd MMM yyyy"
                            popperClassName="z-[99999]"
                            popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                            customInput={
                              <div className="relative flex items-center justify-between bg-white border border-slate-200 rounded-xl px-3 py-2 h-10 shadow-2xs cursor-pointer hover:border-slate-300 transition">
                                <span className="text-xs font-semibold text-slate-800 truncate flex-1">
                                  {sessionDate ? format(parseISO(sessionDate), 'dd MMM yyyy') : format(new Date(), 'dd MMM yyyy')}
                                </span>
                                <Calendar size={14} className="text-slate-400 shrink-0 ml-1.5" />
                              </div>
                            }
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearSession}
                        className="h-10 px-3 flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-600 transition active:scale-95 border border-slate-200/80 cursor-pointer text-xs font-semibold font-heading shrink-0"
                        title="Reset Session"
                      >
                        <RotateCcw size={14} />
                        <span>Reset</span>
                      </button>
                    </div>
                  )}

                  {/* Optional Meta row if Account or Payout are enabled */}
                  {(!portalMode && (showSessionAccount || showSessionPayout)) && (
                    <div className={`grid ${showSessionAccount && showSessionPayout ? 'grid-cols-2' : 'grid-cols-1'} gap-3 pt-2 border-t border-slate-100 items-end`}>
                      {showSessionAccount && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
                            Account
                          </label>
                          <Dropdown
                            value={sessionAccount}
                            onChange={setSessionAccount}
                            options={companyAccountsList && companyAccountsList.length > 0 ? companyAccountsList : DEFAULT_COMPANY_ACCOUNTS}
                            size="sm"
                            className="w-full [&>button]:h-11 [&>button]:rounded-xl [&>button]:border-slate-200 [&>button]:shadow-2xs"
                            panelWidth="w-[min(20rem,calc(100vw-2rem))]"
                            mobileMenu
                          />
                        </div>
                      )}
                      {showSessionPayout && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 tracking-wider uppercase mb-1 font-heading">
                            Payout
                          </label>
                          <select
                            value={sessionPayout}
                            onChange={(e) => {
                              const val = e.target.value
                              setSessionPayout(val)
                              setAddRows(addRows.map(r => ({ ...r, payoutMethod: val })))
                            }}
                            className="h-11 w-full bg-white border border-slate-200 rounded-xl px-3 text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer transition shadow-2xs"
                          >
                            <option value="Immediate">Immediate</option>
                            <option value="With Salary">Monthly</option>
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* 2. Desktop Session Details Ribbon */}
                <div className="hidden md:flex md:flex-wrap md:items-center gap-2.5 text-xs">
                  {/* Date */}
                  <div className="flex w-auto items-center gap-2 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm h-10">
                    <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Date:</span>
                    <DatePicker
                      selected={sessionDate ? parseISO(sessionDate) : new Date()}
                      maxDate={activeModule === 'Add Expense' || activeModule === 'Expense' ? new Date() : undefined}
                      onChange={(date) => {
                        if (!date) return
                        const val = format(date, 'yyyy-MM-dd')
                        const todayStr = new Date().toISOString().split('T')[0]
                        if ((activeModule === 'Add Expense' || activeModule === 'Expense') && val > todayStr) {
                          alert('Expenses cannot be created for future dates.')
                          return
                        }
                        setSessionDate(val)
                        setAddRows(addRows.map(r => ({ ...r, date: val })))
                      }}
                      dateFormat="dd MMM yyyy"
                      popperClassName="z-[99999]"
                      popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                      customInput={
                        <div className="w-full min-w-0 bg-transparent text-xs font-semibold text-slate-900 outline-none cursor-pointer h-full flex items-center select-none">
                          {sessionDate ? format(parseISO(sessionDate), 'dd MMM yyyy') : format(new Date(), 'dd MMM yyyy')}
                        </div>
                      }
                    />
                  </div>

                  {/* Paid From (Desktop) */}
                  {showSessionAccount && !portalMode && (
                    <div className="flex items-center gap-2 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm h-10">
                      <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Account:</span>
                      <select
                        value={sessionAccount}
                        onChange={(e) => setSessionAccount(e.target.value)}
                        className="bg-transparent text-xs font-normal text-slate-900 outline-none cursor-pointer h-full"
                      >
                        {(companyAccountsList && companyAccountsList.length > 0 ? companyAccountsList : DEFAULT_COMPANY_ACCOUNTS).map(acc => (
                          <option key={acc} value={acc}>{acc}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Default Employee (Desktop) */}
                  {showSessionEmployee && !portalMode && !isSelfEntry && (
                    <div className="flex items-center gap-2 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm h-10">
                      <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Default employee:</span>
                      <select
                        value={sessionDefaultEmp}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSessionDefaultEmp(val);
                          if (val) {
                            setAddRows(addRows.map(r => ({ ...r, employeeId: val })));
                          }
                        }}
                        className="bg-transparent text-xs font-normal text-slate-900 outline-none cursor-pointer max-w-[180px] truncate h-full"
                      >
                        <option value="">Select...</option>
                        {sortedEmployees.map(e => {
                          const isMe = e.id === getMyEmpId() || e.email === user?.email;
                          const inactiveTag = !isEmployeeActiveStatus(e.status) ? ' (Inactive)' : '';
                          return (
                            <option key={e.id} value={e.id}>
                              {e.name} {isMe ? '(You)' : ''}{inactiveTag}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {/* Default Payout (Desktop) */}
                  {showSessionPayout && !portalMode && (
                    <div className="flex items-center gap-2 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm h-10">
                      <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Payout:</span>
                      <select
                        value={sessionPayout}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSessionPayout(val);
                          setAddRows(addRows.map(r => ({ ...r, payoutMethod: val })));
                        }}
                        className="bg-transparent text-xs font-normal text-slate-900 outline-none cursor-pointer h-full"
                      >
                        <option value="Immediate">Immediate</option>
                        <option value="With Salary">Monthly</option>
                      </select>
                    </div>
                  )}

                  {/* Reset / Restore Session Button (Desktop) */}
                  <button
                    type="button"
                    onClick={handleClearSession}
                    className="flex items-center justify-center gap-1.5 h-10 px-3 bg-white text-slate-500 hover:text-slate-800 rounded-xl border border-slate-200 shadow-sm transition-colors cursor-pointer"
                    title="Reset / Clear Session"
                  >
                    <RotateCcw size={14} className="text-slate-500" />
                    <span className="text-xs font-semibold text-slate-700">Reset</span>
                  </button>
                </div>

                {/* 3. Mobile Section Header Bar (Stitch dae3df6671fd4c67bd09c109fda69136) */}
                <div className="md:hidden flex items-center justify-between px-1 pt-1 pb-0.5">
                  <div className="flex items-baseline space-x-2">
                    <h2 className="text-base font-bold text-slate-900 tracking-tight font-heading">
                      {activeModule === 'Add Advance' ? 'Advances' : 'Expenses'}
                    </h2>
                    <span className="text-xs font-medium text-slate-500 font-body">
                      ({addRows.length} {addRows.length === 1 ? 'row' : 'rows'})
                    </span>
                    <span className="text-xs font-bold text-slate-700 font-mono bg-slate-100 px-2 py-0.5 rounded-md ml-1">
                      {formatINR(totalExpensesAmount)}
                    </span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <button
                      ref={advanceFieldsButtonRef}
                      type="button"
                      onClick={toggleAdvanceFieldsDropdown}
                      aria-label="More row options"
                      className="p-1.5 text-slate-500 hover:text-slate-700 rounded-lg hover:bg-slate-100 active:scale-95 transition cursor-pointer"
                    >
                      <MoreVertical size={18} />
                    </button>
                  </div>
                </div>

                {/* 4. Desktop Expenses Table Header & Controls Bar */}
                <div className="bg-white rounded-[12px] border border-slate-200/90 overflow-hidden shadow-sm">
                <div className="hidden md:flex px-3 py-2 sm:p-5 border-b border-slate-200/80 items-center justify-between gap-3 sm:flex-row sm:gap-4 bg-slate-50/40 relative z-20">
                  <div className="flex items-center gap-4">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
                      {activeModule === 'Add Advance' ? 'Advances' : 'Expenses'} <span className="text-slate-500 font-medium text-xs sm:text-sm">({addRows.length} rows)</span>
                    </h2>
                  </div>

                  <div className="flex items-center gap-3 w-auto">
                    {/* Show Advance fields Dropdown with Checkboxes & Click Outside Close */}
                    <div className="relative">
                      <button
                        ref={advanceFieldsButtonRef}
                        type="button"
                        onClick={toggleAdvanceFieldsDropdown}
                        className={`flex items-center justify-center gap-2 text-xs font-semibold h-8 w-8 sm:h-auto sm:w-auto p-0 sm:px-3 sm:py-1.5 rounded-lg border transition-all cursor-pointer ${
                          showAdvanceFields || showProjectColumn || (!portalMode && (!showSessionEmployee || !showSessionAccount || !showSessionPayout))
                            ? 'bg-blue-50 border-blue-200 text-blue-700 font-bold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <SlidersHorizontal size={13} className="hidden md:block" />
                        <span className="hidden md:inline">Columns / Options</span>
                        <MoreVertical size={16} className="md:hidden" aria-hidden="true" />
                        <ChevronDown size={13} className={`hidden md:block transition-transform duration-150 ${showAdvanceFieldsDropdown ? 'rotate-180' : ''}`} />
                        <span className="sr-only">Columns and options</span>
                      </button>

                      {showAdvanceFieldsDropdown && createPortal(
                        <div
                          ref={advanceFieldsDropdownRef}
                          style={{
                            position: 'fixed',
                            top: `${advanceFieldsDropdownPos.top}px`,
                            left: `${advanceFieldsDropdownPos.left}px`,
                            zIndex: 99999,
                          }}
                          className="w-64 bg-white border border-slate-200 rounded-xl shadow-2xl p-3 text-xs space-y-2.5 animate-in fade-in zoom-in-95 duration-100 font-body"
                        >
                          <div className="font-bold text-slate-800 border-b border-slate-100 pb-1 text-[11px] uppercase tracking-wider">
                            Toggle visible fields
                          </div>

                          {!portalMode && !isSelfEntry && (
                            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-700 font-medium hover:text-slate-900 select-none">
                              <span className="font-semibold">Employee</span>
                              <input type="checkbox" checked={showSessionEmployee} onChange={(e) => setShowSessionEmployee(e.target.checked)} className="h-4 w-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300" />
                            </label>
                          )}

                          {!portalMode && <>
                            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-700 font-medium hover:text-slate-900 select-none">
                              <span className="font-semibold">Account</span>
                              <input type="checkbox" checked={showSessionAccount} onChange={(e) => setShowSessionAccount(e.target.checked)} className="h-4 w-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300" />
                            </label>

                            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-700 font-medium hover:text-slate-900 select-none pb-2 border-b border-slate-100">
                              <span className="font-semibold">Payout</span>
                              <input type="checkbox" checked={showSessionPayout} onChange={(e) => setShowSessionPayout(e.target.checked)} className="h-4 w-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300" />
                            </label>
                          </>}
                          
                          <label className="flex items-start gap-2.5 cursor-pointer text-slate-700 font-medium hover:text-slate-900 select-none">
                            <input
                              type="checkbox"
                              checked={showAdvanceFields}
                              onChange={(e) => setShowAdvanceFields(e.target.checked)}
                              className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 mt-0.5"
                            />
                            <div>
                              <span className="block font-semibold">Paid To & Advance Ref</span>
                              <span className="text-[10px] text-slate-400 font-normal">Show payment tracking fields</span>
                            </div>
                          </label>

                          <label className="flex items-start gap-2.5 cursor-pointer text-slate-700 font-medium hover:text-slate-900 select-none pt-2 border-t border-slate-100">
                            <input
                              type="checkbox"
                              checked={showProjectColumn}
                              onChange={(e) => setShowProjectColumn(e.target.checked)}
                              className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 mt-0.5"
                            />
                            <div>
                              <span className="block font-semibold">Projects</span>
                              <span className="text-[10px] text-slate-400 font-normal">Show project selector column</span>
                            </div>
                          </label>
                        </div>,
                        document.body
                      )}
                    </div>
                  </div>
                </div>

                {/* 5. High-Density Spreadsheet Table Grid */}
                {(() => {
                  return (
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full table-fixed text-left border-collapse text-xs [&_thead_th]:border-r [&_thead_th]:border-slate-200 [&_tbody_td]:border-r [&_tbody_td]:border-slate-200/80 [&_tr>*:last-child]:border-r-0">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                            <th className="py-2.5 px-1 w-7 text-center">#</th>
                            {(!portalMode && !isSelfEntry) && (
                              <th className="py-2.5 px-1.5 w-40">Employee <span className="text-rose-500">*</span></th>
                            )}
                            <th className="py-2.5 px-1 w-[100px] text-center">Date <span className="text-rose-500">*</span></th>
                            {activeModule === 'Add Advance' && (
                              <th className="py-2.5 px-1 w-[95px] text-center" title="Target payroll month for salary advance deduction">Payroll Month</th>
                            )}
                            <th className="py-2.5 px-1.5 w-[195px]">Category <span className="text-rose-500">*</span></th>
                            {showAdvanceFields && (
                              <th className="py-2.5 px-1.5 w-36">Paid To <span className="text-rose-500">*</span></th>
                            )}
                            <th className="py-2.5 px-1.5 w-24 text-right">Amount (₹) <span className="text-rose-500">*</span></th>
                            {!portalMode && showSessionPayout && <th className="py-2.5 px-1.5 w-24">Payout <span className="text-rose-500">*</span></th>}
                            <th className="py-2.5 px-1.5 w-[220px]">Brief Description</th>
                            {showProjectColumn && (
                              <th className="py-2.5 px-1.5 w-28">Project</th>
                            )}
                            <th className="py-2.5 px-1 w-16 text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60">
                          {addRows.map((row, idx) => {
                            const empInfo = getEmpAvatarInitials(row.employeeId);
                            const catDetails = getCategoryIconDetails(row.category);
                            const CategoryIcon = catDetails.icon;

                            return (
                              <tr key={row.id} className="h-[54px] border-b border-slate-200/80 hover:bg-indigo-50/20 transition-colors group">
                                {/* Row Index */}
                                <td className="bg-slate-50/70 py-1 px-1 text-center text-slate-500 font-bold text-xs w-7">
                                  {idx + 1}
                                </td>

                                {(!portalMode && !isSelfEntry) && (
                                  <td id={`employee-cell-${row.id}`} className="py-1 px-1.5 w-40">
                                    <select
                                      value={row.employeeId || ''}
                                      onChange={(e) => handleRowChange(row.id, 'employeeId', e.target.value)}
                                      disabled={!canChooseEntryEmployee}
                                      className="w-full h-9 bg-white border border-slate-200 rounded-[4px] px-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                                    >
                                      <option value="">Select Employee...</option>
                                      {sortedEmployees.map(e => (
                                        <option key={e.id} value={e.id}>
                                          {e.name} {!isEmployeeActiveStatus(e.status) ? '(Inactive)' : ''}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                )}

                            {(activeModule === 'Add Expense' || activeModule === 'Add Advance') && (
                              <td className="py-1 px-1 w-[100px] text-center">
                                <DatePicker
                                  selected={row.date ? parseISO(row.date) : null}
                                  maxDate={activeModule === 'Add Expense' ? new Date() : undefined}
                                  onChange={(date) => date && handleRowChange(row.id, 'date', format(date, 'yyyy-MM-dd'))}
                                  dateFormat="dd MMM yyyy"
                                  popperClassName="z-[99999]"
                                  popperProps={{ strategy: 'fixed', placement: 'bottom-start' }}
                                  customInput={<div className="flex h-9 w-full cursor-pointer items-center justify-center rounded-[4px] border border-slate-200 bg-white px-1 text-center text-xs font-semibold text-slate-800 outline-none focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500">{row.date ? format(parseISO(row.date), 'dd MMM yyyy') : 'Select'}</div>}
                                />
                              </td>
                            )}

                            {activeModule === 'Add Advance' && (
                              <td className="py-1 px-1 w-[95px] text-center">
                                <input
                                  type="month"
                                  value={row.deductionMonth || getDefaultAdvanceDeductionMonth(row.date)}
                                  onChange={(e) => handleRowChange(row.id, 'deductionMonth', e.target.value)}
                                  className="w-full h-9 bg-white border border-slate-200 rounded-[4px] px-1 text-[11px] font-semibold text-slate-800 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 cursor-pointer text-center"
                                  title="Target payroll deduction month"
                                />
                              </td>
                            )}

                            {/* Category */}
                            <td id={`category-cell-${row.id}`} className="py-1 px-1.5 w-[195px] relative">
                              <div className="w-full rounded-[4px] [&_button]:min-h-9 [&_button]:rounded-[4px] [&_button]:border-slate-200 [&_button:focus]:border-indigo-500">
                                <Dropdown
                                  value={row.category === 'custom' ? '' : row.category}
                                  onChange={(val, e) => {
                                    handleRowChange(row.id, 'category', val);
                                    if (isCategoryPayableToOthers(val)) {
                                      openPaidToPopover(row.id, e?.target);
                                    }
                                    if (isMedicalCategory(val)) {
                                      openMedicalBeneficiaryPopover(row.id, e?.target);
                                    }
                                    if (enableSiteRemarks && isPetrolCategory(val)) {
                                      if (!row.siteName && availableSiteNames.length > 0) {
                                        handleRowChange(row.id, 'siteName', availableSiteNames[0]);
                                      }
                                      openSitePopover(row.id, e?.target);
                                    }
                                  }}
                                  options={getRowCategoryOptions(row.category)}
                                  placeholder="Select Category..."
                                  size="xs"
                                  searchable
                                  allowCustom
                                  panelWidth="w-56"
                                  customActive={row.category === 'custom'}
                                  onAddOther={() => handleRowChange(row.id, 'category', 'custom')}
                                />
                                {row.category === 'custom' && (
                                  <div className="flex items-center gap-1 mt-1">
                                    <input
                                      type="text"
                                      value={row.customCategory || ''}
                                      onChange={(e) => handleRowChange(row.id, 'customCategory', e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault()
                                          saveNewCategory(row.id, row.customCategory)
                                        }
                                      }}
                                      className="w-full bg-white border border-slate-200 rounded-[4px] px-2 py-1 text-xs outline-none focus:border-indigo-500"
                                      placeholder="Type category & hit Enter..."
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      onClick={() => saveNewCategory(row.id, row.customCategory)}
                                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-[4px] text-[10px] shrink-0 transition-colors"
                                      title="Save category to organisation"
                                    >
                                      Save
                                    </button>
                                  </div>
                                )}

                                {/* Sub-badge: Site Name & Vehicle for Petrol / Sitepetrol */}
                                {enableSiteRemarks && isPetrolCategory(row.category) && (
                                  <div className="h-[18px] mt-0.5 flex items-center justify-between gap-1 text-[9.5px] leading-none font-bold text-emerald-900 bg-emerald-50/90 px-1.5 py-0 rounded border border-emerald-200/80 shadow-2xs transition-all">
                                    {/* Left: Site badge (clicking directly on site opens site editor, no separate Change button) */}
                                    <div
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openSitePopover(activeSiteRowId === row.id ? null : row.id, e.currentTarget);
                                      }}
                                      className="flex items-center gap-1 overflow-hidden cursor-pointer hover:opacity-80 flex-shrink min-w-0 leading-none"
                                      title="Click to select / change site"
                                    >
                                      <span className="text-emerald-700 font-semibold shrink-0 text-[9px] leading-none">Site:</span>
                                      <span className="text-emerald-950 font-bold truncate max-w-[80px] text-[9.5px] leading-none">
                                        {row.siteName || (availableSiteNames.length > 0 ? availableSiteNames[0] : 'Select site...')}
                                      </span>
                                    </div>

                                    {/* Right (in place of Change button): Vehicle selector */}
                                    {row.vehicleNo ? (
                                      <div 
                                        className="h-[14px] flex items-center gap-1 bg-white/95 px-1 py-0 rounded border border-emerald-300/90 text-[8.5px] leading-none font-semibold text-slate-800 shrink-0 shadow-2xs"
                                        title={`Vehicle: ${row.vehicleLabel || `${row.vehicleName} - ${row.vehicleNo}`}`}
                                      >
                                        <span 
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openVehiclePopover(activeVehicleRowId === row.id ? null : row.id, e.currentTarget);
                                          }}
                                          className="cursor-pointer hover:text-blue-600 font-mono text-[8.5px] leading-none whitespace-nowrap"
                                        >
                                          {row.vehicleNo}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleSelectVehicle(row.id, null);
                                          }}
                                          className="text-slate-400 hover:text-rose-600 p-0 leading-none shrink-0 cursor-pointer flex items-center"
                                          title="Unselect vehicle"
                                        >
                                          <X size={9} />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openVehiclePopover(activeVehicleRowId === row.id ? null : row.id, e.currentTarget);
                                        }}
                                        className="h-[14px] text-[8.5px] leading-none text-emerald-800 hover:text-emerald-950 bg-white/90 hover:bg-white px-1 py-0 rounded border border-emerald-300/80 font-bold shrink-0 flex items-center gap-0.5 cursor-pointer shadow-2xs transition-colors"
                                        title="Select vehicle (optional)"
                                      >
                                        <Car size={9} className="text-emerald-700" />
                                        <span className="leading-none">+ Veh</span>
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* Sub-badge: Vehicle only if site remarks are disabled but category is petrol */}
                                {!enableSiteRemarks && isPetrolCategory(row.category) && (
                                  <div className="h-[18px] mt-0.5 flex items-center justify-between gap-1 text-[9.5px] leading-none font-bold text-slate-800 bg-slate-50 px-1.5 py-0 rounded border border-slate-200 shadow-2xs">
                                    {row.vehicleNo ? (
                                      <div 
                                        className="h-[14px] flex items-center justify-between w-full gap-1 bg-white px-1 py-0 rounded border border-slate-200 text-[8.5px] leading-none font-medium text-slate-800"
                                        title={`Vehicle: ${row.vehicleLabel || `${row.vehicleName} - ${row.vehicleNo}`}`}
                                      >
                                        <span 
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openVehiclePopover(activeVehicleRowId === row.id ? null : row.id, e.currentTarget);
                                          }}
                                          className="cursor-pointer hover:text-blue-600 font-mono text-[8.5px] leading-none whitespace-nowrap"
                                        >
                                          🚗 {row.vehicleNo}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleSelectVehicle(row.id, null);
                                          }}
                                          className="text-slate-400 hover:text-rose-600 p-0 leading-none shrink-0 cursor-pointer flex items-center"
                                          title="Unselect vehicle"
                                        >
                                          <X size={9} />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openVehiclePopover(activeVehicleRowId === row.id ? null : row.id, e.currentTarget);
                                        }}
                                        className="w-full text-left text-[8.5px] leading-none text-blue-700 hover:text-blue-900 px-1 py-0 rounded font-semibold flex items-center gap-1 cursor-pointer"
                                        title="Select vehicle (optional)"
                                      >
                                        <Car size={9} className="text-blue-600" />
                                        <span className="leading-none">+ Select Vehicle</span>
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* Sub-badge: Medical Claim Beneficiary & Deductibility toggle */}
                                {(isMedicalCategory(row.category) || isMedicalCategory(row.customCategory) || row.isMedical) && (
                                  <div className="mt-1 space-y-0.5">
                                    {/* Beneficiary Pill */}
                                    <div
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openMedicalBeneficiaryPopover(activeMedicalRowId === row.id ? null : row.id, e.currentTarget);
                                      }}
                                      className="h-[20px] flex items-center justify-between gap-1 text-[9.5px] leading-none font-bold bg-rose-50/95 hover:bg-rose-100 text-rose-900 px-1.5 py-0 rounded border border-rose-200/90 shadow-2xs cursor-pointer transition-all group/medbadge"
                                      title="Click to assign or change beneficiary employee"
                                    >
                                      <div className="flex items-center gap-1 overflow-hidden min-w-0">
                                        <HeartPulse size={10} className="text-rose-600 shrink-0" />
                                        <span className="text-rose-700 font-semibold shrink-0 text-[9px]">For:</span>
                                        <span className="text-rose-950 font-bold truncate text-[9.5px]">
                                          {(() => {
                                            const rawBenId = row.beneficiaryEmployeeId || (isSelfEntry ? (row.employeeId !== getMyEmpId() ? row.employeeId : null) : row.employeeId);
                                            const benEmp = employees.find(e => e.id === (rawBenId || row.employeeId));
                                            if (!rawBenId) {
                                              return (isSelfEntry ? `${user?.name || 'Myself'} (Myself)` : 'Select Beneficiary...');
                                            }
                                            if (rawBenId === getMyEmpId()) {
                                              return `${benEmp?.name || user?.name || 'Myself'} (Myself)`;
                                            }
                                            return benEmp ? benEmp.name : (row.beneficiaryEmployeeName || 'Colleague');
                                          })()}
                                        </span>
                                      </div>
                                      <span className="text-[8.5px] text-blue-700 underline font-bold shrink-0 opacity-80 group-hover/medbadge:opacity-100">
                                        {(row.beneficiaryEmployeeId || row.employeeId) ? 'Change' : 'Choose'}
                                      </span>
                                    </div>

                                    {/* Deductibility Toggle */}
                                    <div className="h-[18px] flex items-center justify-between gap-1 text-[9px] leading-none bg-slate-50 px-1.5 py-0 rounded border border-slate-200">
                                      <span className="text-slate-500 font-medium text-[8.5px]">Recovery:</span>
                                      <label className="flex items-center gap-1 cursor-pointer leading-none" title="Whether this medical amount is recovered through monthly payroll deductions">
                                        <input
                                          type="checkbox"
                                          checked={row.isDeductible !== false}
                                          onChange={(e) => handleRowChange(row.id, 'isDeductible', e.target.checked)}
                                          className="h-3 w-3 rounded border-rose-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        <span className={`text-[8.5px] font-bold leading-none ${row.isDeductible !== false ? 'text-blue-700' : 'text-emerald-700'}`}>
                                          {row.isDeductible !== false ? 'Deductible' : 'Company-Paid'}
                                        </span>
                                      </label>
                                    </div>
                                  </div>
                                )}

                                {/* Medical Claim Beneficiary Popover */}
                                {activeMedicalRowId === row.id && createPortal(
                                  <div
                                    ref={medicalPopoverRef}
                                    style={{
                                      position: 'fixed',
                                      top: `${medicalPopoverPos.top}px`,
                                      left: `${medicalPopoverPos.left}px`,
                                      zIndex: 9999,
                                      maxHeight: `min(460px, calc(100vh - ${medicalPopoverPos.top}px - 16px))`,
                                      overflowY: 'auto'
                                    }}
                                    className="w-88 bg-white border border-slate-200 rounded-xl shadow-2xl p-3 text-xs space-y-2.5 animate-in fade-in zoom-in-95 duration-150 font-body"
                                  >
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5 px-0.5">
                                      <div className="flex items-center gap-1.5">
                                        <HeartPulse size={14} className="text-rose-600 shrink-0" />
                                        <span className="text-[11px] font-bold text-slate-800 font-heading">
                                          Medical Claim Beneficiary
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => { setActiveMedicalRowId(null); setMedicalSearchTerm(''); }}
                                        className="text-slate-400 hover:text-slate-600 p-0.5 rounded hover:bg-slate-100 cursor-pointer"
                                      >
                                        <X size={13} />
                                      </button>
                                    </div>

                                    {/* Current Selection & Quick Set to Myself */}
                                    <div className="flex items-center justify-between bg-rose-50/70 border border-rose-200/80 rounded-lg p-2">
                                      <div className="min-w-0 pr-2">
                                        <span className="text-[10px] uppercase font-bold text-rose-700 block tracking-wider">Beneficiary Staff Member</span>
                                        <span className="text-xs font-bold text-slate-900 truncate block">
                                          {(() => {
                                            const rawBenId = row.beneficiaryEmployeeId || (isSelfEntry ? (row.employeeId !== getMyEmpId() ? row.employeeId : null) : row.employeeId);
                                            const benEmp = employees.find(e => e.id === (rawBenId || row.employeeId));
                                            if (!rawBenId) return (isSelfEntry ? `${user?.name || 'Myself'} (Myself)` : 'None selected');
                                            return `${benEmp ? benEmp.name : (row.beneficiaryEmployeeName || 'Colleague')}${rawBenId === getMyEmpId() ? ' (Myself)' : ''}`;
                                          })()}
                                        </span>
                                      </div>
                                      {getMyEmpId() && ((row.beneficiaryEmployeeId && row.beneficiaryEmployeeId !== getMyEmpId()) || (row.employeeId && row.employeeId !== getMyEmpId())) && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            handleRowChange(row.id, 'beneficiaryEmployeeId', '');
                                            handleRowChange(row.id, 'beneficiaryEmployeeName', '');
                                            handleRowChange(row.id, 'paidTo', '');
                                            handleRowChange(row.id, 'paidToName', '');
                                            handleRowChange(row.id, 'paidToType', null);
                                            if (isSelfEntry) {
                                              handleRowChange(row.id, 'employeeId', getMyEmpId());
                                              handleRowChange(row.id, 'paidByEmployeeId', getMyEmpId());
                                            }
                                            setActiveMedicalRowId(null);
                                            setMedicalSearchTerm('');
                                          }}
                                          className="text-[10px] font-bold text-blue-600 bg-white hover:bg-blue-50 border border-blue-200 px-2 py-1 rounded-md transition-colors shrink-0 cursor-pointer"
                                        >
                                          Set to Myself
                                        </button>
                                      )}
                                    </div>

                                    {/* Deductibility Toggle in Popover */}
                                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 space-y-1">
                                      <span className="text-[10px] uppercase font-bold text-slate-600 block tracking-wider">Payroll Recovery</span>
                                      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                                        <button
                                          type="button"
                                          onClick={() => handleRowChange(row.id, 'isDeductible', true)}
                                          className={`py-1.5 px-2 rounded-md text-center transition-all text-[11px] font-semibold cursor-pointer ${
                                            row.isDeductible !== false
                                              ? 'bg-blue-600 text-white font-bold shadow-xs'
                                              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                                          }`}
                                        >
                                          ✓ Deductible
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleRowChange(row.id, 'isDeductible', false)}
                                          className={`py-1.5 px-2 rounded-md text-center transition-all text-[11px] font-semibold cursor-pointer ${
                                            row.isDeductible === false
                                              ? 'bg-emerald-600 text-white font-bold shadow-xs'
                                              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                                          }`}
                                        >
                                          🏥 Company-Paid
                                        </button>
                                      </div>
                                      <p className="text-[9.5px] text-slate-500 pt-0.5 leading-snug">
                                        {row.isDeductible !== false
                                          ? 'Deducted from the beneficiary employee\'s monthly salary slip.'
                                          : 'Company healthcare grant. Bypasses salary deduction recovery.'}
                                      </p>
                                    </div>

                                    {/* Search Input */}
                                    <div className="space-y-1 pt-1">
                                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                        Choose Beneficiary Colleague
                                      </label>
                                      <div className="relative">
                                        <Search size={12} className="absolute left-2.5 top-2.5 text-slate-400" />
                                        <input
                                          type="text"
                                          value={medicalSearchTerm}
                                          onChange={(e) => setMedicalSearchTerm(e.target.value)}
                                          placeholder="Search by name or designation..."
                                          className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-7 pr-2.5 py-1.5 text-xs outline-none focus:border-blue-500 focus:bg-white"
                                          autoFocus
                                        />
                                      </div>
                                    </div>

                                    {/* 2-Column Grid Layout of Active Employees */}
                                    <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1 py-1 pr-1 slim-scrollbar">
                                      {sortedEmployees
                                        .filter(e => {
                                          const isActive = (e.status || 'Active').toLowerCase() === 'active';
                                          const term = (medicalSearchTerm || '').toLowerCase();
                                          const matchesSearch = !term ||
                                            e.name.toLowerCase().includes(term) ||
                                            (e.designation || '').toLowerCase().includes(term);
                                          return isActive && matchesSearch;
                                        })
                                        .map(e => {
                                          const currentBenId = row.beneficiaryEmployeeId || (isSelfEntry ? (row.employeeId !== getMyEmpId() ? row.employeeId : getMyEmpId()) : row.employeeId);
                                          const isSelected = currentBenId === e.id;
                                          const isMe = e.id === getMyEmpId();
                                          return (
                                            <button
                                              key={e.id}
                                              type="button"
                                              onClick={() => {
                                                if (isMe) {
                                                  handleRowChange(row.id, 'beneficiaryEmployeeId', '');
                                                  handleRowChange(row.id, 'beneficiaryEmployeeName', '');
                                                  handleRowChange(row.id, 'paidTo', '');
                                                  handleRowChange(row.id, 'paidToName', '');
                                                  handleRowChange(row.id, 'paidToType', null);
                                                  if (isSelfEntry) {
                                                    handleRowChange(row.id, 'employeeId', getMyEmpId());
                                                    handleRowChange(row.id, 'paidByEmployeeId', getMyEmpId());
                                                  }
                                                } else {
                                                  handleRowChange(row.id, 'beneficiaryEmployeeId', e.id);
                                                  handleRowChange(row.id, 'beneficiaryEmployeeName', e.name);
                                                  handleRowChange(row.id, 'paidTo', e.id);
                                                  handleRowChange(row.id, 'paidToName', e.name);
                                                  handleRowChange(row.id, 'paidToType', 'employee');
                                                  if (isSelfEntry) {
                                                    handleRowChange(row.id, 'employeeId', getMyEmpId());
                                                    handleRowChange(row.id, 'paidByEmployeeId', getMyEmpId());
                                                  } else {
                                                    if (!row.employeeId) handleRowChange(row.id, 'employeeId', e.id);
                                                  }
                                                }
                                                setActiveMedicalRowId(null);
                                                setMedicalSearchTerm('');
                                              }}
                                              className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-[11px] font-semibold cursor-pointer ${
                                                isSelected
                                                  ? 'bg-rose-50 text-rose-700 font-bold border border-rose-200'
                                                  : 'text-slate-700 hover:bg-slate-100 border border-slate-100'
                                              }`}
                                            >
                                              <div className="truncate min-w-0">
                                                <span className="truncate block">{e.name}</span>
                                                {isMe && <span className="text-[9px] text-blue-600 block leading-tight font-medium">(Myself)</span>}
                                              </div>
                                              {isSelected && <Check size={12} className="text-rose-600 shrink-0" />}
                                            </button>
                                          );
                                        })}
                                    </div>
                                  </div>,
                                  document.body
                                )}

                                {/* 2-Column Searchable Site Popup */}
                                {activeSiteRowId === row.id && createPortal(
                                  <div
                                    ref={sitePopoverRef}
                                    style={{
                                      position: 'fixed',
                                      top: `${sitePopoverPos.top}px`,
                                      left: `${sitePopoverPos.left}px`,
                                      zIndex: 9999,
                                      maxHeight: `min(460px, calc(100vh - ${sitePopoverPos.top}px - 16px))`,
                                      overflowY: 'auto'
                                    }}
                                    className="w-80 bg-white border border-slate-200 rounded-xl shadow-2xl p-3 text-xs space-y-2 animate-in fade-in zoom-in-95 duration-150 font-body"
                                  >
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5 px-0.5">
                                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider font-heading">
                                        Select Site / Branch
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => { setActiveSiteRowId(null); setSiteSearchTerm(''); }}
                                        className="text-slate-400 hover:text-slate-600 p-0.5 rounded hover:bg-slate-100"
                                      >
                                        <X size={13} />
                                      </button>
                                    </div>

                                    {/* Search by type input */}
                                    <div className="relative">
                                      <Search size={12} className="absolute left-2.5 top-2 text-slate-400" />
                                      <input
                                        type="text"
                                        value={siteSearchTerm}
                                        onChange={(e) => setSiteSearchTerm(e.target.value)}
                                        placeholder="Type to search site..."
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-7 pr-2.5 py-1 text-xs outline-none focus:border-emerald-500 focus:bg-white font-body"
                                        autoFocus
                                      />
                                    </div>

                                    {/* 2-Column Grid Layout of Configured Sites */}
                                    <div className="max-h-44 overflow-y-auto grid grid-cols-2 gap-1 py-1 pr-1 slim-scrollbar">
                                      {availableSiteNames
                                        .filter(site => site.toLowerCase().includes((siteSearchTerm || '').toLowerCase()))
                                        .map(site => (
                                          <button
                                            key={site}
                                            type="button"
                                            onClick={() => {
                                              handleRowChange(row.id, 'siteName', site);
                                              setActiveSiteRowId(null);
                                              setSiteSearchTerm('');
                                              setIsCustomSiteActive(false);
                                            }}
                                            className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-[11px] leading-[12px] font-semibold ${
                                              row.siteName === site
                                                ? 'bg-emerald-50 text-emerald-700 font-bold border border-emerald-200'
                                                : 'text-slate-700 hover:bg-slate-100 border border-slate-100'
                                            }`}
                                          >
                                            <span className="truncate leading-[12px]">{site}</span>
                                            {row.siteName === site && <Check size={12} className="text-emerald-600 shrink-0" />}
                                          </button>
                                        ))}
                                      {availableSiteNames.filter(site => site.toLowerCase().includes((siteSearchTerm || '').toLowerCase())).length === 0 && (
                                        <div className="col-span-2 py-3 text-center text-[11px] text-slate-400">
                                          No matching sites found
                                        </div>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => setIsCustomSiteActive(prev => !prev)}
                                      className="w-full text-left px-2 py-1 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors text-xs font-bold border-t border-slate-100 pt-1.5"
                                    >
                                      + Add Other Site...
                                    </button>

                                    {isCustomSiteActive && (
                                      <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-100">
                                        <input
                                          type="text"
                                          value={row.customSiteName || ''}
                                          onChange={(e) => handleRowChange(row.id, 'customSiteName', e.target.value)}
                                          placeholder="Enter site name..."
                                          className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-emerald-500 font-body"
                                          autoFocus
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              const customVal = (row.customSiteName || '').trim();
                                              if (customVal) {
                                                handleRowChange(row.id, 'siteName', customVal);
                                              }
                                              setActiveSiteRowId(null);
                                              setSiteSearchTerm('');
                                              setIsCustomSiteActive(false);
                                            }
                                          }}
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const customVal = (row.customSiteName || '').trim();
                                            if (customVal) {
                                              handleRowChange(row.id, 'siteName', customVal);
                                            }
                                            setActiveSiteRowId(null);
                                            setSiteSearchTerm('');
                                            setIsCustomSiteActive(false);
                                          }}
                                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[10px] shrink-0"
                                        >
                                          Save
                                        </button>
                                      </div>
                                    )}
                                  </div>,
                                  document.body
                                )}

                                {/* Vehicle Selector Popover via Portal */}
                                {activeVehicleRowId === row.id && createPortal(
                                  <div
                                    ref={vehiclePopoverRef}
                                    style={{
                                      position: 'fixed',
                                      top: `${vehiclePopoverPos.top}px`,
                                      left: `${vehiclePopoverPos.left}px`,
                                      zIndex: 9999,
                                      maxHeight: `min(460px, calc(100vh - ${vehiclePopoverPos.top}px - 16px))`,
                                      overflowY: 'auto'
                                    }}
                                    className="w-80 bg-white border border-slate-200 rounded-xl shadow-2xl p-3 text-xs space-y-2 animate-in fade-in zoom-in-95 duration-150 font-body"
                                  >
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5 px-0.5">
                                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider font-heading flex items-center gap-1.5">
                                        <Car size={13} className="text-blue-600" /> Select Vehicle
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => { setActiveVehicleRowId(null); setVehicleSearchTerm(''); }}
                                        className="text-slate-400 hover:text-slate-600 p-0.5 rounded hover:bg-slate-100 cursor-pointer"
                                      >
                                        <X size={13} />
                                      </button>
                                    </div>

                                    {/* Search vehicle input */}
                                    <div className="relative">
                                      <Search size={12} className="absolute left-2.5 top-2 text-slate-400" />
                                      <input
                                        type="text"
                                        value={vehicleSearchTerm}
                                        onChange={(e) => setVehicleSearchTerm(e.target.value)}
                                        placeholder="Search vehicle name or number..."
                                        className="h-9 w-full bg-slate-50 border border-slate-200 rounded-lg pl-7 pr-2.5 py-1 text-xs outline-none focus:border-blue-500 focus:bg-white font-body"
                                        autoFocus
                                      />
                                    </div>

                                    {/* Clear / Unselect Button */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleSelectVehicle(row.id, null);
                                        setActiveVehicleRowId(null);
                                        setVehicleSearchTerm('');
                                      }}
                                      className="w-full text-left px-2 py-1.5 rounded-lg text-[11px] leading-[12px] font-semibold text-rose-600 hover:bg-rose-50 border border-dashed border-rose-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                                    >
                                      <X size={12} />
                                      <span className="leading-[12px]">None (Unselect Vehicle)</span>
                                    </button>

                                    {/* Registered Fleet Vehicles list */}
                                    <div className="max-h-48 overflow-y-auto space-y-1 py-1 pr-1 slim-scrollbar">
                                      {vehicleOptions
                                        .filter(v => {
                                          const term = (vehicleSearchTerm || '').toLowerCase().trim()
                                          if (!term) return true
                                          return v.label.toLowerCase().includes(term) || (v.name && v.name.toLowerCase().includes(term)) || (v.number && v.number.toLowerCase().includes(term))
                                        })
                                        .map(v => {
                                          const isSelected = row.vehicleId === v.id || (row.vehicleNo && row.vehicleNo === v.number)
                                          return (
                                            <button
                                              key={v.id}
                                              type="button"
                                              onClick={() => {
                                                handleSelectVehicle(row.id, v);
                                                setActiveVehicleRowId(null);
                                                setVehicleSearchTerm('');
                                                setIsCustomVehicleActive(false);
                                              }}
                                              className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-[11px] leading-[12px] font-semibold cursor-pointer ${
                                                isSelected
                                                  ? 'bg-blue-50 text-blue-700 font-bold border border-blue-200'
                                                  : 'text-slate-700 hover:bg-slate-100 border border-slate-100'
                                              }`}
                                            >
                                              <div className="flex items-center gap-1.5 overflow-hidden">
                                                <Car size={12} className={isSelected ? 'text-blue-600 shrink-0' : 'text-slate-400 shrink-0'} />
                                                <span className="truncate font-mono leading-[12px]">{v.label}</span>
                                              </div>
                                              {isSelected && <Check size={12} className="text-blue-600 shrink-0" />}
                                            </button>
                                          )
                                        })}
                                      {vehicleOptions.filter(v => {
                                        const term = (vehicleSearchTerm || '').toLowerCase().trim()
                                        if (!term) return true
                                        return v.label.toLowerCase().includes(term) || (v.name && v.name.toLowerCase().includes(term)) || (v.number && v.number.toLowerCase().includes(term))
                                      }).length === 0 && (
                                        <div className="py-3 text-center text-[11px] text-slate-400 font-body">
                                          No registered vehicles matching search
                                        </div>
                                      )}
                                    </div>

                                    {/* Add Custom Vehicle Option */}
                                    <button
                                      type="button"
                                      onClick={() => setIsCustomVehicleActive(prev => !prev)}
                                      className="w-full text-left px-2 py-1 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors text-xs font-bold border-t border-slate-100 pt-1.5 cursor-pointer font-heading"
                                    >
                                      + Enter Custom Vehicle No...
                                    </button>

                                    {isCustomVehicleActive && (
                                      <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-100">
                                        <input
                                          type="text"
                                          value={row.customVehicleNo || ''}
                                          onChange={(e) => {
                                            const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                                            handleRowChange(row.id, 'customVehicleNo', clean)
                                          }}
                                          placeholder="e.g. TN38AB1234"
                                          className="h-9 w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-blue-500 font-mono"
                                          autoFocus
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              const clean = (row.customVehicleNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
                                              if (clean) {
                                                handleSelectVehicle(row.id, { id: null, name: '', number: clean, label: clean });
                                              }
                                              setActiveVehicleRowId(null);
                                              setVehicleSearchTerm('');
                                              setIsCustomVehicleActive(false);
                                            }
                                          }}
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const clean = (row.customVehicleNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
                                            if (clean) {
                                              handleSelectVehicle(row.id, { id: null, name: '', number: clean, label: clean });
                                            }
                                            setActiveVehicleRowId(null);
                                            setVehicleSearchTerm('');
                                            setIsCustomVehicleActive(false);
                                          }}
                                          className="h-9 px-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[10px] shrink-0 cursor-pointer font-heading"
                                        >
                                          Save
                                        </button>
                                      </div>
                                    )}
                                  </div>,
                                  document.body
                                )}

                                {/* Sub-badge: [Source] → [Chosen Recipient] with -2px spacing */}
                                {isCategoryPayableToOthers(row.category) && (
                                  <div
                                    onClick={(e) => openPaidToPopover(activePaidToRowId === row.id ? null : row.id, e.currentTarget)}
                                    className="mt-[-2px] flex items-center justify-between gap-1.5 text-[10px] font-bold text-blue-900 bg-blue-50/90 hover:bg-blue-100/90 px-2 py-0.5 rounded-md border border-blue-200/80 shadow-2xs cursor-pointer transition-all group/badge"
                                    title="Click to configure source & recipient"
                                  >
                                    <div className="flex items-center gap-1.5 overflow-hidden">
                                      {(() => {
                                        const isCompany = row.paymentSource === 'company_account' || (!row.paymentSource && activeModule === 'Add Advance');
                                        const sourceName = isCompany
                                          ? (row.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Bank A/c')
                                          : (() => {
                                              const giverId = row.fromEmployeeId || row.employeeId;
                                              const mainEmp = employees.find((employee) => employee.id === giverId);
                                              return mainEmp ? mainEmp.name : (giverId || 'Employee');
                                            })();
                                        const recipientName = (() => {
                                          if (row.paidToType === 'custom' && row.paidToCustomName) return row.paidToCustomName;
                                          if (row.paidTo) {
                                            const emp = employees.find(e => e.id === row.paidTo || e.name === row.paidTo);
                                            return emp ? emp.name : row.paidTo;
                                          }
                                          if (isCompany && row.employeeId) {
                                            const emp = employees.find(e => e.id === row.employeeId);
                                            return emp ? emp.name : row.employeeId;
                                          }
                                          return 'Select recipient...';
                                        })();

                                        return (
                                          <>
                                            <span className="text-slate-700 font-semibold truncate max-w-[85px] flex items-center gap-1" title={`Source: ${sourceName}`}>
                                              <span className="text-[10px] shrink-0">{isCompany ? '🏦' : '👤'}</span>
                                              <span className="truncate">{sourceName}</span>
                                            </span>
                                            <span className="text-blue-600 font-extrabold shrink-0">→</span>
                                            <span className="text-blue-900 font-bold truncate max-w-[95px] flex items-center gap-1" title={`Recipient: ${recipientName}`}>
                                              <span className="text-[10px] shrink-0">👤</span>
                                              <span className="truncate">{recipientName}</span>
                                            </span>
                                          </>
                                        );
                                      })()}
                                    </div>
                                    <span className="text-[9px] text-blue-600 opacity-70 group-hover/badge:opacity-100 font-bold underline shrink-0">
                                      {row.paidTo || row.paidToCustomName ? 'Change' : 'Choose'}
                                    </span>
                                  </div>
                                )}

                                {/* Config Popover: Source (Company Account vs Employee) & Recipient */}
                                {activePaidToRowId === row.id && createPortal(
                                  <div
                                    ref={paidToPopoverRef}
                                    style={{
                                      position: 'fixed',
                                      top: `${paidToPopoverPos.top}px`,
                                      left: `${paidToPopoverPos.left}px`,
                                      zIndex: 9999,
                                      maxHeight: `min(460px, calc(100vh - ${paidToPopoverPos.top}px - 16px))`,
                                      overflowY: 'auto'
                                    }}
                                    className="w-88 bg-white border border-slate-200 rounded-xl shadow-2xl p-3 text-xs space-y-2.5 animate-in fade-in zoom-in-95 duration-150 font-body"
                                  >
                                    {(() => {
                                      const isCompany = row.paymentSource === 'company_account' || (!row.paymentSource && activeModule === 'Add Advance');
                                      return (
                                        <>
                                          <div className="flex items-center justify-between border-b border-slate-100 pb-1.5 px-0.5">
                                            <div className="flex items-center gap-1.5">
                                              <span className="text-[11px] font-bold text-slate-800 font-heading">
                                                Payment Flow & Recipient
                                              </span>
                                              {isCompany && (
                                                <span className="text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded font-heading">
                                                  Pure Advance
                                                </span>
                                              )}
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => { setActivePaidToRowId(null); setPaidToSearchTerm(''); }}
                                              className="text-slate-400 hover:text-slate-600 p-0.5 rounded hover:bg-slate-100 cursor-pointer"
                                            >
                                              <X size={13} />
                                            </button>
                                          </div>

                                          {/* Step 1: Paid From (Source of Funds) */}
                                          <div>
                                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                              1. Paid From (Source of Funds)
                                            </label>
                                            <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded-lg text-xs font-semibold">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  handleRowChange(row.id, 'paymentSource', 'company_account');
                                                  if (!row.companyAccount) {
                                                    handleRowChange(row.id, 'companyAccount', sessionAccount || companyAccountsList?.[0] || 'Main Bank Account');
                                                  }
                                                }}
                                                className={`py-1 px-2 rounded-md text-center transition-all flex items-center justify-center gap-1.5 text-[11px] cursor-pointer ${
                                                  isCompany
                                                    ? 'bg-white text-blue-700 font-bold shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                                }`}
                                              >
                                                <span>🏦</span>
                                                <span>Company Bank A/c</span>
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  handleRowChange(row.id, 'paymentSource', 'employee');
                                                  if (!row.fromEmployeeId && row.employeeId) {
                                                    handleRowChange(row.id, 'fromEmployeeId', row.employeeId);
                                                  }
                                                }}
                                                className={`py-1 px-2 rounded-md text-center transition-all flex items-center justify-center gap-1.5 text-[11px] cursor-pointer ${
                                                  !isCompany
                                                    ? 'bg-white text-blue-700 font-bold shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                                }`}
                                              >
                                                <span>👤</span>
                                                <span>Employee</span>
                                              </button>
                                            </div>

                                            {/* If Company Bank A/c: Accounts Grid / Selector */}
                                            {isCompany ? (
                                              <div className="mt-1.5 space-y-1">
                                                <div className="flex items-center justify-between text-[10px]">
                                                  <span className="text-slate-500 font-medium">Select Company Bank Account:</span>
                                                  <span className="text-[9.5px] text-emerald-600 font-semibold">✓ Zero Company Expense</span>
                                                </div>
                                                <select
                                                  value={row.companyAccount || sessionAccount || companyAccountsList?.[0] || 'Main Bank Account'}
                                                  onChange={(e) => handleRowChange(row.id, 'companyAccount', e.target.value)}
                                                  className="w-full h-8 bg-white border border-slate-200 rounded-lg px-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                                >
                                                  {(companyAccountsList && companyAccountsList.length > 0 ? companyAccountsList : DEFAULT_COMPANY_ACCOUNTS).map(acc => (
                                                    <option key={acc} value={acc}>{acc}</option>
                                                  ))}
                                                </select>
                                              </div>
                                            ) : (
                                              /* If Employee: Giver Employee Selector */
                                              <div className="mt-1.5 space-y-1">
                                                <span className="text-[10px] text-slate-500 font-medium block">
                                                  Given by (Payer Employee):
                                                </span>
                                                <select
                                                  value={row.fromEmployeeId || row.employeeId || ''}
                                                  onChange={(e) => handleRowChange(row.id, 'fromEmployeeId', e.target.value)}
                                                  className="w-full h-8 bg-white border border-slate-200 rounded-lg px-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                                >
                                                  <option value="">Select Payer Employee...</option>
                                                  {sortedEmployees.map(e => (
                                                    <option key={e.id} value={e.id}>
                                                      {e.name} {!isEmployeeActiveStatus(e.status) ? '(Inactive)' : ''}
                                                    </option>
                                                  ))}
                                                </select>
                                              </div>
                                            )}
                                          </div>

                                          {/* Step 2: Recipient (Sub-Contractor or Employee) */}
                                          {(() => {
                                            const isSubRow = isSubcontractorCategory(row.category) || isSubcontractorCategory(row.customCategory)
                                            const subOpts = isSubRow ? buildSubcontractorOptions(row.paidToCustomName) : []
                                            const filteredSubOpts = subOpts.filter((o) =>
                                              o.label.toLowerCase().includes((paidToSearchTerm || '').toLowerCase())
                                            )
                                            return (
                                              <div className="border-t border-slate-100 pt-2">
                                                <div className="flex items-center justify-between mb-1">
                                                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                    {isSubRow ? '2. Paid To (Active Sub-Contractor)' : '2. Received By (Recipient Employee)'}
                                                  </label>
                                                  {(isSubRow ? row.paidToCustomName : row.paidTo) && (
                                                    <span className="text-[10px] font-bold text-blue-600 truncate max-w-[140px]">
                                                      {isSubRow
                                                        ? row.paidToCustomName
                                                        : (employees.find(e => e.id === row.paidTo)?.name || row.paidTo)}
                                                    </span>
                                                  )}
                                                </div>

                                                {/* Search Input */}
                                                <div className="relative mb-1.5">
                                                  <Search size={12} className="absolute left-2.5 top-2 text-slate-400" />
                                                  <input
                                                    type="text"
                                                    value={paidToSearchTerm}
                                                    onChange={(e) => setPaidToSearchTerm(e.target.value)}
                                                    placeholder={isSubRow ? 'Search active sub-contractors...' : 'Type to search employee...'}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-7 pr-2.5 py-1 text-xs outline-none focus:border-blue-500 focus:bg-white"
                                                    autoFocus
                                                  />
                                                </div>

                                                {/* 2-Column Grid Layout */}
                                                <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1 py-1 pr-1 slim-scrollbar">
                                                  {isSubRow ? (
                                                    filteredSubOpts.length === 0 ? (
                                                      <div className="col-span-2 py-3 text-center text-[11px] text-slate-400 italic">
                                                        No active sub-contractors match. Use "+ Add Other Name..." below.
                                                      </div>
                                                    ) : (
                                                      filteredSubOpts.map((opt) => (
                                                        <button
                                                          key={opt.id || opt.value}
                                                          type="button"
                                                          onClick={() => {
                                                            setAddRows(addRows.map(r => r.id === row.id ? {
                                                              ...r,
                                                              paidTo: '',
                                                              paidToType: 'custom',
                                                              paidToCustomName: opt.value,
                                                              subcontractorId: opt.id || ''
                                                            } : r));
                                                            setActivePaidToRowId(null);
                                                            setPaidToSearchTerm('');
                                                          }}
                                                          className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-[11px] font-semibold cursor-pointer ${
                                                            (row.paidToCustomName || '').toLowerCase() === opt.value.toLowerCase()
                                                              ? 'bg-blue-50 text-blue-700 font-bold border border-blue-200'
                                                              : 'text-slate-700 hover:bg-slate-100 border border-slate-100'
                                                          }`}
                                                        >
                                                          <span className="truncate">{opt.label}</span>
                                                          {(row.paidToCustomName || '').toLowerCase() === opt.value.toLowerCase() && (
                                                            <Check size={12} className="text-blue-600 shrink-0" />
                                                          )}
                                                        </button>
                                                      ))
                                                    )
                                                  ) : (
                                                    employees
                                                      .filter(e => {
                                                        const isActive = (e.status || 'Active').toLowerCase() === 'active';
                                                        const selfExpenseEmployeeId = activeModule === 'Add Expense' && expenseMode === 'self' ? getMyEmpId() : '';
                                                        const payerId = !isCompany ? (row.fromEmployeeId || row.employeeId) : null;
                                                        const notPayerEmp = !payerId || (e.id !== payerId && e.name !== payerId);
                                                        const notSelfExpenseEmployee = !selfExpenseEmployeeId || e.id !== selfExpenseEmployeeId;
                                                        const matchesSearch = e.name.toLowerCase().includes((paidToSearchTerm || '').toLowerCase());
                                                        return isActive && notPayerEmp && notSelfExpenseEmployee && matchesSearch;
                                                      })
                                                      .map(e => (
                                                        <button
                                                          key={e.id}
                                                          type="button"
                                                          onClick={() => {
                                                            setAddRows(addRows.map(r => r.id === row.id ? { ...r, paidTo: e.id, paidToType: 'employee', paidToCustomName: '' } : r));
                                                            setActivePaidToRowId(null);
                                                            setPaidToSearchTerm('');
                                                          }}
                                                          className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-[11px] font-semibold cursor-pointer ${
                                                            row.paidTo === e.id
                                                              ? 'bg-blue-50 text-blue-700 font-bold border border-blue-200'
                                                              : 'text-slate-700 hover:bg-slate-100 border border-slate-100'
                                                          }`}
                                                        >
                                                          <span className="truncate">{e.name}</span>
                                                          {row.paidTo === e.id && <Check size={12} className="text-blue-600 shrink-0" />}
                                                        </button>
                                                      ))
                                                  )}
                                                </div>

                                                <button
                                                  type="button"
                                                  onClick={() => handleRowChange(row.id, 'paidToType', 'custom')}
                                                  className="w-full text-left px-2 py-1 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors text-xs font-bold border-t border-slate-100 pt-1.5 cursor-pointer"
                                                >
                                                  {isSubRow ? '+ Add Sub-Contractor Name...' : '+ Add Other Name...'}
                                                </button>

                                                {row.paidToType === 'custom' && (
                                                  <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-100">
                                                    <input
                                                      type="text"
                                                      value={row.paidToCustomName || ''}
                                                      onChange={(e) => handleRowChange(row.id, 'paidToCustomName', e.target.value)}
                                                      placeholder={isSubRow ? 'Type contractor name & save...' : 'Enter recipient name...'}
                                                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-blue-500"
                                                      autoFocus
                                                    />
                                                    <button
                                                      type="button"
                                                      onClick={async () => {
                                                        if (isSubRow && row.paidToCustomName?.trim()) {
                                                          await quickAddSubcontractorName(row.paidToCustomName.trim())
                                                        }
                                                        setActivePaidToRowId(null);
                                                        setPaidToSearchTerm('');
                                                      }}
                                                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[10px] shrink-0 cursor-pointer font-heading"
                                                    >
                                                      Save
                                                    </button>
                                                  </div>
                                                )}
                                              </div>
                                            )
                                          })()}
                                        </>
                                      );
                                    })()}
                                  </div>,
                                  document.body
                                )}
                              </div>
                            </td>

                            {/* Paid To (Conditional) */}
                            {showAdvanceFields && (
                              <td id={`paid-to-cell-${row.id}`} className="py-1 px-1.5 w-36">
                                <PaidToDropdown rowId={row.id} row={row} isMobile={false} />
                              </td>
                            )}

                            {/* Amount */}
                            <td className="py-1 px-1.5 w-24">
                              <input
                                type="number"
                                value={row.amount}
                                onChange={(e) => handleRowChange(row.id, 'amount', e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && idx === addRows.length - 1) {
                                    e.preventDefault()
                                    handleAddRow()
                                  }
                                }}
                                placeholder="0.00"
                                className="w-full h-9 bg-white border border-slate-200 rounded-[4px] px-2 text-xs font-bold text-right text-slate-900 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                              />
                            </td>

                            {!portalMode && showSessionPayout && (
                              <td className="py-1 px-1.5 w-24">
                                <select
                                  value={row.payoutMethod}
                                  onChange={(e) => handleRowChange(row.id, 'payoutMethod', e.target.value)}
                                  className="w-full h-9 bg-white border border-slate-200 rounded-[4px] px-1 text-xs font-normal text-slate-800 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                                >
                                  <option value="Immediate">Immediate</option>
                                  <option value="With Salary">Monthly</option>
                                </select>
                              </td>
                            )}

                            {/* Brief description */}
                            <td className="py-1 px-1.5 w-[220px]">
                              <input
                                type="text"
                                value={row.reason}
                                onChange={(e) => handleRowChange(row.id, 'reason', e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && idx === addRows.length - 1) {
                                    e.preventDefault()
                                    handleAddRow()
                                  }
                                }}
                                placeholder="Brief description..."
                                className="w-full h-9 bg-white border border-slate-200 rounded-[4px] px-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                              />
                              {activeModule === 'Add Expense' && !(isMedicalCategory(row.category) || isMedicalCategory(row.customCategory) || row.isMedical) && (
                                <div className="mt-1 flex items-center justify-between gap-1.5 px-1">
                                  <label
                                    className="inline-flex items-center gap-1 cursor-pointer text-[10px] font-medium text-slate-600 hover:text-slate-900"
                                    title="Record company-paid expense details and deduct from employee's final salary payable"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={row.isDeductible === true}
                                      onChange={(e) => {
                                        const checked = e.target.checked
                                        handleRowChange(row.id, 'isDeductible', checked)
                                        if (checked && !row.deductionMonth) {
                                          handleRowChange(row.id, 'deductionMonth', getDefaultAdvanceDeductionMonth(row.date))
                                        }
                                      }}
                                      className="h-3 w-3 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    <span className={row.isDeductible === true ? 'font-bold text-amber-700' : ''}>
                                      Deduct from Payable
                                    </span>
                                  </label>
                                  {row.isDeductible === true && (
                                    <input
                                      type="month"
                                      value={row.deductionMonth || getDefaultAdvanceDeductionMonth(row.date)}
                                      onChange={(e) => handleRowChange(row.id, 'deductionMonth', e.target.value)}
                                      className="h-5 rounded border border-amber-300 bg-amber-50/60 px-1 text-[9.5px] font-mono font-semibold text-amber-800 outline-none cursor-pointer"
                                      title="Target payroll deduction month"
                                    />
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Project (Optional - Conditional) */}
                            {showProjectColumn && (
                              <td className="py-1 px-1.5 w-28">
                                <select
                                  value={row.project}
                                  onChange={(e) => handleRowChange(row.id, 'project', e.target.value)}
                                  className="w-full h-9 bg-white border border-slate-200 rounded-[4px] px-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                                >
                                  <option value="">Select Project...</option>
                                  <option value="P-0001">P-0001</option>
                                  <option value="P-0002">P-0002</option>
                                  <option value="P-0008">P-0008</option>
                                  <option value="P-0012">P-0012</option>
                                  <option value="Site visit - Client Meeting">Site visit - Client Meeting</option>
                                </select>
                              </td>
                            )}

                            {/* Action */}
                            <td className="py-1 px-1 w-16 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateRow(row.id)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                                  title="Duplicate Row (Ctrl+D)"
                                >
                                  <Copy size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAddRows(addRows.filter(r => r.id !== row.id))}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                                  title="Delete Row"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}

                {/* Mobile Cards List (Stitch dae3df6671fd4c67bd09c109fda69136) */}
                <div className="md:hidden space-y-2.5 p-1 pb-32">
                  {addRows.map((row, idx) => (
                    <AdvanceExpenseMobileRow
                      key={row.id}
                      row={row}
                      idx={idx}
                      activeModule={activeModule}
                      sortedEmployees={sortedEmployees}
                      categories={activeCategories}
                      isCategoryPayableToOthers={isCategoryPayableToOthers}
                      canSelectAll={canSelectAll}
                      canChooseEntryEmployee={canChooseEntryEmployee}
                      showAdvanceFields={showAdvanceFields}
                      showProjectColumn={showProjectColumn}
                      portalMode={portalMode}
                      hideEmployee={isSelfEntry}
                      handleRowChange={handleRowChange}
                      handleDuplicateRow={handleDuplicateRow}
                      handleDeleteRow={(rowId) => {
                        setAddRows(prev => {
                          if (prev.length <= 1) {
                            return [{
                              id: Date.now(),
                              date: sessionDate || new Date().toISOString().split('T')[0],
                              employeeId: isSelfEntry ? getMyEmpId() : (sessionDefaultEmp || getMyEmpId() || ''),
                              category: '',
                              amount: '',
                              reason: '',
                              project: '',
                              requestType: 'Reimbursement',
                              payoutMethod: sessionPayout || 'Immediate',
                              transferredToName: '',
                              paidTo: '',
                              paidToType: 'employee',
                              paidToCustomName: '',
                              siteName: '',
                              vehicleId: null,
                              vehicleNo: '',
                              vehicleName: '',
                              vehicleNumber: '',
                              vehicleLabel: '',
                              customVehicleNo: '',
                              isMedical: false,
                              isDeductible: activeModule === 'Add Advance'
                            }]
                          }
                          return prev.filter(item => item.id !== rowId)
                        })
                      }}
                      PaidToDropdown={PaidToDropdown}
                      enableSiteRemarks={enableSiteRemarks}
                      availableSiteNames={availableSiteNames}
                      saveNewCategory={saveNewCategory}
                      showSessionPayout={showSessionPayout}
                      getRowCategoryOptions={getRowCategoryOptions}
                      vehicleOptions={vehicleOptions}
                      handleSelectVehicle={handleSelectVehicle}
                      selfEmployeeId={getMyEmpId()}
                    />
                  ))}
                </div>

                {/* Mobile Sticky Action Bar (Stitch dae3df6671fd4c67bd09c109fda69136) */}
                <div className="md:hidden sticky bottom-16 sm:bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl p-2.5 shadow-lg flex items-center gap-2.5 font-body">
                  {/* Add Row Button */}
                  <button
                    type="button"
                    onClick={handleAddRow}
                    className="w-1/3 py-2.5 px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 active:scale-95 transition shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer font-heading"
                  >
                    <Plus size={14} className="text-slate-600" />
                    <span>Add Row</span>
                  </button>

                  {/* Submit Primary Button */}
                  <button
                    type="button"
                    onClick={handleSubmitAll}
                    disabled={submitting}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 active:scale-[0.98] text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-blue-500/20 transition flex items-center justify-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer font-heading"
                  >
                    {submitting ? (
                      <Spinner size="w-3.5 h-3.5" color="text-white" />
                    ) : (
                      <>
                        <span>Submit {activeModule === 'Add Advance' ? 'Advance' : 'Expense'}</span>
                        <ArrowRight size={15} className="text-white" />
                      </>
                    )}
                  </button>
                </div>

                {/* Desktop Grid Footer Bar — Add Row | Total | Submit Expenses (Hidden on Mobile) */}
                <div className="hidden md:flex p-3 sm:p-4 bg-slate-50/60 border-t border-slate-200/80 items-center justify-between gap-3">
                  {/* Left: + Add Row */}
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleAddRow}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white rounded-lg text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} />
                      Add Row
                    </button>
                  </div>

                  {/* Center: Total Amount */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">Total:</span>
                    <span className="text-sm font-bold text-slate-900">{formatINR(totalExpensesAmount)}</span>
                  </div>

                  {/* Right: Submit Expenses */}
                  <button
                    type="button"
                    onClick={handleSubmitAll}
                    disabled={submitting}
                    className="min-h-10 rounded-xl border border-emerald-700 bg-emerald-600 px-4 sm:px-5 text-xs font-bold uppercase tracking-wide text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 flex items-center gap-2"
                  >
                    {submitting ? <Spinner size="w-3.5 h-3.5" color="text-white" /> : <Send size={14} className="text-white" />}
                    <span className="text-white">
                      {submitting ? 'Submitting...' : `Submit ${activeModule === 'Add Advance' ? 'Advances' : 'Expenses'}`}
                    </span>
                    <span className="hidden sm:inline-block rounded-md border border-white/25 bg-white/15 px-2 py-0.5 text-[10px] font-medium text-white">
                      Ctrl+Enter
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Column: Side Panel (~28% width) */}
            <div className="w-full shrink-0 self-start rounded-2xl border border-slate-200/80 bg-white p-3 font-body shadow-sm lg:ml-auto lg:w-[28%] lg:max-w-[340px]">
              <button
                type="button"
                onClick={() => setIsMobileReportExpanded((expanded) => !expanded)}
                className="md:hidden flex w-full items-center justify-between gap-3 text-left"
                aria-expanded={isMobileReportExpanded}
              >
                <span>
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">{format(new Date(), 'MMMM yyyy')}</span>
                  <span className="mt-0.5 block text-xs font-semibold text-slate-800">{isSelfEntry || portalMode ? 'Personal ' : 'Staff '}{activeModule === 'Add Advance' ? 'advance report' : 'expense report'}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60 tabular-nums">{formatINR(sidePanelData.monthTotal)}</span>
                  <ChevronDown size={16} className={`text-slate-500 transition-transform ${isMobileReportExpanded ? 'rotate-180' : ''}`} />
                </span>
              </button>
              <div className={`${isMobileReportExpanded ? 'block' : 'hidden'} space-y-2.5 md:block`}>
                {/* 1. Panel Header: Current Month & Total Spent/Adv */}
                <div className="border-b border-slate-100 pb-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                        {format(new Date(), 'MMMM yyyy')}
                      </h4>
                      <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                        {isSelfEntry || portalMode ? 'Personal ' : 'Staff '}{activeModule === 'Add Advance' ? 'Total Advance' : 'Total Spent'}
                      </div>
                    </div>
                    <span className="rounded-md border border-emerald-200/70 bg-emerald-50 px-2.5 py-1 text-xs font-bold tabular-nums text-emerald-700 shadow-2xs">
                      {formatINR(sidePanelData.monthTotal)}
                    </span>
                  </div>
                </div>

                {/* 2. Recent Entries Section (Date-wise, Recent to Oldest) */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Recent {isSelfEntry || portalMode ? 'Personal ' : 'Staff '}{activeModule === 'Add Advance' ? 'Advances' : 'Expenses'}
                    </div>
                    {sidePanelData.groups.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (expandedRecentDates.length === sidePanelData.groups.length) {
                            setExpandedRecentDates([])
                          } else {
                            setExpandedRecentDates(sidePanelData.groups.map((g) => g.dateStr))
                          }
                        }}
                        className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 transition-colors"
                      >
                        {expandedRecentDates.length === sidePanelData.groups.length ? 'Collapse all' : 'Expand all'}
                      </button>
                    )}
                  </div>

                  {sidePanelData.groups.length === 0 ? (
                    <div className="text-[11px] text-slate-400 italic py-4 text-center font-body">
                      No recent entries recorded.
                    </div>
                  ) : (
                    <div className="max-h-[500px] overflow-y-auto pr-1 space-y-1.5 slim-scrollbar" style={{ scrollbarWidth: 'thin' }}>
                      {sidePanelData.groups.map((group) => {
                        const isExpanded = expandedRecentDates.includes(group.dateStr)
                        return (
                          <div key={group.dateStr} className="space-y-1">
                            {/* Clickable date separator */}
                            <button
                              type="button"
                              onClick={() => setExpandedRecentDates((current) => (
                                current.includes(group.dateStr)
                                  ? current.filter((date) => date !== group.dateStr)
                                  : [...current, group.dateStr]
                              ))}
                              className="flex w-full items-center gap-1.5 rounded-md border border-slate-100 bg-slate-50 px-2 py-1 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100"
                              aria-expanded={isExpanded}
                            >
                              <ChevronDown size={13} className={`shrink-0 text-slate-500 transition-transform ${!isExpanded ? '-rotate-90' : ''}`} />
                              <span className="font-semibold text-slate-700">{formatDateTitle(group.dateStr)}</span>
                              <span className="ml-auto text-right font-semibold tabular-nums text-slate-800 text-xs">{formatINR(group.total)}</span>
                            </button>

                            {isExpanded && (
                              <div className="ml-1 space-y-0.5 border-l border-slate-200/80 py-0.5 pl-1.5">
                                {group.items.map((item, iIdx) => {
                                  const details = resolveReportEntryDetails(item, employees, entries)
                                  const empName = details.displayEmployeeName || item.employeeName || (item.employeeId ? (employees.find(e => e.id === item.employeeId)?.name || 'Unknown') : 'Unknown')
                                  const catName = details.displayCategory || item.category || (activeModule === 'Add Advance' ? 'Advance' : 'General')
                                  const recipientName = details.recipientName || item.paidToName || item.paidToCustomName || item.transferredToName || (item.paidTo ? (employees.find(e => e.id === item.paidTo || e.name === item.paidTo)?.name || item.paidTo) : null)
                                  const catLower = (item.category || '').toLowerCase()
                                  const showRecipient = (catLower.includes('given to others') || catLower.includes('salary to others') || recipientName) && recipientName && recipientName.toLowerCase().trim() !== empName.toLowerCase().trim()
                                  const effAmt = (item.status === 'Partial' && item.partialAmount != null && item.partialAmount !== '')
                                    ? Number(item.partialAmount)
                                    : (parseFloat(item.amount) || 0)
                                  const myCurrentEmpId = getMyEmpId()
                                  const canManageItem = isAdmin || isAccountant || item.createdBy === user?.name || item.createdBy === user?.email || item.submittedByUid === user?.uid || (myCurrentEmpId && (item.employeeId === myCurrentEmpId || item.givenByEmployeeId === myCurrentEmpId || details.effectiveEmployeeId === myCurrentEmpId))

                                  return (
                                    <div
                                      key={item.id || iIdx}
                                      className="relative group grid grid-cols-[minmax(0,1.25fr)_minmax(0,1.15fr)_auto] items-center gap-1.5 border-b border-slate-100/70 py-1.5 px-1 font-body text-xs last:border-0 hover:bg-slate-50/80 rounded transition-colors"
                                    >
                                      {/* Left Column: Employee Name, Category & Site/Vehicle */}
                                      <div className="min-w-0 flex flex-col justify-center leading-tight">
                                        <span className="truncate font-semibold text-slate-800 text-[11px]" title={empName}>
                                          {empName}
                                        </span>
                                        {catName && catName !== empName && (
                                          <span className="truncate text-[10px] text-slate-500 font-medium" title={catName}>
                                            {catName}
                                          </span>
                                        )}
                                        {item.siteName && (
                                          <span className="truncate text-[9px] font-medium text-emerald-600 flex items-center gap-0.5" title={`Site: ${item.siteName}`}>
                                            <span className="shrink-0 text-[8px]">📍</span>
                                            <span className="truncate">{item.siteName}</span>
                                          </span>
                                        )}
                                        {(() => {
                                          const rawNo = item.vehicleNo || item.vehicleNumber || ''
                                          const cleanNo = String(rawNo).trim().replace(/\s+/g, '').toUpperCase()
                                          const cleanName = String(item.vehicleName || '').trim().replace(/\s+/g, ' ')
                                          const vehicleText = cleanNo ? (cleanName ? `${cleanName} - ${cleanNo}` : cleanNo) : (item.vehicleLabel ? String(item.vehicleLabel).trim().replace(/\s+/g, ' ') : '')
                                          if (!vehicleText) return null

                                          return (
                                            <span className="truncate text-[9px] font-medium text-blue-600 flex items-center gap-0.5 font-body" title={`Vehicle: ${item.vehicleLabel || vehicleText}`}>
                                              <span className="shrink-0 text-[8px]">🚗</span>
                                              <span className="truncate font-body">{vehicleText}</span>
                                            </span>
                                          )
                                        })()}
                                      </div>

                                      {/* Center Column: Remarks & Recipient */}
                                      <div className="min-w-0 px-1 text-left">
                                        {activeModule !== 'Add Advance' && (
                                          (item.reason || item.remarks) ? (
                                            <span className="block truncate text-[11px] font-normal text-slate-600" title={item.reason || item.remarks}>
                                              {item.reason || item.remarks}
                                            </span>
                                          ) : (
                                            <span className="text-[10px] text-slate-300 select-none">—</span>
                                          )
                                        )}
                                        {showRecipient ? (
                                          <span className="block truncate text-[9px] font-medium text-blue-600" title={`Recipient: ${recipientName}`}>
                                            → {recipientName}
                                          </span>
                                        ) : (details.displayGivenBy && details.displayGivenBy.toLowerCase().trim() !== empName.toLowerCase().trim()) ? (
                                          <span className="block truncate text-[9px] font-medium text-amber-600" title={`Given by: ${details.displayGivenBy}`}>
                                            ← {details.displayGivenBy}
                                          </span>
                                        ) : null}
                                      </div>

                                      {/* Right Column: Amount */}
                                      <div className="shrink-0 text-right font-semibold tabular-nums text-slate-900 text-[11px] whitespace-nowrap pl-2">
                                        {formatINR(effAmt)}
                                      </div>

                                      {/* Hover Actions: Edit | Delete */}
                                      {canManageItem && (
                                        <span className="invisible group-hover:visible group-focus-within:visible absolute right-0 top-1/2 -translate-y-1/2 bg-white/95 backdrop-blur-xs px-2 py-0.5 flex items-center gap-1.5 shadow-sm border border-slate-200/80 rounded">
                                          <button type="button" onClick={() => handleEdit(item)} className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline" aria-label={`Edit ${catName || 'entry'}`}>Edit</button>
                                          <span className="text-slate-200">|</span>
                                          <button type="button" onClick={() => confirmDelete(item)} className="text-[10px] font-bold text-rose-600 hover:text-rose-800 hover:underline" aria-label={`Delete ${catName || 'entry'}`}>Delete</button>
                                        </span>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
            </div>

            {/* 7. Keyboard Shortcuts Footer Bar */}
            {!portalMode && <div className="hidden md:flex bg-slate-50 border border-slate-200/80 rounded-xl p-3 flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-3 font-medium">
                <span className="font-bold text-slate-800">Keyboard Shortcuts</span>
                <span className="text-slate-300">•</span>
                <span><kbd className="px-1.5 py-0.5 bg-white border rounded text-[10px]">Tab</kbd> / <kbd className="px-1.5 py-0.5 bg-white border rounded text-[10px]">Enter</kbd> Next field</span>
                <span className="text-slate-300">•</span>
                <span><kbd className="px-1.5 py-0.5 bg-white border rounded text-[10px]">Shift + Tab</kbd> Previous field</span>
                <span className="text-slate-300">•</span>
                <span><kbd className="px-1.5 py-0.5 bg-white border rounded text-[10px]">Enter</kbd> Add row</span>
                <span className="text-slate-300">•</span>
                <span><kbd className="px-1.5 py-0.5 bg-white border rounded text-[10px]">Ctrl + D</kbd> Duplicate row</span>
                <span className="text-slate-300">•</span>
                <span><kbd className="px-1.5 py-0.5 bg-white border rounded text-[10px]">Ctrl + Enter</kbd> Submit</span>
              </div>

              <button
                type="button"
                onClick={() => setShowShortcutsModal(true)}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shadow-sm text-xs"
              >
                View All Shortcuts
              </button>
            </div>}

            {portalMode && activeModule === 'Add Expense' && (
              <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
                <div className="flex flex-col gap-1 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">My expenses</p>
                    <h3 className="mt-0.5 text-sm font-semibold text-slate-900">Submitted expense requests</h3>
                  </div>
                  <p className="text-[11px] text-slate-500">Only Pending expenses can be changed or withdrawn.</p>
                </div>

                {portalExpenses.length === 0 ? (
                  <p className="px-4 py-7 text-center text-sm text-slate-400">You have not submitted an expense request yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {portalExpenses.map((entry) => {
                      const isPending = entry.status === 'Pending'
                      return (
                        <div key={entry.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-sm font-semibold text-slate-900">{entry.category || 'Expense'}</span>
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${isPending ? 'bg-amber-50 text-amber-700' : entry.status === 'Withdrawn' ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-700'}`}>{entry.status || 'Pending'}</span>
                            </div>
                            <p className="mt-1 text-xs text-slate-500">{entry.date || 'No date'} · {entry.reason || 'No remarks'}</p>
                            {(entry.remarks || entry.mileageRemarks) && <p className="mt-1 text-xs font-medium text-slate-600">Remarks: {entry.remarks || entry.mileageRemarks}</p>}
                          </div>
                          <div className="flex items-center justify-between gap-3 sm:justify-end">
                            <span className="text-sm font-bold tabular-nums text-slate-900">{formatINR(entry.amount)}</span>
                            {isPending && (
                              <div className="flex gap-2">
                                <button type="button" onClick={() => openPortalExpenseEdit(entry)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Edit</button>
                                <button type="button" onClick={() => handlePortalExpenseWithdraw(entry)} disabled={portalExpenseWithdrawMutation.isPending} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50">Withdraw</button>
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        );
      })()}

      {portalEditForm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Pending expense</p>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">Edit expense request</h2>
              </div>
              <button type="button" onClick={() => setPortalEditForm(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close edit expense"><X size={18} /></button>
            </div>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Date<input type="date" value={portalEditForm.date} onChange={(event) => setPortalEditForm((current) => ({ ...current, date: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-800 outline-none focus:border-emerald-500" /></label>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Amount<input type="number" min="0" step="0.01" value={portalEditForm.amount} onChange={(event) => setPortalEditForm((current) => ({ ...current, amount: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-800 outline-none focus:border-emerald-500" /></label>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:col-span-2">Category<input list="portal-expense-categories" value={portalEditForm.category} onChange={(event) => setPortalEditForm((current) => ({ ...current, category: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-800 outline-none focus:border-emerald-500" /><datalist id="portal-expense-categories">{expenseCategoriesOnly.map((category) => <option key={category} value={category} />)}</datalist></label>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:col-span-2">Reason<input type="text" value={portalEditForm.reason} onChange={(event) => setPortalEditForm((current) => ({ ...current, reason: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-800 outline-none focus:border-emerald-500" /></label>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:col-span-2">Remarks<div className="mt-1"><Dropdown value={portalEditForm.remarks} onChange={(remarks) => setPortalEditForm((current) => ({ ...current, remarks }))} options={orgSettings.remarksOptions || []} placeholder="Select remarks" size="sm" panelWidth="w-[min(20rem,calc(100vw-2rem))]" mobileMenu autoFocusSearch={false} /></div></label>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:col-span-2">Project <span className="font-normal normal-case text-slate-400">optional</span><input type="text" value={portalEditForm.project} onChange={(event) => setPortalEditForm((current) => ({ ...current, project: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-800 outline-none focus:border-emerald-500" /></label>
            </div>
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => setPortalEditForm(null)} className="flex-1 rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-slate-600 hover:bg-slate-200">Cancel</button>
              <button type="button" disabled={portalExpenseUpdateMutation.isPending} onClick={async () => { try { await portalExpenseUpdateMutation.mutateAsync({ id: portalEditForm.id, changes: portalEditForm }) } catch (error) { alert(error.message || 'Unable to update this expense.') } }} className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-emerald-700 disabled:opacity-50">{portalExpenseUpdateMutation.isPending ? 'Saving...' : 'Save changes'}</button>
            </div>
          </div>
        </div>
      )}



      {/* Reports Module */}
      {activeModule === 'Reports' && (
        <div className="space-y-4">
          {/* Compact Filter Bar - Single Row */}
          <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3">
            <div className="flex flex-wrap items-center gap-2">
              
              {/* Employee Multi-Select Dropdown */}
              <div className="relative" ref={employeeDropdownRef}>
                <button 
                  onClick={() => {
                    closeAllDropdowns()
                    setEmployeeDropdownOpen(true)
                  }}
                  className="flex items-center justify-between gap-2 px-3.5 py-1 bg-gray-50 border border-gray-200 rounded text-xs text-gray-700 hover:bg-gray-100 transition-colors min-w-[160px] flex-1 max-w-[240px] h-[45px]"
                >
                  <span className="font-medium truncate">
                    {reportSelectedEmployees.length === 0 
                      ? 'All Employees' 
                      : reportSelectedEmployees.length === 1 
                        ? employees.find(e => e.id === reportSelectedEmployees[0])?.name || '1 Selected'
                        : `${reportSelectedEmployees.length} Selected`
                    }
                  </span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
                
                {employeeDropdownOpen && (
                  <div className="absolute top-full left-0 mt-1 w-60 bg-white border border-gray-200 rounded-lg shadow-lg z-50 max-h-60 overflow-y-auto">
                    <div className="p-2 border-b border-gray-100">
                      <button 
                        onClick={() => {
                          setReportSelectedEmployees([])
                          closeAllDropdowns()
                        }}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        Clear All
                      </button>
                    </div>
                    {sortedEmployees.map(emp => {
                      const isActive = isEmployeeActiveStatus(emp.status)
                      return (
                        <label key={emp.id} className={`flex items-center justify-between gap-2 px-3 py-2 hover:bg-gray-50 cursor-pointer ${!isActive ? 'bg-gray-50/60' : ''}`}>
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <input 
                              type="checkbox"
                              checked={reportSelectedEmployees.includes(emp.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setReportSelectedEmployees([...reportSelectedEmployees, emp.id])
                                } else {
                                  setReportSelectedEmployees(reportSelectedEmployees.filter(id => id !== emp.id))
                                }
                              }}
                              className="w-4 h-4 rounded border-gray-300 flex-shrink-0"
                            />
                            <span className={`text-xs truncate ${isActive ? 'text-gray-700 font-medium' : 'text-gray-500'}`}>{emp.name}</span>
                          </div>
                          {!isActive && (
                            <span className="text-[10px] text-red-500 font-medium px-1.5 py-0.5 bg-red-50 border border-red-100 rounded flex-shrink-0">
                              Inactive
                            </span>
                          )}
                        </label>
                      )
                    })}
                    <div className="p-2 border-t border-gray-100">
                      <button 
                        onClick={() => closeAllDropdowns()}
                        className="w-full text-center text-xs bg-primary-600 text-white px-2 py-1.5 rounded hover:bg-primary-700 font-medium"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* From Date Dropdown */}
              <div className="relative" ref={fromDateDropdownRef}>
                <button 
                  onClick={() => {
                    closeAllDropdowns()
                    setFromDateDropdownOpen(true)
                  }}
                  className="flex items-center gap-2 px-3.5 py-1 bg-gray-50 border border-gray-200 rounded text-xs text-gray-700 hover:bg-gray-100 transition-colors h-[45px]"
                >
                  <Calendar size={14} className="text-gray-500 flex-shrink-0" />
                  <span className="font-medium whitespace-nowrap">
                    {reportFromDate 
                      ? new Date(reportFromDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
                      : 'From Date'
                    }
                  </span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
                
                {fromDateDropdownOpen && (
                  <div className="absolute top-full left-0 mt-1 w-56 bg-white border border-gray-200 rounded-lg shadow-lg z-50 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <button 
                        onClick={() => {
                          const current = reportFromDate ? new Date(reportFromDate) : new Date()
                          current.setMonth(current.getMonth() - 1)
                          setReportFromDate(current.toISOString().split('T')[0])
                        }}
                        className="p-1 hover:bg-gray-100 rounded"
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <span className="text-xs font-medium text-gray-700">
                        {reportFromDate ? new Date(reportFromDate).toLocaleString('default', { month: 'short', year: 'numeric' }) : 'Select Month'}
                      </span>
                      <button 
                        onClick={() => {
                          const current = reportFromDate ? new Date(reportFromDate) : new Date()
                          current.setMonth(current.getMonth() + 1)
                          setReportFromDate(current.toISOString().split('T')[0])
                        }}
                        className="p-1 hover:bg-gray-100 rounded"
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                    <input 
                      ref={fromDateInputRef}
                      type="date"
                      value={reportFromDate}
                      onChange={(e) => {
                        setReportFromDate(e.target.value)
                        closeAllDropdowns()
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded"
                    />
                    <div className="flex justify-between gap-2 mt-2 pt-2 border-t border-gray-100">
                      <button 
                        onClick={() => {
                          setReportFromDate('')
                          closeAllDropdowns()
                        }}
                        className="text-xs text-gray-500 hover:text-gray-700"
                      >
                        Clear
                      </button>
                      <button 
                        onClick={() => closeAllDropdowns()}
                        className="text-xs bg-primary-600 text-white px-2.5 py-1 rounded hover:bg-primary-700 font-medium"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* To Date Dropdown */}
              <div className="relative" ref={toDateDropdownRef}>
                <button 
                  onClick={() => {
                    closeAllDropdowns()
                    setToDateDropdownOpen(true)
                  }}
                  className="flex items-center gap-2 px-3.5 py-1 bg-gray-50 border border-gray-200 rounded text-xs text-gray-700 hover:bg-gray-100 transition-colors h-[45px]"
                >
                  <Calendar size={14} className="text-gray-500 flex-shrink-0" />
                  <span className="font-medium whitespace-nowrap">
                    {reportToDate 
                      ? new Date(reportToDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
                      : 'To Date'
                    }
                  </span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
                
                {toDateDropdownOpen && (
                  <div className="absolute top-full left-0 mt-1 w-56 bg-white border border-gray-200 rounded-lg shadow-lg z-50 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <button 
                        onClick={() => {
                          const current = reportToDate ? new Date(reportToDate) : new Date()
                          current.setMonth(current.getMonth() - 1)
                          setReportToDate(current.toISOString().split('T')[0])
                        }}
                        className="p-1 hover:bg-gray-100 rounded"
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <span className="text-xs font-medium text-gray-700">
                        {reportToDate ? new Date(reportToDate).toLocaleString('default', { month: 'short', year: 'numeric' }) : 'Select Month'}
                      </span>
                      <button 
                        onClick={() => {
                          const current = reportToDate ? new Date(reportToDate) : new Date()
                          current.setMonth(current.getMonth() + 1)
                          setReportToDate(current.toISOString().split('T')[0])
                        }}
                        className="p-1 hover:bg-gray-100 rounded"
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                    <input 
                      ref={toDateInputRef}
                      type="date"
                      value={reportToDate}
                      onChange={(e) => {
                        setReportToDate(e.target.value)
                        closeAllDropdowns()
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded"
                    />
                    <div className="flex justify-between gap-2 mt-2 pt-2 border-t border-gray-100">
                      <button 
                        onClick={() => {
                          setReportToDate('')
                          closeAllDropdowns()
                        }}
                        className="text-xs text-gray-500 hover:text-gray-700"
                      >
                        Clear
                      </button>
                      <button 
                        onClick={() => closeAllDropdowns()}
                        className="text-xs bg-primary-600 text-white px-2.5 py-1 rounded hover:bg-primary-700 font-medium"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Category multi-select */}
              <div className="relative" ref={categoryDropdownRef}>
                <button
                  onClick={() => {
                    closeAllDropdowns()
                    setCategoryDropdownOpen(true)
                  }}
                  className="flex items-center gap-2 px-3.5 py-1 bg-gray-50 border border-gray-200 rounded text-xs text-gray-700 hover:bg-gray-100 transition-colors h-[45px]"
                >
                  <Filter size={14} className="text-gray-500 flex-shrink-0" />
                  <span className="font-medium whitespace-nowrap">
                    {reportFilterCategories.length === 0
                      ? 'All Categories'
                      : reportFilterCategories.length === 1
                        ? reportFilterCategories[0]
                        : `${reportFilterCategories.length} categories`}
                  </span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>

                {categoryDropdownOpen && (
                  <div className="absolute top-full left-0 mt-1 w-60 bg-white border border-gray-200 rounded-lg shadow-lg z-50 max-h-60 overflow-y-auto">
                    <button
                      onClick={() => { setReportFilterCategories([]) }}
                      className={`w-full text-left px-3 py-2 text-xs hover:bg-gray-50 ${reportFilterCategories.length === 0 ? 'bg-blue-50 text-blue-600 font-medium' : 'text-gray-700'}`}
                    >
                      All Categories
                    </button>
                    {reportFilterType === 'Advance' && advanceCategoriesOnly.map(cat => (
                      <label
                        key={cat}
                        className={`flex w-full items-center gap-2 px-3 py-2 text-xs hover:bg-gray-50 cursor-pointer ${reportFilterCategories.includes(cat) ? 'bg-blue-50 text-blue-600 font-medium' : 'text-gray-700'}`}
                      >
                        <input
                          type="checkbox"
                          checked={reportFilterCategories.includes(cat)}
                          onChange={() => toggleReportFilterCategory(cat)}
                          className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        {cat}
                      </label>
                    ))}
                    {reportFilterType === 'Expense' && expenseCategoriesOnly.map(cat => (
                      <label
                        key={cat}
                        className={`flex w-full items-center gap-2 px-3 py-2 text-xs hover:bg-gray-50 cursor-pointer ${reportFilterCategories.includes(cat) ? 'bg-blue-50 text-blue-600 font-medium' : 'text-gray-700'}`}
                      >
                        <input
                          type="checkbox"
                          checked={reportFilterCategories.includes(cat)}
                          onChange={() => toggleReportFilterCategory(cat)}
                          className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        {cat}
                      </label>
                    ))}
                    {reportFilterType === 'All' && (
                      <>
                        <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50 border-y border-slate-100">
                          Advance Categories
                        </div>
                        {advanceCategoriesOnly.map(cat => (
                          <label
                            key={`adv-${cat}`}
                            className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-gray-50 cursor-pointer ${reportFilterCategories.includes(cat) ? 'bg-blue-50 text-blue-600 font-medium' : 'text-gray-700'}`}
                          >
                            <input
                              type="checkbox"
                              checked={reportFilterCategories.includes(cat)}
                              onChange={() => toggleReportFilterCategory(cat)}
                              className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            />
                            {cat}
                          </label>
                        ))}
                        <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50 border-y border-slate-100">
                          Expense Categories
                        </div>
                        {expenseCategoriesOnly.map(cat => (
                          <label
                            key={`exp-${cat}`}
                            className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-gray-50 cursor-pointer ${reportFilterCategories.includes(cat) ? 'bg-blue-50 text-blue-600 font-medium' : 'text-gray-700'}`}
                          >
                            <input
                              type="checkbox"
                              checked={reportFilterCategories.includes(cat)}
                              onChange={() => toggleReportFilterCategory(cat)}
                              className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            />
                            {cat}
                          </label>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Search Remarks */}
              <div className="flex-1 min-w-[160px] max-w-[220px]">
                <div className="relative h-[45px] flex items-center">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none flex-shrink-0" />
                  <input 
                    type="text" 
                    placeholder="Search remarks..."
                    value={reportFilterRemarks}
                    onChange={(e) => setReportFilterRemarks(e.target.value)}
                    className="w-full pl-8 pr-3 py-1 text-xs bg-gray-50 border border-gray-200 rounded focus:ring-1 focus:ring-primary-500 outline-none h-[45px]"
                  />
                </div>
              </div>

              {/* More Filters Dropdown */}
              <div className="relative" ref={moreDropdownRef}>
                <button 
                  onClick={() => {
                    const state = !moreDropdownOpen
                    closeAllDropdowns()
                    setMoreDropdownOpen(state)
                  }}
                  className={`flex items-center gap-2 px-3.5 py-1 border rounded text-xs font-medium transition-colors h-[45px] ${
                    moreDropdownOpen || (reportFilterProject || reportFilterType !== 'All' || reportFilterPayout !== 'All')
                      ? 'bg-primary-50 border-primary-300 text-primary-700' 
                      : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <SlidersHorizontal size={14} className="flex-shrink-0" />
                  <span>More</span>
                  {(reportFilterProject || reportFilterType !== 'All' || reportFilterPayout !== 'All') && (
                    <span className="w-2 h-2 rounded-full bg-primary-600 flex-shrink-0"></span>
                  )}
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
                
                {moreDropdownOpen && (
                  <div className="absolute top-full right-0 mt-1 w-64 bg-white border border-gray-200 rounded-lg shadow-xl z-50 p-3 space-y-3">
                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider border-b border-gray-100 pb-1.5 flex justify-between items-center">
                      <span>More Filters</span>
                      <button onClick={() => setMoreDropdownOpen(false)} className="text-gray-400 hover:text-gray-600">
                        <X size={14} />
                      </button>
                    </div>

                    {/* Period Preset */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Period Preset</label>
                      <select
                        value={(() => {
                          const check = (getRange) => {
                            const r = getRange()
                            return reportFromDate === r.from && reportToDate === r.to
                          }
                          if (check(() => { const d = new Date(); return { from: new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0,10), to: new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0,10) } })) return 'this_month'
                          if (check(() => { const d = new Date(); const q = Math.floor(d.getMonth() / 3); return { from: new Date(d.getFullYear(), q * 3, 1).toISOString().slice(0,10), to: new Date(d.getFullYear(), q * 3 + 3, 0).toISOString().slice(0,10) } })) return 'this_quarter'
                          if (check(() => { const d = new Date(); const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return { from: new Date(fy, 3, 1).toISOString().slice(0,10), to: new Date(fy + 1, 2, 31).toISOString().slice(0,10) } })) return 'current_fy'
                          if (check(() => { const d = new Date(); const q = Math.floor(d.getMonth() / 3) - 1; const yr = q < 0 ? d.getFullYear() - 1 : d.getFullYear(); const mq = q < 0 ? 9 : q * 3; return { from: new Date(yr, mq, 1).toISOString().slice(0,10), to: new Date(yr, mq + 3, 0).toISOString().slice(0,10) } })) return 'last_quarter'
                          if (check(() => { const d = new Date(); const fy = d.getMonth() >= 3 ? d.getFullYear() - 1 : d.getFullYear() - 2; return { from: new Date(fy, 3, 1).toISOString().slice(0,10), to: new Date(fy + 1, 2, 31).toISOString().slice(0,10) } })) return 'last_fy'
                          return ''
                        })()}
                        onChange={(e) => {
                          const val = e.target.value
                          if (!val) return
                          const getRangeMap = {
                            this_month: () => { const d = new Date(); return { from: new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0,10), to: new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0,10) } },
                            this_quarter: () => { const d = new Date(); const q = Math.floor(d.getMonth() / 3); return { from: new Date(d.getFullYear(), q * 3, 1).toISOString().slice(0,10), to: new Date(d.getFullYear(), q * 3 + 3, 0).toISOString().slice(0,10) } },
                            current_fy: () => { const d = new Date(); const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return { from: new Date(fy, 3, 1).toISOString().slice(0,10), to: new Date(fy + 1, 2, 31).toISOString().slice(0,10) } },
                            last_quarter: () => { const d = new Date(); const q = Math.floor(d.getMonth() / 3) - 1; const yr = q < 0 ? d.getFullYear() - 1 : d.getFullYear(); const mq = q < 0 ? 9 : q * 3; return { from: new Date(yr, mq, 1).toISOString().slice(0,10), to: new Date(yr, mq + 3, 0).toISOString().slice(0,10) } },
                            last_fy: () => { const d = new Date(); const fy = d.getMonth() >= 3 ? d.getFullYear() - 1 : d.getFullYear() - 2; return { from: new Date(fy, 3, 1).toISOString().slice(0,10), to: new Date(fy + 1, 2, 31).toISOString().slice(0,10) } },
                          }
                          if (getRangeMap[val]) {
                            const range = getRangeMap[val]()
                            setReportFromDate(range.from)
                            setReportToDate(range.to)
                            setReportMonth('')
                          }
                        }}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded focus:ring-1 focus:ring-primary-500 outline-none cursor-pointer font-medium"
                      >
                        <option value="">Select Period Preset</option>
                        <option value="this_month">This Month</option>
                        <option value="this_quarter">This Quarter</option>
                        <option value="current_fy">Current FY</option>
                        <option value="last_quarter">Last Quarter</option>
                        <option value="last_fy">Last FY</option>
                      </select>
                    </div>

                    {/* Project Search */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Project</label>
                      <div className="relative">
                        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input 
                          type="text" 
                          placeholder="Search project..."
                          value={reportFilterProject}
                          onChange={(e) => setReportFilterProject(e.target.value)}
                          className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded focus:ring-1 focus:ring-primary-500 outline-none"
                        />
                      </div>
                    </div>

                    {/* Type Filter */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Transaction Type</label>
                      <select 
                        value={reportFilterType}
                        onChange={(e) => setReportFilterType(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded focus:ring-1 focus:ring-primary-500 outline-none cursor-pointer font-medium"
                      >
                        <option value="All">All Types</option>
                        <option value="Advance">Advances</option>
                        <option value="Expense">Expenses</option>
                      </select>
                    </div>

                    {/* Payout Filter */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Payout Method</label>
                      <select 
                        value={reportFilterPayout}
                        onChange={(e) => setReportFilterPayout(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded focus:ring-1 focus:ring-primary-500 outline-none cursor-pointer font-medium"
                      >
                        <option value="All">All Payouts</option>
                        <option value="Immediate">Immediate</option>
                        <option value="With Salary">With Salary</option>
                      </select>
                    </div>

                    {/* Medical Claim Filter */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Medical Claims</label>
                      <select 
                        value={reportFilterMedical}
                        onChange={(e) => setReportFilterMedical(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded focus:ring-1 focus:ring-primary-500 outline-none cursor-pointer font-medium"
                      >
                        <option value="All">All Claims (All Records)</option>
                        <option value="Medical">Medical Claims Only</option>
                        <option value="Deductible">Medical: Deductible from Payroll</option>
                        <option value="Non-Deductible">Medical: Company-Funded (Non-Deductible)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Clear Filters — only when a filter differs from defaults */}
              {(() => {
                const hasActiveFilters =
                  reportFromDate !== firstDayOfMonth ||
                  reportToDate !== today ||
                  reportMonth !== new Date().toISOString().slice(0, 7) ||
                  reportSelectedEmployees.length > 0 ||
                  reportFilterCategories.length > 0 ||
                  !!reportFilterRemarks ||
                  !!reportFilterTxn ||
                  reportFilterType !== 'All' ||
                  reportFilterPayout !== 'All' ||
                  !!reportFilterProject ||
                  reportFilterMedical !== 'All'
                if (!hasActiveFilters) return null
                return (
                  <button 
                    onClick={clearAllFilters}
                    className="flex items-center gap-1 px-3 py-1 text-xs text-red-600 hover:bg-red-50 rounded transition-colors h-[45px] font-medium"
                    title="Clear all filters"
                  >
                    <X size={14} />
                    Clear
                  </button>
                )
              })()}

              <div className="ml-auto flex items-center gap-2 shrink-0">
                {/* Recently Deleted — subdued secondary action */}
                <button
                  type="button"
                  onClick={() => setShowDeletedModal(true)}
                  title="View recently deleted transactions"
                  className="h-9 px-2.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 shrink-0"
                >
                  <History size={14} className="text-slate-500" />
                  <span>Recently Deleted</span>
                </button>

                {/* Grouped Export Menu */}
                <div className="relative shrink-0" ref={exportDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setExportDropdownOpen((prev) => !prev)}
                    title="Export report (Screenshot, PDF, or CSV)"
                    aria-expanded={exportDropdownOpen}
                    aria-haspopup="menu"
                    className="h-[45px] px-3.5 bg-white text-slate-800 border border-slate-200 rounded-lg text-xs font-semibold font-heading hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all flex items-center gap-2 shrink-0"
                  >
                    <FileDown size={15} className="text-blue-600" />
                    <span>Export</span>
                    <ChevronDown size={14} className={`text-slate-600 transition-transform ${exportDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {exportDropdownOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl z-50"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        title="Capture report view as PNG image"
                        onClick={() => {
                          setExportDropdownOpen(false)
                          handleScreenshot()
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                      >
                        <Camera size={15} className="text-blue-600 shrink-0" />
                        <span>Take Screenshot (PNG)</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        title="Download filtered report as PDF"
                        disabled={filteredEntries.length === 0}
                        onClick={() => {
                          setExportDropdownOpen(false)
                          exportPDF()
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <FileDown size={15} className="text-emerald-600 shrink-0" />
                        <span>Export as PDF</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        title="Download filtered report as CSV spreadsheet"
                        disabled={filteredEntries.length === 0}
                        onClick={() => {
                          setExportDropdownOpen(false)
                          exportCSV()
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <FileDown size={15} className="text-orange-600 shrink-0" />
                        <span>Export as CSV</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
          
          {canSelectAll && selectedVisibleReportCount > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-rose-100 bg-rose-50/60 px-4 py-3">
              <p className="text-xs font-semibold text-rose-800">{selectedVisibleReportCount} report record{selectedVisibleReportCount === 1 ? '' : 's'} selected</p>
              <div className="flex items-center gap-2"><button type="button" onClick={() => setReportSelectedEntryIds([])} disabled={bulkDeletingReports} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50">Clear selection</button><button type="button" onClick={() => handleBulkReportDelete(selectableReportEntries)} disabled={bulkDeletingReports} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"><Trash2 size={14} />{bulkDeletingReports ? 'Deleting…' : 'Delete selected'}</button></div>
            </div>
          )}
          
          {/* SubTabs for Reports view: Register vs Medical Claims & Quotas + Table / Calendar toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-slate-200 pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setReportActiveTab('register')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all font-heading ${
                  reportActiveTab === 'register'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <FileDown size={14} className={reportActiveTab === 'register' ? 'text-white' : 'text-slate-400'} />
                Advance & Expense Register
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-body tabular-nums ${
                  reportActiveTab === 'register' ? 'bg-blue-700/60 text-white' : 'bg-slate-100 text-slate-600'
                }`}>
                  {reportUnifiedRows.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setReportActiveTab('medical')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all font-heading ${
                  reportActiveTab === 'medical'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <HeartPulse size={14} className={reportActiveTab === 'medical' ? 'text-white' : 'text-rose-500'} />
                Medical Claims & Quotas
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-body tabular-nums ${
                  reportActiveTab === 'medical' ? 'bg-blue-700/60 text-white' : 'bg-rose-50 text-rose-700'
                }`}>
                  {medicalAuditRows.length}
                </span>
              </button>
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  setReportActiveTab('register')
                  setReportViewMode('table')
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-all font-heading ${
                  reportActiveTab === 'register' && reportViewMode === 'table'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <LayoutList size={13} />
                Table View
              </button>
              <button
                type="button"
                onClick={() => {
                  const anchorStr = reportToDate || reportFromDate || today
                  const parsed = anchorStr ? parseISO(anchorStr) : new Date()
                  const validDate = !isNaN(parsed.getTime()) ? parsed : new Date()
                  setCalendarDisplayMonth(new Date(validDate.getFullYear(), validDate.getMonth(), 1))
                  setCalendarSelectedDate(validDate)
                  setReportActiveTab('register')
                  setReportViewMode('calendar')
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-all font-heading ${
                  reportActiveTab === 'register' && reportViewMode === 'calendar'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <CalendarDays size={13} />
                Calendar View
              </button>
            </div>
          </div>

          {/* Reports Container for Screenshot */}
          <div ref={reportsContainerRef} className="space-y-4 font-['Inter',sans-serif] w-full max-w-full">
            {reportActiveTab === 'register' && reportViewMode === 'table' && (
            <div className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-auto max-h-[66vh] min-h-[280px]">
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-20 bg-white shadow-[0_1px_0_0_#cbd5e1]">
                    {/* Pinned Summary Row — Advance & Expense aligned straight above their columns */}
                    {(() => {
                      const summaryLeadSpan = canSelectAll
                        ? (reportSelectedEmployees.length > 0 ? 2 : 3)
                        : (reportSelectedEmployees.length > 0 ? 1 : 2)
                      const {
                        isAllEmployeesView,
                        displayAdvance,
                        displayExpense,
                        cashInHand,
                        transferAdvance,
                        transferExpense
                      } = reportRegisterTotals

                      return (
                        <tr className="bg-white border-b border-slate-200">
                          <th colSpan={summaryLeadSpan} className="px-3.5 py-2.5 text-left align-middle">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 font-heading">
                                Advance & Expense Register
                              </h3>
                              {reportApplied && (
                                <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                                  Filtered
                                </span>
                              )}
                            </div>
                          </th>
                          <th className="px-2 py-2 text-left align-middle font-normal whitespace-nowrap">
                            {reportApplied && (
                              <div className="bg-amber-50/70 border border-amber-200/80 rounded-lg px-2.5 py-1 inline-flex flex-col justify-center">
                                <span className="text-[10px] font-semibold text-slate-700 leading-tight">Advance</span>
                                <span className="text-xs font-bold font-body tabular-nums text-emerald-700 leading-tight mt-0.5">
                                  ₹{new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(displayAdvance)}
                                </span>
                                {isAllEmployeesView && transferAdvance > 0 && (
                                  <span className="text-[9.5px] font-body tabular-nums text-slate-500 leading-tight mt-0.5">
                                    excl. transfers: ₹{new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(transferAdvance)}
                                  </span>
                                )}
                              </div>
                            )}
                          </th>
                          <th className="px-2 py-2 text-left align-middle font-normal whitespace-nowrap">
                            {reportApplied && (
                              <div className="bg-blue-50/70 border border-blue-200/80 rounded-lg px-2.5 py-1 inline-flex flex-col justify-center">
                                <span className="text-[10px] font-semibold text-slate-700 leading-tight">Expense</span>
                                <span className="text-xs font-bold font-body tabular-nums text-rose-700 leading-tight mt-0.5">
                                  ₹{new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(displayExpense)}
                                </span>
                                {isAllEmployeesView && transferExpense > 0 && (
                                  <span className="text-[9.5px] font-body tabular-nums text-slate-500 leading-tight mt-0.5">
                                    excl. transfers: ₹{new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(transferExpense)}
                                  </span>
                                )}
                              </div>
                            )}
                          </th>
                          <th colSpan={2} className="px-2 py-2 text-left align-middle font-normal whitespace-nowrap">
                            <div className="flex items-center justify-between gap-3">
                              {reportApplied ? (
                                <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-lg px-2.5 py-1 inline-flex flex-col justify-center">
                                  <span className="text-[10px] font-semibold text-slate-700 leading-tight">Cash in hand</span>
                                  <span className="text-xs font-bold font-body tabular-nums text-amber-700 leading-tight mt-0.5">
                                    ₹{new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cashInHand)}
                                  </span>
                                </div>
                              ) : (
                                <span />
                              )}
                              <span className="inline-block rounded bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-semibold font-body tabular-nums text-slate-700">
                                {reportUnifiedRows.length} {reportUnifiedRows.length === 1 ? 'Record' : 'Records'}
                              </span>
                            </div>
                          </th>
                        </tr>
                      )
                    })()}
                    <tr className="h-8 select-none bg-slate-100">
                      {canSelectAll && (
                        <th className="w-8 border-r border-slate-200 px-2 py-1.5 text-center whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={selectableReportEntries.length > 0 && selectableReportEntries.every((entry) => reportSelectedEntryIds.includes(entry.id))}
                            onChange={() => toggleReportSectionSelection(selectableReportEntries)}
                            aria-label="Select all report records"
                            className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                          />
                        </th>
                      )}
                      {reportSelectedEmployees.length === 0 && (
                        <th className="w-[130px] max-w-[130px] border-r border-slate-200 px-2.5 py-1.5 text-left text-[11px] font-bold uppercase tracking-tight text-slate-700 whitespace-nowrap">Employee</th>
                      )}
                      <th className="min-w-[165px] max-w-[230px] border-r border-slate-200 px-2.5 py-1.5 text-left text-[11px] font-bold uppercase tracking-tight text-slate-700">Category</th>
                      <th className="min-w-[118px] border-r border-slate-200 px-2.5 py-1.5 text-left text-[11px] font-bold uppercase tracking-tight text-emerald-700 whitespace-nowrap">Advance</th>
                      <th className="min-w-[122px] border-r border-slate-200 px-2.5 py-1.5 text-left text-[11px] font-bold uppercase tracking-tight text-rose-700 whitespace-nowrap">Expense</th>
                      <th className="min-w-[220px] border-r border-slate-200 px-2.5 py-1.5 text-left text-[11px] font-bold uppercase tracking-tight text-slate-700 whitespace-nowrap">Remarks</th>
                      <th className="w-[85px] px-2 py-1.5 text-center text-[11px] font-bold uppercase tracking-tight text-slate-700 whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportDateGroups.length === 0 ? (
                      <tr>
                        <td colSpan={canSelectAll ? (reportSelectedEmployees.length > 0 ? 6 : 7) : (reportSelectedEmployees.length > 0 ? 5 : 6)} className="py-8 text-center text-xs font-medium text-slate-600 whitespace-nowrap">
                          No records found for this criteria
                        </td>
                      </tr>
                    ) : (
                      reportDateGroups.map((group) => {
                        const leadColSpan = canSelectAll
                          ? (reportSelectedEmployees.length > 0 ? 2 : 3)
                          : (reportSelectedEmployees.length > 0 ? 1 : 2)
                        const isAllEmployeesView = reportSelectedEmployees.length === 0
                        const groupAdvDisplay = isAllEmployeesView ? group.netAdvanceTotal : group.advanceTotal
                        const groupExpDisplay = isAllEmployeesView ? group.netExpenseTotal : group.expenseTotal

                        return (
                          <React.Fragment key={group.dateKey}>
                            {/* Quiet date-group divider row */}
                            <tr className="bg-slate-50 border-y border-slate-200/80 text-[11px] text-slate-500">
                              <td colSpan={leadColSpan} className="border-r border-slate-200/70 px-2.5 py-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-red-600 font-heading">
                                    {group.fullLabel}
                                  </span>
                                  <span className="text-slate-400" aria-hidden="true">·</span>
                                  <span className="font-body tabular-nums text-slate-500">
                                    {group.items.length} {group.items.length === 1 ? 'record' : 'records'}
                                  </span>
                                </div>
                              </td>
                              <td className="border-r border-slate-200/70 px-2.5 py-1 font-normal font-body tabular-nums text-slate-500 whitespace-nowrap">
                                {groupAdvDisplay > 0
                                  ? new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(groupAdvDisplay)
                                  : '—'}
                              </td>
                              <td className="border-r border-slate-200/70 px-2.5 py-1 font-normal font-body tabular-nums text-slate-500 whitespace-nowrap">
                                {groupExpDisplay > 0
                                  ? new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(groupExpDisplay)
                                  : '—'}
                              </td>
                              <td className="px-2.5 py-1" colSpan={2} />
                            </tr>

                            {group.items.map((entry) => {
                        const isAdvance = getAccountingEntryType(entry) === 'Advance'
                        const reportDetails = resolveReportEntryDetails(entry, employees, entries)
                        const isTransferRow = isCrossEmployeeTransferEntry(entry, reportDetails)
                        const displayEmployeeName = reportDetails.displayEmployeeName || entry.employeeName || '—'
                        const displayGivenBy = reportDetails.displayGivenBy || entry.givenByEmployeeName || null
                        const displayCategory = reportDetails.displayCategory || entry.category || entry.type || '—'
                        const rawRemarks = String(reportDetails.displayRemarks || entry.remarks || entry.reason || '')
                        const cashPaidMatch = rawRemarks.match(/^Cash paid from\s+.+?\s+-\s+(.*)$/i)
                        const displayRemarks = cashPaidMatch ? cashPaidMatch[1] : (rawRemarks || '—')
                        return (
                          <tr
                            key={entry.id}
                            className={`border-b border-slate-200 text-slate-700 transition-colors h-7 group ${
                              isAdvance ? 'hover:bg-emerald-50/30' : 'hover:bg-rose-50/30'
                            } bg-white`}
                          >
                            {canSelectAll && (
                              <td className="border-r border-slate-200 px-2 py-1 text-center whitespace-nowrap">
                                {entry.isTransferredAdvance ? (
                                  <span className="text-[10px] text-slate-300">—</span>
                                ) : (
                                  <input
                                    type="checkbox"
                                    checked={reportSelectedEntryIds.includes(entry.id)}
                                    onChange={() => toggleReportEntrySelection(entry.id)}
                                    aria-label={`Select record ${entry.transactionNo || entry.id}`}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                                  />
                                )}
                              </td>
                            )}
                            {reportSelectedEmployees.length === 0 && (
                              <td className="border-r border-slate-200 px-2.5 py-1 text-[10px] font-medium text-slate-800 w-[130px] max-w-[130px] truncate" title={displayEmployeeName}>
                                {displayEmployeeName}
                              </td>
                            )}
                            <td className="border-r border-slate-200 px-2.5 py-1 text-[10px] text-slate-600 max-w-[170px] align-top" title={`${displayCategory}${displayGivenBy ? ` (Given by ${displayGivenBy})` : ''}`}>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span className="font-semibold text-slate-800 break-words">{displayCategory}</span>
                                {isTransferRow && (
                                  <span className="inline-flex items-center rounded bg-slate-100 border border-slate-200 px-1.5 py-0.2 text-[9.5px] font-semibold text-slate-600">
                                    Transfer
                                  </span>
                                )}
                                {isAdvance ? (
                                  <>
                                    {displayGivenBy && (
                                      <span className="text-[10px] text-blue-700 font-medium break-words">
                                        (Given by {displayGivenBy})
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    {(() => {
                                      const route = getRecipientRoute(entry, reportDetails)
                                      if (!route) return null
                                      return (
                                        <span className="text-[10px] text-blue-700 font-medium break-words">
                                          ({route.fromName} &rarr; {route.toName})
                                        </span>
                                      )
                                    })()}
                                    {entry.siteName && (
                                      <span className="text-[10px] text-emerald-700 font-medium break-words">
                                        [Site: {entry.siteName}]
                                      </span>
                                    )}
                                    {(entry.vehicleNo || entry.vehicleNumber) && (
                                      <span className="text-[10px] text-blue-700 font-medium break-words">
                                        [Veh: {entry.vehicleName ? `${entry.vehicleName} - ${entry.vehicleNo}` : (entry.vehicleNo || entry.vehicleNumber)}]
                                      </span>
                                    )}
                                    {(isMedicalClaim(entry) || isMedicalCategory(entry.category)) && (
                                      <div className="flex flex-wrap items-center gap-1">
                                        <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold border ${
                                          isMedicalDeductible(entry)
                                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        }`}>
                                          <HeartPulse size={9} />
                                          Medical ({isMedicalDeductible(entry) ? 'Deductible' : 'Company-Paid'})
                                        </span>
                                        {(reportDetails.beneficiaryName || entry.beneficiaryEmployeeName) &&
                                         (reportDetails.beneficiaryName || entry.beneficiaryEmployeeName).toLowerCase().trim() !== String(displayEmployeeName || '').toLowerCase().trim() && (
                                          <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                            For: {reportDetails.beneficiaryName || entry.beneficiaryEmployeeName}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="border-r border-slate-200 px-2.5 py-1 text-[10px] tabular-nums whitespace-nowrap text-left">
                              {isAdvance ? (
                                <div className="flex flex-col items-start gap-0.5">
                                  <span className="text-emerald-700 font-semibold">
                                    {new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
                                      effectiveAmount(entry)
                                    )}
                                  </span>
                                  {(entry.recoveryType === 'loan' || displayGivenBy || (entry.paidByName && entry.paidByName.toLowerCase().trim() !== String(entry.employeeName || '').toLowerCase().trim())) && (
                                    <span className="text-[9px] text-slate-400 font-normal leading-tight">
                                      {entry.recoveryType === 'loan' && (
                                        <span className="mr-1 font-semibold text-purple-700" title="Recovered via Monthly Loan EMI">Loan EMI</span>
                                      )}
                                      {(displayGivenBy || (entry.paidByName && entry.paidByName.toLowerCase().trim() !== String(entry.employeeName || '').toLowerCase().trim())) && (
                                        <span>({displayGivenBy ? `by ${displayGivenBy}` : entry.paidByName})</span>
                                      )}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300 font-normal">—</span>
                              )}
                            </td>
                            <td className="border-r border-slate-200 px-2.5 py-1 text-[10px] tabular-nums whitespace-nowrap text-left">
                              {!isAdvance ? (
                                <span className="text-rose-700 font-semibold">
                                  {new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
                                    effectiveAmount(entry)
                                  )}
                                </span>
                              ) : (
                                <span className="text-slate-300 font-normal">—</span>
                              )}
                            </td>
                            <td className="border-r border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 min-w-[200px] max-w-[340px] whitespace-normal break-words leading-snug align-top" title={displayRemarks !== '—' ? displayRemarks : undefined}>
                              {displayRemarks}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <div className="flex items-center justify-center gap-1 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity">
                                {isAdvance && entry.recoveryType !== 'loan' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleDeferAdvance(entry)}
                                      className="text-blue-600 hover:bg-blue-50 p-0.5 rounded transition-colors"
                                      title={`Defer deduction to ${formatMonthLabel(getNextMonth(getAdvanceDeductionMonth(entry)))}`}
                                    >
                                      <Clock size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConvertingLoanAdvance(entry)
                                        setLoanConvertForm({
                                          emiAmount: Math.round(Number(entry.amount || 0) / 3) || '',
                                          remarks: `Advance converted to loan - Txn #${entry.transactionNo || entry.id}`
                                        })
                                      }}
                                      className="text-purple-600 hover:bg-purple-50 p-0.5 rounded transition-colors"
                                      title="Convert to monthly loan installments"
                                    >
                                      <Wallet size={11} />
                                    </button>
                                  </>
                                )}
                                {entry.requestType === 'Pre-Approval' && entry.mdApproval === 'Approved' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFinalizingId(entry.id)
                                      setFinalizeAmount(entry.amount)
                                    }}
                                    className="text-emerald-600 hover:bg-emerald-50 p-0.5 rounded transition-colors"
                                    title="Submit Bill"
                                  >
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                      <polyline points="14 2 14 8 20 8" />
                                      <path d="M9 15l2 2 4-4" />
                                    </svg>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleEdit(entry)}
                                  className="text-amber-600 hover:bg-amber-50 p-0.5 rounded transition-colors"
                                  title="Edit & Revoke"
                                >
                                  <Edit2 size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(entry.id)}
                                  className="text-red-600 hover:bg-red-50 p-0.5 rounded transition-colors"
                                  title="Delete Transaction"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                          </React.Fragment>
                        )
                      })
                    )}
                  </tbody>
                  {reportUnifiedRows.length > 0 && (
                    <tfoot className="sticky bottom-0 z-20 border-t-2 border-slate-300 bg-slate-100 font-bold text-xs shadow-[0_-1px_0_0_#cbd5e1]">
                      <tr className="h-8">
                        {canSelectAll && <td className="border-r border-slate-200 px-2 py-1 text-center whitespace-nowrap"></td>}
                        <td className="border-r border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-800 uppercase tracking-wider whitespace-nowrap" colSpan={reportSelectedEmployees.length > 0 ? 1 : 2}>
                          Total ({reportUnifiedRows.length} {reportUnifiedRows.length === 1 ? 'record' : 'records'})
                        </td>
                        <td className="border-r border-slate-200 px-2.5 py-1.5 text-left text-[11px] font-body tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                          <div>
                            ₹{new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(reportRegisterTotals.displayAdvance)}
                          </div>
                          {reportRegisterTotals.isAllEmployeesView && reportRegisterTotals.transferAdvance > 0 && (
                            <div className="text-[9.5px] font-normal text-slate-500 leading-tight mt-0.5">
                              excl. transfers: ₹{new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(reportRegisterTotals.transferAdvance)}
                            </div>
                          )}
                        </td>
                        <td className="border-r border-slate-200 px-2.5 py-1.5 text-left text-[11px] font-body tabular-nums font-bold text-rose-700 whitespace-nowrap">
                          <div>
                            ₹{new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(reportRegisterTotals.displayExpense)}
                          </div>
                          {reportRegisterTotals.isAllEmployeesView && reportRegisterTotals.transferExpense > 0 && (
                            <div className="text-[9.5px] font-normal text-slate-500 leading-tight mt-0.5">
                              excl. transfers: ₹{new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(reportRegisterTotals.transferExpense)}
                            </div>
                          )}
                        </td>
                        <td className="border-r border-slate-200 px-2.5 py-1.5 whitespace-nowrap"></td>
                        <td className="px-1.5 py-1.5 text-center whitespace-nowrap"></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
            )}

            {reportActiveTab === 'register' && reportViewMode === 'calendar' && (
              <div className="flex flex-col lg:flex-row gap-4 items-start w-full">
                {/* Left Column: Compact Shadcn Monthly Calendar */}
                <div className="w-full lg:w-[368px] shrink-0 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-slate-100">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 font-heading">
                        {format(calendarDisplayMonth, 'MMMM yyyy')}
                      </h3>
                      <p className="text-xs text-slate-600 font-body">
                        {calendarMonthSummary.expenseDays} expense {calendarMonthSummary.expenseDays === 1 ? 'day' : 'days'} • {calendarMonthSummary.totalRecords} records
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600">Monthly Expense</span>
                      <span className="text-sm font-bold font-body tabular-nums text-rose-700">
                        {formatINR(calendarMonthSummary.expenseTotal)}
                      </span>
                      {calendarMonthSummary.isAllEmployeesView && calendarMonthSummary.transferExpenseTotal > 0 && (
                        <span className="block text-[10px] font-body tabular-nums text-slate-500">
                          excl. transfers: {formatINR(calendarMonthSummary.transferExpenseTotal)}
                        </span>
                      )}
                    </div>
                  </div>

                  <CalendarStatsContext.Provider value={calendarDailyStats}>
                    <div className="flex justify-center">
                      <ShadcnCalendar
                        mode="single"
                        selected={calendarSelectedDate}
                        onSelect={(date) => {
                          if (date) {
                            setCalendarSelectedDate(date)
                            if (
                              date.getMonth() !== calendarDisplayMonth.getMonth() ||
                              date.getFullYear() !== calendarDisplayMonth.getFullYear()
                            ) {
                              setCalendarDisplayMonth(new Date(date.getFullYear(), date.getMonth(), 1))
                            }
                          }
                        }}
                        month={calendarDisplayMonth}
                        onMonthChange={(m) => {
                          if (m) setCalendarDisplayMonth(m)
                        }}
                        captionLayout="dropdown"
                        startMonth={new Date(2022, 0)}
                        endMonth={new Date(2032, 11)}
                        components={{ DayButton: ExpenseCalendarDayButton }}
                        className="p-0 w-full [--cell-size:2.65rem]"
                      />
                    </div>
                  </CalendarStatsContext.Provider>

                  <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between text-xs font-medium text-slate-700">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                        <span>Expense</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                        <span>Advance</span>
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
                        setCalendarDisplayMonth(new Date(now.getFullYear(), now.getMonth(), 1))
                        setCalendarSelectedDate(now)
                      }}
                      className="font-semibold text-blue-700 hover:text-blue-800"
                    >
                      Today
                    </button>
                  </div>
                </div>

                {/* Right Column: Selected Date Breakdown Side Panel */}
                <div className="flex-1 min-w-0 w-full rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                  {/* Side Panel Selected Date + Controls */}
                  <div className="px-4 pt-3 pb-2 border-b border-slate-100 bg-white flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 font-heading">
                      {format(calendarSelectedDate, 'EEE, dd MMM yyyy')}
                    </h3>
                  </div>

                  {/* Side Panel Controls: Breakdown Mode & Entry Type */}
                  <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                      {[
                        { id: 'transactions', label: 'Break-ups', icon: LayoutList },
                        { id: 'category', label: 'Category-wise', icon: Tag },
                        { id: 'employee', label: 'Employee-wise', icon: Users }
                      ].map((tab) => {
                        const Icon = tab.icon
                        const active = calendarPanelTab === tab.id
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setCalendarPanelTab(tab.id)}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-all font-heading ${
                              active
                                ? 'bg-blue-600 text-white shadow-2xs'
                                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                            }`}
                          >
                            <Icon size={13} />
                            {tab.label}
                          </button>
                        )
                      })}
                    </div>

                    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                      {[
                        { id: 'All', label: 'All' },
                        { id: 'Expense', label: 'Expenses' },
                        { id: 'Advance', label: 'Advances' }
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setCalendarSideTypeFilter(opt.id)}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            calendarSideTypeFilter === opt.id
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Side Panel Content */}
                  <div className="p-4 space-y-4">
                    {selectedDayBreakdown.entries.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 py-12 text-center">
                        <CalendarDays size={26} className="mx-auto text-slate-400 mb-2" />
                        <p className="text-xs font-semibold text-slate-700">
                          No {calendarSideTypeFilter === 'All' ? 'records' : calendarSideTypeFilter.toLowerCase() + ' entries'} on {format(calendarSelectedDate, 'EEE, dd MMM yyyy')}
                        </p>
                        <p className="text-xs text-slate-600 mt-1">
                          Select a highlighted date on the calendar or switch the filter above to inspect other entries.
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* Category-wise Detailed View */}
                        {calendarPanelTab === 'category' && (
                          <div className="space-y-3">
                            {selectedDayBreakdown.byCategory.map((cat) => {
                              const share = selectedDayBreakdown.filteredTotal > 0
                                ? Math.round((cat.total / selectedDayBreakdown.filteredTotal) * 100)
                                : 0
                              return (
                                <div key={cat.name} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                                  <div className="px-3.5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-900 font-heading truncate">{cat.name}</span>
                                        <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-body tabular-nums text-slate-700">
                                          {cat.count} {cat.count === 1 ? 'item' : 'items'} • {share}%
                                        </span>
                                      </div>
                                    </div>
                                    <span className="text-xs font-bold font-body tabular-nums text-slate-900 shrink-0">
                                      {formatINR(cat.total)}
                                    </span>
                                  </div>
                                  <div className="divide-y divide-slate-100">
                                    {cat.items.map(({ entry, details, isAdvance, amt, empName, route }) => (
                                      <div key={entry.id} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                                        <div className="min-w-0 flex-1">
                                          <span className="font-semibold text-slate-800">{empName}</span>
                                          {route && (
                                            <span className="text-blue-700 font-medium ml-1.5 text-[11px]">
                                              ({route.fromName} &rarr; {route.toName})
                                            </span>
                                          )}
                                          {(details.displayRemarks || entry.remarks || entry.reason) && (
                                            <span className="text-slate-600 ml-2 text-xs">
                                              — {details.displayRemarks || entry.remarks || entry.reason}
                                            </span>
                                          )}
                                        </div>
                                        <span className={`font-body tabular-nums font-semibold shrink-0 ${isAdvance ? 'text-emerald-700' : 'text-rose-700'}`}>
                                          {formatINR(amt)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}

                        {/* Employee-wise Detailed View */}
                        {calendarPanelTab === 'employee' && (
                          <div className="space-y-3">
                            {selectedDayBreakdown.byEmployee.map((emp) => {
                              const share = selectedDayBreakdown.filteredTotal > 0
                                ? Math.round((emp.total / selectedDayBreakdown.filteredTotal) * 100)
                                : 0
                              return (
                                <div key={emp.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                                  <div className="px-3.5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-bold text-slate-900 font-heading">{emp.name}</span>
                                        <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-body tabular-nums text-slate-700">
                                          {emp.count} {emp.count === 1 ? 'item' : 'items'} • {share}%
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap gap-1 mt-1">
                                        {emp.categories.map((c) => (
                                          <span key={c} className="rounded bg-blue-50 text-blue-700 border border-blue-100 px-1.5 py-0.5 text-[11px] font-semibold">
                                            {c}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                    <span className="text-xs font-bold font-body tabular-nums text-slate-900 shrink-0">
                                      {formatINR(emp.total)}
                                    </span>
                                  </div>
                                  <div className="divide-y divide-slate-100">
                                    {emp.items.map(({ entry, details, isAdvance, amt, catName, route }) => (
                                      <div key={entry.id} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                                        <div className="min-w-0 flex-1">
                                          <span className="font-semibold text-slate-800">{catName}</span>
                                          {route && (
                                            <span className="text-blue-700 font-medium ml-1.5 text-[11px]">
                                              ({route.fromName} &rarr; {route.toName})
                                            </span>
                                          )}
                                          {(details.displayRemarks || entry.remarks || entry.reason) && (
                                            <span className="text-slate-600 ml-2 text-xs">
                                              — {details.displayRemarks || entry.remarks || entry.reason}
                                            </span>
                                          )}
                                        </div>
                                        <span className={`font-body tabular-nums font-semibold shrink-0 ${isAdvance ? 'text-emerald-700' : 'text-rose-700'}`}>
                                          {formatINR(amt)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}

                        {/* Break-ups View: Expenses on top + Advances at bottom */}
                        {calendarPanelTab === 'transactions' && (() => {
                          const expenseEntries = selectedDayBreakdown.entries.filter((entry) => getAccountingEntryType(entry) !== 'Advance')
                          const advanceEntries = selectedDayBreakdown.entries.filter((entry) => getAccountingEntryType(entry) === 'Advance')
                          const sections = [
                            ...(calendarSideTypeFilter !== 'Advance'
                              ? [{ key: 'Expense', title: 'Expenses', isAdvanceSection: false, items: expenseEntries }]
                              : []),
                            ...(calendarSideTypeFilter !== 'Expense'
                              ? [{ key: 'Advance', title: 'Advances', isAdvanceSection: true, items: advanceEntries }]
                              : [])
                          ]

                          return (
                            <div className="space-y-4">
                              {sections.map((section) => {
                                const isAllEmployeesView = reportSelectedEmployees.length === 0
                                let grossSectionTotal = 0
                                let transferSectionTotal = 0
                                section.items.forEach((entry) => {
                                  const amt = effectiveAmount(entry)
                                  grossSectionTotal += amt
                                  if (isCrossEmployeeTransferEntry(entry)) transferSectionTotal += amt
                                })
                                const sectionTotal = isAllEmployeesView
                                  ? grossSectionTotal - transferSectionTotal
                                  : grossSectionTotal
                                return (
                                  <div key={section.key} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                                    <div className={`px-3 py-2 border-b border-slate-200 flex items-center justify-between ${
                                      section.isAdvanceSection ? 'bg-emerald-50/50' : 'bg-rose-50/40'
                                    }`}>
                                      <span className={`text-xs font-bold uppercase tracking-wider font-heading ${
                                        section.isAdvanceSection ? 'text-emerald-800' : 'text-rose-800'
                                      }`}>
                                        {section.title} ({section.items.length})
                                      </span>
                                      <div className="text-right">
                                        <span className={`text-xs font-bold font-body tabular-nums ${
                                          section.isAdvanceSection ? 'text-emerald-700' : 'text-rose-700'
                                        }`}>
                                          {formatINR(sectionTotal)}
                                        </span>
                                        {isAllEmployeesView && transferSectionTotal > 0 && (
                                          <span className="ml-1.5 text-[10px] font-body tabular-nums text-slate-500">
                                            (excl. trf: {formatINR(transferSectionTotal)})
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    {section.items.length === 0 ? (
                                      <div className="px-3 py-3 text-xs text-slate-600 italic">
                                        No {section.title.toLowerCase()} recorded on {format(calendarSelectedDate, 'EEE, dd MMM yyyy')}.
                                      </div>
                                    ) : (
                                      <table className="w-full border-collapse text-left">
                                        <thead>
                                          <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700 divide-x divide-slate-200/50">
                                            <th className="px-2.5 py-2 w-[170px]">Category</th>
                                            <th className="px-2.5 py-2 whitespace-nowrap w-[1%]">Amount</th>
                                            <th className="px-2.5 py-2 whitespace-nowrap w-[115px]">Employee</th>
                                            <th className="px-3 py-2 min-w-[220px]">Remarks</th>
                                            <th className="px-2 py-2 text-center whitespace-nowrap w-[1%]">Actions</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 text-xs">
                                          {section.items.map((entry) => {
                                            const isAdvance = section.isAdvanceSection
                                            const details = resolveReportEntryDetails(entry, employees, entries)
                                            const isTransferRow = isCrossEmployeeTransferEntry(entry, details)
                                            const empName = details.displayEmployeeName || entry.employeeName || '—'
                                            const catName = details.displayCategory || entry.category || entry.type || '—'
                                            const route = !isAdvance ? getRecipientRoute(entry, details) : null
                                            const displayGivenBy = isAdvance ? (details.displayGivenBy || entry.givenByEmployeeName || null) : null
                                            const rawRemarks = String(details.displayRemarks || entry.remarks || entry.reason || '')
                                            const cashPaidMatch = rawRemarks.match(/^Cash paid from\s+.+?\s+-\s+(.*)$/i)
                                            const remarksText = cashPaidMatch ? (cashPaidMatch[1] || '—') : (rawRemarks || '—')
                                            return (
                                              <tr key={entry.id} className="hover:bg-slate-50/70 divide-x divide-slate-200/50 align-top">
                                                <td className="px-2.5 py-2 font-medium text-slate-800 max-w-[190px]">
                                                  <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 leading-snug">
                                                    <span>{catName}</span>
                                                    {isTransferRow && (
                                                      <span className="inline-flex items-center rounded bg-slate-100 border border-slate-200 px-1.5 py-0.2 text-[9.5px] font-semibold text-slate-600">
                                                        Transfer
                                                      </span>
                                                    )}
                                                    {route && (
                                                      <span className="text-[11px] text-blue-700 font-medium">
                                                        ({route.fromName} &rarr; {route.toName})
                                                      </span>
                                                    )}
                                                    {displayGivenBy && (
                                                      <span className="text-[11px] text-blue-700 font-medium">
                                                        (Given by {displayGivenBy})
                                                      </span>
                                                    )}
                                                  </div>
                                                </td>
                                                <td className={`px-2.5 py-2 font-body tabular-nums font-bold whitespace-nowrap ${
                                                  isAdvance ? 'text-emerald-700' : 'text-rose-700'
                                                }`}>
                                                  {formatINR(effectiveAmount(entry))}
                                                </td>
                                                <td className="px-2.5 py-2 text-slate-700 max-w-[125px] truncate" title={empName}>
                                                  {empName}
                                                </td>
                                                <td
                                                  className="px-3 py-2 text-slate-700 min-w-[220px] whitespace-normal break-words leading-snug"
                                                  title={remarksText !== '—' ? remarksText : undefined}
                                                >
                                                  {remarksText}
                                                </td>
                                                <td className="px-2 py-2 text-center whitespace-nowrap">
                                                  <div className="inline-flex items-center gap-1">
                                                    <button
                                                      type="button"
                                                      onClick={() => handleEdit(entry)}
                                                      className="p-1 text-amber-600 hover:bg-amber-50 rounded"
                                                      title="Edit & Revoke"
                                                    >
                                                      <Edit2 size={12} />
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleDelete(entry.id)}
                                                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                                                      title="Delete Transaction"
                                                    >
                                                      <Trash2 size={12} />
                                                    </button>
                                                  </div>
                                                </td>
                                              </tr>
                                            )
                                          })}
                                        </tbody>
                                        <tfoot>
                                          <tr className="border-t border-slate-200 bg-slate-50 text-xs font-bold divide-x divide-slate-200/50">
                                            <td className="px-2.5 py-2" />
                                            <td className={`px-2.5 py-2 font-body tabular-nums whitespace-nowrap ${
                                              section.isAdvanceSection ? 'text-emerald-700' : 'text-rose-700'
                                            }`}>
                                              {formatINR(sectionTotal)}
                                            </td>
                                            <td className="px-2.5 py-2" colSpan={3} />
                                          </tr>
                                        </tfoot>
                                      </table>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          )
                        })()}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Medical Claims & Quotas Dashboard */}
            {reportActiveTab === 'medical' && (
              <div className="space-y-6 w-full">
                {/* KPI Summary Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* 1. Total Medical Spending */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 font-body">Total Medical Spending</span>
                      <div className="h-8 w-8 rounded-lg bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
                        <HeartPulse size={16} />
                      </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-xl font-bold text-slate-900 font-mono">
                        ₹{formatINR(medicalKpiMetrics.totalAmount)}
                      </span>
                      <span className="text-xs text-slate-500 font-body">
                        ({medicalKpiMetrics.totalCount} {medicalKpiMetrics.totalCount === 1 ? 'claim' : 'claims'})
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 font-body">
                      Across advances & expenses
                    </p>
                  </div>

                  {/* 2. Payroll Deductible Claims */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 font-body">Payroll Recovered</span>
                      <div className="h-8 w-8 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
                        <Banknote size={16} />
                      </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-xl font-bold text-amber-700 font-mono">
                        ₹{formatINR(medicalKpiMetrics.deductibleAmount)}
                      </span>
                      <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 font-body">
                        Deductible
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 font-body">
                      Recovered in employee salary slip
                    </p>
                  </div>

                  {/* 3. Company-Funded Grants */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 font-body">Company Grants</span>
                      <div className="h-8 w-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
                        <Sparkles size={16} />
                      </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-xl font-bold text-emerald-700 font-mono">
                        ₹{formatINR(medicalKpiMetrics.nonDeductibleAmount)}
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-body">
                        Grant
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 font-body">
                      Paid by company, 0 salary deduction
                    </p>
                  </div>

                  {/* 4. Active Claimants */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 font-body">Active Claimants</span>
                      <div className="h-8 w-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                        <Users size={16} />
                      </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-xl font-bold text-slate-900 font-mono">
                        {medicalKpiMetrics.claimantsCount}
                      </span>
                      <span className="text-xs text-slate-500 font-body">
                        staff member{medicalKpiMetrics.claimantsCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 font-body">
                      Beneficiaries receiving care
                    </p>
                  </div>
                </div>

                {/* Section 1: Medical Claims Transaction Audit Table */}
                <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between border-b border-slate-200 px-4 py-3 bg-white gap-3">
                    <div className="flex items-center gap-2">
                      <div className="h-7 w-7 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
                        <HeartPulse size={15} />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 font-heading">
                          Medical Claims Audit Log
                        </h3>
                        <p className="text-[11px] text-slate-500 font-body">
                          Historical claims with beneficiary allocation and payroll recovery classification
                        </p>
                      </div>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
                      {medicalAuditRows.length} Claim{medicalAuditRows.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  {medicalAuditRows.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                      <div className="h-12 w-12 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400 mb-3">
                        <HeartPulse size={24} />
                      </div>
                      <h4 className="text-sm font-bold text-slate-800 font-heading">No Medical Claims Found</h4>
                      <p className="text-xs text-slate-500 mt-1 max-w-sm font-body">
                        No medical expense or advance transactions recorded for the selected filter criteria.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs font-body">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                            <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                            <th className="px-3.5 py-2.5 whitespace-nowrap">Beneficiary Staff</th>
                            <th className="px-3.5 py-2.5 whitespace-nowrap">Type</th>
                            <th className="px-3.5 py-2.5 whitespace-nowrap">Category</th>
                            <th className="px-3.5 py-2.5 whitespace-nowrap text-right">Amount</th>
                            <th className="px-3.5 py-2.5 whitespace-nowrap text-center">Payroll Deductibility</th>
                            <th className="px-3.5 py-2.5 whitespace-nowrap text-center">Status</th>
                            <th className="px-3.5 py-2.5 whitespace-nowrap text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {medicalAuditRows.map((entry) => {
                            const isDed = isMedicalDeductible(entry)
                            const entryType = getAccountingEntryType(entry)
                            const beneficiaryName = entry.employeeName || entry.employee || '—'
                            const empObj = employees.find((e) => e.id === entry.employeeId || e.name === beneficiaryName)
                            const dept = empObj?.department || ''

                            return (
                              <tr key={entry.id} className="hover:bg-slate-50/60 transition-colors">
                                <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-slate-600 text-[11px]">
                                  {entry.date ? new Date(entry.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <div className="flex flex-col">
                                    <span className="font-semibold text-slate-900 font-heading">{beneficiaryName}</span>
                                    {dept && <span className="text-[10px] text-slate-500 font-body">{dept}</span>}
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                    entryType === 'Advance'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-blue-50 text-blue-700 border border-blue-200'
                                  }`}>
                                    {entryType}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-700">
                                  <div className="flex items-center gap-1.5">
                                    <HeartPulse size={13} className="text-rose-500 shrink-0" />
                                    <span className="font-medium">{entry.category || 'Medical'}</span>
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap text-right font-mono font-bold text-slate-900">
                                  ₹{new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(effectiveAmount(entry))}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap text-center">
                                  {isDed ? (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 border border-amber-200 font-body">
                                      <Banknote size={12} className="text-amber-600" />
                                      Deductible (Salary Recovery)
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 border border-emerald-200 font-body">
                                      <Sparkles size={12} className="text-emerald-600" />
                                      Non-Deductible (Company Grant)
                                    </span>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap text-center">
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                    entry.status === 'Approved'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : entry.status === 'Rejected'
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                                  }`}>
                                    {entry.status || 'Approved'}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap text-center">
                                  {(isAdmin || entry.createdBy === user?.name || entry.createdById === user?.uid) && (
                                    <button
                                      type="button"
                                      onClick={() => handleEdit(entry)}
                                      className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                                      title="Edit Claim"
                                    >
                                      <Edit2 size={13} />
                                    </button>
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

                {/* Section 2: Employee Healthcare Quota Utilization Table */}
                <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between border-b border-slate-200 px-4 py-3 bg-white gap-3">
                    <div className="flex items-center gap-2">
                      <div className="h-7 w-7 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                        <Users size={15} />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 font-heading">
                          Employee Healthcare Quota Utilization
                        </h3>
                        <p className="text-[11px] text-slate-500 font-body">
                          Target Month: <span className="font-mono font-semibold text-slate-700">{reportMonth || new Date().toISOString().slice(0, 7)}</span> | Comparison against monthly & annual ceilings
                        </p>
                      </div>
                    </div>

                    {/* Search input for Quota Table */}
                    <div className="relative w-64">
                      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={medicalQuotaSearch}
                        onChange={(e) => setMedicalQuotaSearch(e.target.value)}
                        placeholder="Search employee or dept..."
                        className="h-9 w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 py-1 text-xs focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs font-body">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                          <th className="px-3.5 py-2.5 whitespace-nowrap">Employee</th>
                          <th className="px-3.5 py-2.5 whitespace-nowrap">Monthly Quota</th>
                          <th className="px-3.5 py-2.5 whitespace-nowrap">Monthly Used</th>
                          <th className="px-3.5 py-2.5 whitespace-nowrap">Monthly Remaining</th>
                          <th className="px-3.5 py-2.5 whitespace-nowrap">Annual Quota</th>
                          <th className="px-3.5 py-2.5 whitespace-nowrap">Annual Used</th>
                          <th className="px-3.5 py-2.5 whitespace-nowrap">Annual Remaining</th>
                          <th className="px-3.5 py-2.5 whitespace-nowrap text-center">Policy Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {medicalQuotaList.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="text-center py-8 text-slate-500 text-xs">
                              No employee records found.
                            </td>
                          </tr>
                        ) : (
                          medicalQuotaList.map((item) => {
                            const empName = item.employee?.name || 'Staff'
                            const empCode = item.employee?.employeeId || item.employee?.id || ''
                            const dept = item.employee?.department || ''
                            const isExceeded = item.monthlyExceeded > 0 || item.yearlyExceeded > 0
                            const monthlyPct = item.monthlyLimit > 0 ? Math.min(100, Math.round((item.monthlyUsed / item.monthlyLimit) * 100)) : 0
                            const yearlyPct = item.yearlyLimit > 0 ? Math.min(100, Math.round((item.yearlyUsed / item.yearlyLimit) * 100)) : 0

                            return (
                              <tr key={item.employeeId || item.employee?.id} className="hover:bg-slate-50/60 transition-colors">
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <div className="flex flex-col">
                                    <span className="font-semibold text-slate-900 font-heading">{empName}</span>
                                    <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                                      {empCode && <span className="font-mono">{empCode}</span>}
                                      {dept && <span>• {dept}</span>}
                                      {item.isOverridden && (
                                        <span className="rounded bg-indigo-50 px-1 py-0.2 text-[9px] font-bold text-indigo-700 border border-indigo-200">
                                          Custom Limit
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-slate-700">
                                  ₹{formatINR(item.monthlyLimit)}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <div className="flex flex-col">
                                    <span className={`font-mono font-semibold ${item.monthlyExceeded > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                                      ₹{formatINR(item.monthlyUsed)}
                                    </span>
                                    <div className="w-20 bg-slate-100 rounded-full h-1 mt-1 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${item.monthlyExceeded > 0 ? 'bg-rose-500' : monthlyPct > 80 ? 'bg-amber-500' : 'bg-blue-600'}`}
                                        style={{ width: `${monthlyPct}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  {item.monthlyExceeded > 0 ? (
                                    <span className="font-mono text-rose-600 font-semibold text-[11px]">
                                      -₹{formatINR(item.monthlyExceeded)} (Over)
                                    </span>
                                  ) : (
                                    <span className="font-mono text-emerald-700 font-semibold">
                                      ₹{formatINR(item.monthlyRemaining)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-slate-700">
                                  ₹{formatINR(item.yearlyLimit)}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <div className="flex flex-col">
                                    <span className={`font-mono font-semibold ${item.yearlyExceeded > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                                      ₹{formatINR(item.yearlyUsed)}
                                    </span>
                                    <div className="w-20 bg-slate-100 rounded-full h-1 mt-1 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${item.yearlyExceeded > 0 ? 'bg-rose-500' : yearlyPct > 80 ? 'bg-amber-500' : 'bg-emerald-600'}`}
                                        style={{ width: `${yearlyPct}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  {item.yearlyExceeded > 0 ? (
                                    <span className="font-mono text-rose-600 font-semibold text-[11px]">
                                      -₹{formatINR(item.yearlyExceeded)} (Over)
                                    </span>
                                  ) : (
                                    <span className="font-mono text-emerald-700 font-semibold">
                                      ₹{formatINR(item.yearlyRemaining)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap text-center">
                                  {isExceeded ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200">
                                      Exceeded Limit
                                    </span>
                                  ) : item.monthlyUsed > 0 ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 border border-blue-200">
                                      Active Claimant
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                                      Within Limit
                                    </span>
                                  )}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cash Summary Module */}
      {(activeModule === 'Cash Summary' || activeModule === 'Summary') && (
        <div className="space-y-5">
          {loading ? (
            <div className="flex justify-center py-16">
              <Spinner />
            </div>
          ) : (
            <>
              <div className="relative z-30 rounded-[12px] border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-end gap-3 bg-slate-50/70 px-5 py-3.5">
                  {/* Period View Mode Toggle */}
                  <div className="flex flex-col">
                    <span className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400 font-body">View By</span>
                    <div className="inline-flex h-9 p-0.5 rounded-lg border border-slate-200 bg-slate-100/90 items-center">
                      <button
                        type="button"
                        onClick={() => setSummaryPeriodMode('month')}
                        className={`h-7.5 px-3 rounded-md text-xs font-semibold transition-all font-body ${
                          summaryPeriodMode === 'month'
                            ? 'bg-white text-blue-600 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Month
                      </button>
                      <button
                        type="button"
                        onClick={() => setSummaryPeriodMode('range')}
                        className={`h-7.5 px-3 rounded-md text-xs font-semibold transition-all font-body ${
                          summaryPeriodMode === 'range'
                            ? 'bg-white text-blue-600 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Date Range
                      </button>
                    </div>
                  </div>

                  {/* Date Selector Inputs */}
                  {summaryPeriodMode === 'month' ? (
                    <div className="flex flex-col">
                      <label className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400 font-body">Statement Month</label>
                      <div className="relative z-30">
                        <DatePicker
                          selected={summaryMonthDate}
                          onChange={(date) => {
                            if (date) {
                              const yyyy = date.getFullYear()
                              const mm = String(date.getMonth() + 1).padStart(2, '0')
                              setSummaryMonth(`${yyyy}-${mm}`)
                            }
                          }}
                          dateFormat="MMMM yyyy"
                          showMonthYearPicker
                          popperClassName="z-[99999] shadow-2xl"
                          popperPlacement="bottom-start"
                          popperProps={{ strategy: 'fixed' }}
                          portalId="root"
                          className="h-9 w-full sm:w-[175px] rounded-md border border-slate-200 bg-white px-3 pl-8 text-xs font-medium text-slate-800 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 font-body cursor-pointer"
                        />
                        <Calendar size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="flex flex-col">
                        <label className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400 font-body">From Date</label>
                        <div className="relative z-30">
                          <DatePicker
                            selected={summaryFromDate ? parseISO(summaryFromDate) : null}
                            onChange={(date) => {
                              setSummaryFromDate(date ? format(date, 'yyyy-MM-dd') : '')
                            }}
                            maxDate={summaryToDate ? parseISO(summaryToDate) : undefined}
                            dateFormat="dd MMM yyyy"
                            placeholderText="Start date"
                            popperClassName="z-[99999] shadow-2xl"
                            popperPlacement="bottom-start"
                            popperProps={{ strategy: 'fixed' }}
                            portalId="root"
                            className="h-9 w-[132px] rounded-md border border-slate-200 bg-white px-2 pl-7 text-xs font-medium text-slate-800 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 font-body cursor-pointer"
                          />
                          <Calendar size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        </div>
                      </div>
                      <div className="flex flex-col">
                        <label className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400 font-body">To Date</label>
                        <div className="relative z-30">
                          <DatePicker
                            selected={summaryToDate ? parseISO(summaryToDate) : null}
                            onChange={(date) => {
                              setSummaryToDate(date ? format(date, 'yyyy-MM-dd') : '')
                            }}
                            minDate={summaryFromDate ? parseISO(summaryFromDate) : undefined}
                            dateFormat="dd MMM yyyy"
                            placeholderText="End date"
                            popperClassName="z-[99999] shadow-2xl"
                            popperPlacement="bottom-start"
                            popperProps={{ strategy: 'fixed' }}
                            portalId="root"
                            className="h-9 w-[132px] rounded-md border border-slate-200 bg-white px-2 pl-7 text-xs font-medium text-slate-800 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 font-body cursor-pointer"
                          />
                          <Calendar size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSummaryPeriodMode('month')
                          setSummaryFromDate(firstDayOfMonth)
                          setSummaryToDate(today)
                        }}
                        title="Reset to Monthly view"
                        className="h-9 px-2.5 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors font-body shadow-xs"
                      >
                        <RotateCcw size={13} className="mr-1 text-slate-400" />
                        Month
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* 2-Column Grid: Left (Employee Summary) + Right (Notion-inspired Advances / Category Table) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                {/* Left Side: Employee Summary (Period balances) */}
                <div className="overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-sm flex flex-col">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 px-5 py-3.5 bg-slate-50/40">
                    <div className="flex items-center gap-2">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 font-body">
                          {summaryPeriodMode === 'range' ? 'Period balances' : 'Monthly balances'}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-semibold text-slate-900 font-heading">Employee Summary</h3>
                          <span className="hidden sm:inline text-[10px] font-medium text-blue-600 font-body">
                            (click to view breakdown)
                          </span>
                        </div>
                      </div>
                      <span className="ml-1 px-1.5 py-0.5 text-[10px] font-medium tabular-nums rounded bg-slate-100 text-slate-600 border border-slate-200/60">
                        {filteredEmployeeRows.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="relative w-40 sm:w-44">
                        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        <input
                          type="text"
                          value={summaryEmployeeSearch}
                          onChange={(e) => setSummaryEmployeeSearch(e.target.value)}
                          placeholder="Filter employee..."
                          className="w-full h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-200 rounded-md outline-none focus:border-blue-600 font-body placeholder:text-slate-400 text-slate-800"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="max-h-[560px] overflow-y-auto overflow-x-auto slim-scrollbar flex-1">
                    <table className="w-full border-separate border-spacing-0 text-left text-xs font-body">
                      <thead className="sticky top-0 z-10 shadow-2xs backdrop-blur-xs">
                        <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-700 font-heading bg-slate-100/95">
                          <th className="px-3 py-2 border-r border-b border-slate-200">
                            Employee
                          </th>
                          <th className="px-3 py-2 text-right border-r border-b border-slate-200">
                            Advance
                          </th>
                          <th className="px-3 py-2 text-right border-r border-b border-slate-200">
                            Expense
                          </th>
                          <th className="px-3 py-2 text-right border-b border-slate-200">
                            Net Balance
                          </th>
                        </tr>
                      </thead>
                      <tbody className="text-xs">
                        {filteredEmployeeRows.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-4 py-12 text-center text-xs font-normal text-slate-400 border-b border-slate-200/60">
                              {summaryEmployeeSearch ? 'No matching employee found.' : `No employee advance or expense records for this ${summaryPeriodMode === 'range' ? 'period' : 'month'}.`}
                            </td>
                          </tr>
                        ) : (
                          filteredEmployeeRows.slice(0, employeeBalancesLimit).map((emp) => {
                            const effectiveAdvance = emp.effectiveAdvance ?? Math.max(0, emp.advance - (emp.deductedInPrevMonth || 0))
                            const isAdvanceSurplus = effectiveAdvance > emp.expense
                            const isExpenseSurplus = emp.expense > effectiveAdvance
                            const diff = Math.abs(effectiveAdvance - emp.expense)
                            const targetMonthName = formatOnlyMonthName(emp.deductedInPrevMonthTarget) || formatOnlyMonthName(getPreviousMonth(statementCutoffMonth)) || 'prev'
                            const isSelected = activeSummaryEmployee && (activeSummaryEmployee.id === emp.id || activeSummaryEmployee.name === emp.name)

                            return (
                              <tr
                                key={emp.id}
                                onClick={() => handleSelectSummaryEmployee(emp)}
                                className={`group cursor-pointer transition-colors select-none ${
                                  isSelected
                                    ? 'bg-blue-50/95'
                                    : 'hover:bg-blue-50/30 even:bg-slate-50/35'
                                }`}
                                title={`Click to view advance breakdown for ${emp.name}`}
                              >
                                <td className={`px-3 py-1.5 border-r border-b border-slate-200/60 border-l-2 transition-colors ${
                                  isSelected ? 'border-l-blue-600' : 'border-l-transparent'
                                }`}>
                                  <span
                                    className={`font-semibold font-body text-xs transition-colors inline-flex items-center ${
                                      isSelected
                                        ? 'text-blue-700'
                                        : 'text-slate-800 group-hover:text-blue-600 hover:underline'
                                    }`}
                                  >
                                    {emp.name}
                                  </span>
                                </td>
                                <td className="px-3 py-1.5 text-right font-medium tabular-nums text-slate-700 border-r border-b border-slate-200/60">
                                  {emp.advance > 0 ? (
                                    <div>
                                      <div className="font-medium tabular-nums">{formatINR(emp.advance)}</div>
                                      {emp.deductedInPrevMonth > 0 && (
                                        <div
                                          className="text-[10px] font-normal text-amber-700 font-body whitespace-nowrap"
                                          title={`₹${Number(emp.deductedInPrevMonth || 0).toLocaleString('en-IN')} deducted in ${formatMonthLabel(emp.deductedInPrevMonthTarget)} salary`}
                                        >
                                          ({formatINR(emp.deductedInPrevMonth)} in {targetMonthName})
                                        </div>
                                      )}
                                    </div>
                                  ) : <span className="text-slate-300 font-normal">—</span>}
                                </td>
                                <td className="px-3 py-1.5 text-right font-medium tabular-nums text-slate-700 border-r border-b border-slate-200/60">
                                  {emp.expense > 0 ? formatINR(emp.expense) : <span className="text-slate-300 font-normal">—</span>}
                                </td>
                                <td className="px-3 py-1.5 text-right tabular-nums border-b border-slate-200/60">
                                  {isAdvanceSurplus ? (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded border border-emerald-200/70 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-emerald-800"
                                      title={emp.deductedInPrevMonth > 0 ? `Advance ₹${effectiveAdvance.toLocaleString('en-IN')} (minus ₹${emp.deductedInPrevMonth.toLocaleString('en-IN')} in ${targetMonthName}) - Expense ₹${emp.expense.toLocaleString('en-IN')}` : "Advance surplus (cash in hand)"}
                                    >
                                      +{formatINR(diff)}
                                    </span>
                                  ) : isExpenseSurplus ? (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded border border-rose-200/70 bg-rose-50 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-rose-800"
                                      title={emp.deductedInPrevMonth > 0 ? `Expense ₹${emp.expense.toLocaleString('en-IN')} - Advance ₹${effectiveAdvance.toLocaleString('en-IN')} (minus ₹${emp.deductedInPrevMonth.toLocaleString('en-IN')} in ${targetMonthName})` : "Expense surplus (due to employee)"}
                                    >
                                      -{formatINR(diff)}
                                    </span>
                                  ) : (
                                    <span
                                      className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-500"
                                      title={emp.deductedInPrevMonth > 0 ? `Settled: Advance ₹${effectiveAdvance.toLocaleString('en-IN')} (after ${targetMonthName} deduction) = Expense ₹${emp.expense.toLocaleString('en-IN')}` : "Settled (Advance = Expense)"}
                                    >
                                      ₹0.00
                                    </span>
                                  )}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                      {monthlyStatement.employeeRows?.length > 0 && (
                        <tfoot className="bg-slate-100/95 border-t-2 border-slate-300 font-bold text-xs sticky bottom-0 z-10 backdrop-blur-xs shadow-2xs">
                          <tr>
                            <td className="px-3 py-2 border-r border-slate-200 text-slate-800 font-heading text-[11px]">Total ({monthlyStatement.employeeRows.length})</td>
                            <td className="px-3 py-2 text-right font-medium tabular-nums text-emerald-700 border-r border-slate-200 text-xs">
                              <div className="font-semibold">{formatINR(employeeSummaryTotals.totalAdvance)}</div>
                              {employeeSummaryTotals.totalDeductedInPrevMonth > 0 && (
                                <div className="text-[9.5px] font-normal text-amber-700 font-body whitespace-nowrap">
                                  ({formatINR(employeeSummaryTotals.totalDeductedInPrevMonth)} in {employeeSummaryTotals.prevMonthName})
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums text-rose-700 border-r border-slate-200 text-xs">{formatINR(employeeSummaryTotals.totalExpense)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-xs">
                              {employeeSummaryTotals.totalNet > 0 ? (
                                <span
                                  className="inline-flex items-center gap-0.5 rounded border border-emerald-200 bg-emerald-100/70 px-1.5 py-0.5 text-xs font-bold tabular-nums text-emerald-800"
                                  title={employeeSummaryTotals.totalDeductedInPrevMonth > 0 ? `Advance ₹${employeeSummaryTotals.effectiveTotalAdvance.toLocaleString('en-IN')} (minus ₹${employeeSummaryTotals.totalDeductedInPrevMonth.toLocaleString('en-IN')} in ${employeeSummaryTotals.prevMonthName}) - Expense ₹${employeeSummaryTotals.totalExpense.toLocaleString('en-IN')}` : undefined}
                                >
                                  +{formatINR(employeeSummaryTotals.totalNet)}
                                </span>
                              ) : employeeSummaryTotals.totalNet < 0 ? (
                                <span
                                  className="inline-flex items-center gap-0.5 rounded border border-rose-200 bg-rose-100/70 px-1.5 py-0.5 text-xs font-bold tabular-nums text-rose-800"
                                  title={employeeSummaryTotals.totalDeductedInPrevMonth > 0 ? `Expense ₹${employeeSummaryTotals.totalExpense.toLocaleString('en-IN')} - Advance ₹${employeeSummaryTotals.effectiveTotalAdvance.toLocaleString('en-IN')} (minus ₹${employeeSummaryTotals.totalDeductedInPrevMonth.toLocaleString('en-IN')} in ${employeeSummaryTotals.prevMonthName})` : undefined}
                                >
                                  -{formatINR(Math.abs(employeeSummaryTotals.totalNet))}
                                </span>
                              ) : (
                                <span className="text-slate-600 font-bold">₹0.00</span>
                              )}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {filteredEmployeeRows.length > employeeBalancesLimit && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2 flex items-center justify-between text-xs text-slate-500 font-body">
                      <span>Showing {Math.min(employeeBalancesLimit, filteredEmployeeRows.length)} of {filteredEmployeeRows.length} employees</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEmployeeBalancesLimit((prev) => prev + 25)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-600 bg-white border border-slate-200 rounded-md hover:bg-blue-50 transition-colors shadow-2xs"
                        >
                          Load +25 more
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmployeeBalancesLimit(filteredEmployeeRows.length)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors shadow-2xs"
                        >
                          Show all
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-body">
                    <span className="flex items-center gap-1">
                      <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
                      Green: More advance than expense
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="inline-block w-2 h-2 rounded-full bg-rose-500" />
                      Red: More expense than advance
                    </span>
                  </div>
                </div>

                {/* Right Side: Notion-inspired Table (Advances Breakdown for Selected Employee & Category Breakdown) */}
                <div className="overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-sm flex flex-col">
                  {/* Notion-style Header with Tabs and Search */}
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 px-5 py-3.5 bg-slate-50/40">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex h-8 p-0.5 rounded-lg border border-slate-200 bg-slate-100/90 items-center">
                        <button
                          type="button"
                          onClick={() => {
                            setCashSummaryRightView('advances')
                            setCashSummaryRightSearch('')
                          }}
                          className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-all font-body ${
                            cashSummaryRightView === 'advances'
                              ? 'bg-white text-emerald-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Advances Breakdown
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCashSummaryRightView('categories')
                            setCashSummaryRightSearch('')
                          }}
                          className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-all font-body ${
                            cashSummaryRightView === 'categories'
                              ? 'bg-white text-blue-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Expense Categories
                        </button>
                      </div>
                      <span className="px-1.5 py-0.5 text-[10px] font-medium tabular-nums rounded bg-slate-100 text-slate-600 border border-slate-200/60">
                        {cashSummaryRightView === 'advances'
                          ? `${selectedEmpAdvanceData?.vouchers?.length || 0} vouchers`
                          : filteredCategoriesBreakdownRows.length}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative w-40 sm:w-44">
                        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        <input
                          type="text"
                          value={cashSummaryRightSearch}
                          onChange={(e) => setCashSummaryRightSearch(e.target.value)}
                          placeholder={cashSummaryRightView === 'advances' ? 'Filter vouchers...' : 'Filter category...'}
                          className="w-full h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-200 rounded-md outline-none focus:border-blue-600 font-body placeholder:text-slate-400 text-slate-800"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right Content */}
                  <div className="max-h-[560px] overflow-y-auto overflow-x-auto slim-scrollbar flex-1">
                    {cashSummaryRightView === 'advances' ? (
                      isSwitchingSummaryEmp ? (
                        /* Smooth Tweenly Loader during employee change */
                        <div className="flex flex-col items-center justify-center py-20 px-4 min-h-[380px] text-center">
                          <Loader variant="dots" size={48} className="text-blue-600 mb-3" />
                          <p className="text-xs font-bold text-slate-800 font-heading">
                            Loading advance breakdown...
                          </p>
                          <p className="text-[11px] text-slate-400 font-body mt-1">
                            {activeSummaryEmployee ? activeSummaryEmployee.name : 'Switching employee'}
                          </p>
                        </div>
                      ) : !activeSummaryEmployee ? (
                        <div className="px-4 py-20 text-center text-xs font-normal text-slate-400">
                          <User size={32} className="mx-auto text-slate-300 mb-2 stroke-[1.5]" />
                          <p className="font-semibold text-slate-700 font-heading">No employee selected</p>
                          <p className="text-slate-400 mt-1 max-w-xs mx-auto">
                            Click on any employee from the Employee Summary table on the left to view their detailed advance breakdown.
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col">
                          {/* Selected Employee Header */}
                          <div className="border-b border-slate-200 bg-slate-50/70 px-3.5 py-2 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-full bg-blue-100 border border-blue-200 text-blue-700 flex items-center justify-center font-bold text-xs font-heading shadow-2xs shrink-0">
                                {activeSummaryEmployee.name ? activeSummaryEmployee.name.charAt(0).toUpperCase() : 'E'}
                              </div>
                              <h4 className="text-xs font-bold text-slate-900 font-heading">{activeSummaryEmployee.name}</h4>
                            </div>
                          </div>

                          {/* Detailed Voucher Table for Selected Employee - Subtle Excel-like Grid */}
                          {!selectedEmpAdvanceData || selectedEmpAdvanceData.vouchers.length === 0 ? (
                            <div className="px-4 py-16 text-center text-xs font-normal text-slate-400">
                              <Banknote size={36} className="mx-auto text-slate-300 mb-2 stroke-[1.5]" />
                              <p className="font-semibold text-slate-700 font-heading text-sm">No advances recorded</p>
                              <p className="text-slate-400 mt-1 max-w-xs mx-auto text-xs font-body">
                                No cash advances, salary advances, or transfers were issued to <span className="font-medium text-slate-600">{activeSummaryEmployee.name}</span> in this period.
                              </p>
                            </div>
                          ) : (
                            <table className="w-full border-separate border-spacing-0 text-left text-xs font-body">
                              <thead className="sticky top-0 z-10 shadow-2xs backdrop-blur-xs">
                                <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-700 font-heading bg-slate-100/95">
                                  <th className="px-3 py-2 border-r border-b border-slate-200 whitespace-nowrap">Date</th>
                                  <th className="px-3 py-2 border-r border-b border-slate-200">Type</th>
                                  <th className="px-3 py-2 border-r border-b border-slate-200">Given By</th>
                                  <th className="px-3 py-2 border-r border-b border-slate-200">Ref / Remarks</th>
                                  <th className="px-3 py-2 text-right border-b border-slate-200">Amount</th>
                                </tr>
                              </thead>
                              <tbody className="text-xs">
                                {filteredSelectedEmpVouchers.length === 0 ? (
                                  <tr>
                                    <td colSpan={5} className="px-4 py-10 text-center text-xs font-normal text-slate-400 border-b border-slate-200/60">
                                      {cashSummaryRightSearch ? 'No vouchers matching search query.' : 'No vouchers found.'}
                                    </td>
                                  </tr>
                                ) : (
                                  filteredSelectedEmpVouchers.map((v, vIdx) => {
                                    const isTransfer = v.isTransfer || String(v.category || '').toLowerCase().includes('given to others') || String(v.category || '').toLowerCase().includes('transfer')
                                    const isSalary = String(v.category || '').toLowerCase().includes('salary')

                                    return (
                                      <tr key={v.id || vIdx} className="hover:bg-blue-50/30 even:bg-slate-50/35 transition-colors group">
                                        <td className="px-3 py-1.5 border-r border-b border-slate-200/60 font-medium tabular-nums text-slate-800 whitespace-nowrap">
                                          {formatShortReportDate(v.date)}
                                        </td>
                                        <td className="px-2.5 py-1.5 border-r border-b border-slate-200/60 whitespace-nowrap">
                                          {isSalary ? (
                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/60 font-body">
                                              Salary Advance
                                            </span>
                                          ) : isTransfer ? (
                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/60 font-body" title="Transfer / Given to Others">
                                              Transfer
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60 font-body">
                                              Cash Advance
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-2.5 py-1.5 border-r border-b border-slate-200/60 text-slate-600 whitespace-nowrap text-xs font-body">
                                          {v.givenBy ? (
                                            <span className="font-medium text-slate-700">{v.givenBy}</span>
                                          ) : (
                                            <span className="text-slate-300 font-normal">—</span>
                                          )}
                                        </td>
                                        <td className="px-2.5 py-1.5 border-r border-b border-slate-200/60 text-slate-500 max-w-[170px] truncate text-xs font-body" title={v.reason || (v.transactionNo ? `#${v.transactionNo}` : '')}>
                                          {v.reason ? (
                                            <span>{v.reason}</span>
                                          ) : v.transactionNo ? (
                                            <span className="text-[11px] text-slate-400 font-body">#{v.transactionNo}</span>
                                          ) : (
                                            <span className="text-slate-300 font-normal">—</span>
                                          )}
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-bold tabular-nums text-slate-900 whitespace-nowrap border-b border-slate-200/60">
                                          {formatINR(v.amount)}
                                        </td>
                                      </tr>
                                    )
                                  })
                                )}
                              </tbody>
                              <tfoot className="bg-slate-100/95 border-t-2 border-slate-300 font-bold text-xs sticky bottom-0 z-10 backdrop-blur-xs shadow-2xs">
                                <tr>
                                  <td colSpan={4} className="px-3 py-2 border-r border-slate-200 text-slate-800 font-heading text-[11px]">
                                    Total ({filteredSelectedEmpVouchers.length} voucher{filteredSelectedEmpVouchers.length === 1 ? '' : 's'})
                                  </td>
                                  <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-700 font-heading text-xs">
                                    {formatINR(filteredSelectedEmpVouchers.reduce((sum, v) => sum + (Number(v.amount) || 0), 0))}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          )}
                        </div>
                      )
                    ) : (
                      /* Category Breakdown Table - Subtle Excel-like Grid */
                      <table className="w-full border-separate border-spacing-0 text-left text-xs font-body">
                        <thead className="sticky top-0 z-10 shadow-2xs backdrop-blur-xs">
                          <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-700 font-heading bg-slate-100/95">
                            <th className="px-3 py-2 border-r border-b border-slate-200">Category</th>
                            <th className="px-3 py-2 text-right border-r border-b border-slate-200"># Vouchers</th>
                            <th className="px-3 py-2 text-right border-r border-b border-slate-200">Expense</th>
                            <th className="px-3 py-2 text-right border-r border-b border-slate-200">Paid</th>
                            <th className="px-3 py-2 text-right border-b border-slate-200">Pending</th>
                          </tr>
                        </thead>
                        <tbody className="text-xs">
                          {filteredCategoriesBreakdownRows.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-10 text-center text-xs font-normal text-slate-400 border-b border-slate-200/60">
                                {cashSummaryRightSearch ? 'No matching category found.' : `No expense vouchers for this ${summaryPeriodMode === 'range' ? 'period' : 'month'}.`}
                              </td>
                            </tr>
                          ) : (
                            filteredCategoriesBreakdownRows.slice(0, categoriesTableLimit).map((category) => (
                              <tr key={category.category} className="hover:bg-blue-50/30 even:bg-slate-50/35 transition-colors">
                                <td className="px-3 py-1.5 border-r border-b border-slate-200/60 font-medium text-slate-800 text-xs">{category.category}</td>
                                <td className="px-3 py-1.5 text-right font-medium tabular-nums text-slate-600 border-r border-b border-slate-200/60">{category.count}</td>
                                <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-rose-700 border-r border-b border-slate-200/60">{formatINR(category.amount)}</td>
                                <td className="px-3 py-1.5 text-right font-normal tabular-nums text-slate-700 border-r border-b border-slate-200/60">{formatINR(category.paid)}</td>
                                <td className="px-3 py-1.5 text-right font-normal tabular-nums text-amber-700 border-b border-slate-200/60">{formatINR(category.outstanding)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        {monthlyStatement.categoryRows.length > 0 && (
                          <tfoot className="bg-slate-100/95 border-t-2 border-slate-300 font-bold text-xs sticky bottom-0 z-10 backdrop-blur-xs shadow-2xs">
                            <tr>
                              <td className="px-3 py-2 border-r border-slate-200 text-slate-800 font-heading text-[11px]">Total ({monthlyStatement.categoryRows.length})</td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-700 border-r border-slate-200 text-xs">{monthlyStatement.categoryRows.reduce((s, c) => s + c.count, 0)}</td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums text-rose-700 border-r border-slate-200 text-xs">{formatINR(monthlyStatement.expenseTotal)}</td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-700 border-r border-slate-200 text-xs">{formatINR(monthlyStatement.paidTotal)}</td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums text-amber-700 text-xs">{formatINR(monthlyStatement.outstandingTotal)}</td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    )}
                  </div>

                  {cashSummaryRightView === 'categories' && filteredCategoriesBreakdownRows.length > categoriesTableLimit && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2 flex items-center justify-between text-xs text-slate-500 font-body">
                      <span>Showing {Math.min(categoriesTableLimit, filteredCategoriesBreakdownRows.length)} of {filteredCategoriesBreakdownRows.length} categories</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCategoriesTableLimit((prev) => prev + 25)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-600 bg-white border border-slate-200 rounded-md hover:bg-blue-50 transition-colors shadow-2xs"
                        >
                          Load +25 more
                        </button>
                        <button
                          type="button"
                          onClick={() => setCategoriesTableLimit(filteredCategoriesBreakdownRows.length)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors shadow-2xs"
                        >
                          Show all
                        </button>
                      </div>
                    </div>
                  )}

                </div>
              </div>

              {/* Chart Section - Moved Down as requested */}
              <div className="overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-sm flex flex-col">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 px-5 py-4 bg-slate-50/40">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 font-body">Visual Analytics</p>
                    <h3 className="mt-1 text-sm font-semibold text-slate-900 font-heading">
                      {cashSummaryChartMode === 'expense_categories'
                        ? 'Expense Category Breakdown'
                        : cashSummaryChartMode === 'advance_types'
                        ? 'Advances by Type'
                        : 'Advances Received by Employees'}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 font-body">
                      {cashSummaryChartMode === 'expense_categories'
                        ? `Effective expense amount by category for ${periodDisplayLabel}`
                        : `Cash advances, salary advances, and given-to-others received during ${periodDisplayLabel}`}
                    </p>
                  </div>

                  <div className="inline-flex h-9 p-0.5 rounded-lg border border-slate-200 bg-slate-100/90 items-center self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setCashSummaryChartMode('employee_advances')}
                      className={`h-7.5 px-3 rounded-md text-xs font-semibold transition-all font-body ${
                        cashSummaryChartMode === 'employee_advances'
                          ? 'bg-white text-emerald-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      By Employee
                    </button>
                    <button
                      type="button"
                      onClick={() => setCashSummaryChartMode('advance_types')}
                      className={`h-7.5 px-3 rounded-md text-xs font-semibold transition-all font-body ${
                        cashSummaryChartMode === 'advance_types'
                          ? 'bg-white text-emerald-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      By Advance Type
                    </button>
                    <button
                      type="button"
                      onClick={() => setCashSummaryChartMode('expense_categories')}
                      className={`h-7.5 px-3 rounded-md text-xs font-semibold transition-all font-body ${
                        cashSummaryChartMode === 'expense_categories'
                          ? 'bg-white text-rose-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Expenses
                    </button>
                  </div>
                </div>

                <div className="px-5 py-5 border-b border-slate-100">
                  {cashSummaryChartMode === 'employee_advances' ? (
                    advancesReceivedStatement.rows.length === 0 ? (
                      <div className="flex min-h-[220px] items-center justify-center text-center">
                        <p className="text-sm font-normal text-slate-400 font-body">No advances received during this {summaryPeriodMode === 'range' ? 'period' : 'month'}.</p>
                      </div>
                    ) : (
                      <Chart
                        definition={advanceEmployeeChart}
                        height={260}
                        initialWidth={720}
                        ariaLabel={`Advances received by employee for ${periodDisplayLabel}`}
                        ariaDescription="Bar chart showing advances received per employee including cash advance, salary advance, and given to others."
                        className="w-full"
                        renderTooltipBody={({ points, defaultBody }) => {
                          const item = points[0]?.datum
                          if (!item) return defaultBody
                          return (
                            <div className="min-w-[200px] rounded-lg border border-slate-200 bg-white px-3.5 py-3 shadow-xl font-body">
                              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Employee Advances</p>
                              <p className="mt-1 text-sm font-semibold text-slate-900 font-heading">{item.name}</p>
                              <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2 text-xs">
                                <div className="flex items-center justify-between text-slate-600">
                                  <span>Cash Advance:</span>
                                  <span className="font-semibold tabular-nums text-slate-800">{formatINR(item.cash || 0)}</span>
                                </div>
                                <div className="flex items-center justify-between text-slate-600">
                                  <span>Salary Advance:</span>
                                  <span className="font-semibold tabular-nums text-blue-700">{formatINR(item.salary || 0)}</span>
                                </div>
                                <div className="flex items-center justify-between text-slate-600">
                                  <span>Given to Others:</span>
                                  <span className="font-semibold tabular-nums text-purple-700">{formatINR(item.gto || 0)}</span>
                                </div>
                                {item.other > 0 && (
                                  <div className="flex items-center justify-between text-slate-600">
                                    <span>Other Advances:</span>
                                    <span className="font-semibold tabular-nums text-amber-700">{formatINR(item.other || 0)}</span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between border-t border-slate-100 pt-2 font-bold">
                                  <span className="text-slate-800">Total Advance:</span>
                                  <span className="font-bold tabular-nums text-emerald-700">{formatINR(item.amount || 0)}</span>
                                </div>
                              </div>
                            </div>
                          )
                        }}
                      />
                    )
                  ) : cashSummaryChartMode === 'advance_types' ? (
                    advanceTypeBreakdown.length === 0 ? (
                      <div className="flex min-h-[220px] items-center justify-center text-center">
                        <p className="text-sm font-normal text-slate-400 font-body">No advance categories available for this {summaryPeriodMode === 'range' ? 'period' : 'month'}.</p>
                      </div>
                    ) : (
                      <Chart
                        definition={advanceTypeChart}
                        height={260}
                        initialWidth={720}
                        ariaLabel={`Advances by category for ${periodDisplayLabel}`}
                        ariaDescription="Bar chart showing total advances by advance type."
                        className="w-full"
                        renderTooltipBody={({ points, defaultBody }) => {
                          const item = points[0]?.datum
                          if (!item) return defaultBody
                          return (
                            <div className="min-w-[180px] rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 shadow-xl font-body">
                              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Advance Type</p>
                              <p className="mt-1 text-sm font-semibold text-slate-900">{item.type}</p>
                              <div className="mt-2 flex items-baseline justify-between border-t border-slate-100 pt-2">
                                <span className="text-xs text-slate-500 font-body">Amount:</span>
                                <span className="text-sm font-bold tabular-nums text-emerald-700">{formatINR(item.amount)}</span>
                              </div>
                            </div>
                          )
                        }}
                      />
                    )
                  ) : (
                    monthlyStatement.categoryRows.length === 0 ? (
                      <div className="flex min-h-[220px] items-center justify-center text-center">
                        <p className="text-sm font-normal text-slate-400 font-body">No category expenses are available to chart for this {summaryPeriodMode === 'range' ? 'period' : 'month'}.</p>
                      </div>
                    ) : (
                      <Chart
                        definition={expenseCategoryChart}
                        height={260}
                        initialWidth={720}
                        ariaLabel={`Expense amount by category for ${periodDisplayLabel}`}
                        ariaDescription="Bar chart showing the effective expense amount recorded for each expense category in the selected statement period."
                        className="w-full"
                        renderTooltipBody={({ points, defaultBody }) => {
                          const category = points[0]?.datum
                          if (!category) return defaultBody
                          return (
                            <div className="min-w-[176px] rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg font-body">
                              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Expense category</p>
                              <p className="mt-1 text-sm font-semibold text-slate-900">{category.category}</p>
                              <div className="mt-2 flex items-end justify-between gap-4 border-t border-slate-100 pt-2">
                                <span className="text-[11px] font-normal text-slate-500">{category.vouchers} voucher{category.vouchers === 1 ? '' : 's'}</span>
                                <span className="text-sm font-semibold tabular-nums text-rose-700">{formatINR(category.amount)}</span>
                              </div>
                            </div>
                          )
                        }}
                      />
                    )
                  )}
                </div>

                {/* KPI Pill Summary Bar */}
                <div className="bg-slate-50/60 px-5 py-3 flex flex-wrap items-center gap-3 text-xs font-body border-t border-slate-100">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200/70 text-emerald-800 font-medium">
                    <span>Total Advances:</span>
                    <span className="font-bold tabular-nums">{formatINR(advancesReceivedStatement.totals.totalAdvance)}</span>
                    <span className="text-[11px] text-emerald-600">({advancesReceivedStatement.totals.count} vouchers)</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
                    <span>Cash:</span>
                    <span className="font-semibold tabular-nums text-emerald-700">{formatINR(advancesReceivedStatement.totals.cashAdvance)}</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
                    <span>Salary:</span>
                    <span className="font-semibold tabular-nums text-blue-700">{formatINR(advancesReceivedStatement.totals.salaryAdvance)}</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
                    <span>Given to Others:</span>
                    <span className="font-semibold tabular-nums text-purple-700">{formatINR(advancesReceivedStatement.totals.gtoAdvance)}</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200/60 text-rose-800 ml-auto font-medium">
                    <span>Total Expenses:</span>
                    <span className="font-bold tabular-nums">{formatINR(monthlyStatement.expenseTotal)}</span>
                  </div>
                </div>
              </div>

              {/* Bottom: Voucher Register (Notion-inspired Transaction Detail Table) */}
              <div className="overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-sm flex flex-col">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 px-5 py-3.5 bg-slate-50/40">
                  <div className="flex items-center gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 font-heading">Voucher Register</h3>
                      <p className="text-[11px] text-slate-500 font-body">
                        {monthlyStatement.periodRows.length} record{monthlyStatement.periodRows.length === 1 ? '' : 's'} in {summaryPeriodMode === 'range' ? 'selected period' : 'statement month'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative w-48 sm:w-56">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={voucherRegisterSearch}
                        onChange={(e) => setVoucherRegisterSearch(e.target.value)}
                        placeholder="Search particulars, employee, voucher..."
                        className="w-full h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-200 rounded-md outline-none focus:border-blue-600 font-body placeholder:text-slate-400 text-slate-800"
                      />
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] border-collapse text-left text-xs font-body">
                    <thead className="bg-slate-100/90 sticky top-0 z-10 shadow-2xs backdrop-blur-xs border-b border-slate-200">
                      <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-600 font-heading">
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Voucher no.</th>
                        <th className="px-4 py-3">Particulars</th>
                        <th className="px-4 py-3">Employee</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3 text-right">Debit / Expense</th>
                        <th className="px-4 py-3 text-right">Advance</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredVoucherRegisterRows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-12 text-center text-xs font-normal text-slate-400">
                            {voucherRegisterSearch ? 'No matching records found.' : `No advance or expense records for this ${summaryPeriodMode === 'range' ? 'period' : 'month'}.`}
                          </td>
                        </tr>
                      ) : (
                        filteredVoucherRegisterRows.slice(0, voucherRegisterLimit).map((entry) => (
                          <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="whitespace-nowrap px-4 py-2.5 font-medium tabular-nums text-slate-600">
                              {formatDeletedRecordDate(entry.date)}
                            </td>
                            <td className="px-4 py-2.5 tabular-nums text-[11px] font-medium text-slate-500">
                              {entry.transactionNo || '—'}
                            </td>
                            <td className="px-4 py-2.5">
                              <p className="font-semibold text-slate-800">{entry.category || 'Uncategorised'}</p>
                              {entry.reason && <p className="mt-0.5 max-w-[260px] truncate text-[11px] font-normal text-slate-400">{entry.reason}</p>}
                            </td>
                            <td className="px-4 py-2.5 font-normal text-slate-700">
                              {entry.statementEmployeeName}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                entry.accountingType === 'Expense' ? 'bg-rose-50 text-rose-700 border border-rose-200/50' : 'bg-emerald-50 text-emerald-700 border border-emerald-200/50'
                              }`}>
                                {entry.accountingType}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium tabular-nums text-rose-700">
                              {entry.accountingType === 'Expense' ? formatINR(entry.statementAmount) : <span className="text-slate-300 font-normal">—</span>}
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium tabular-nums text-emerald-700">
                              {entry.accountingType === 'Advance' ? (
                                <div>
                                  <div>{formatINR(entry.statementAmount)}</div>
                                  {entry.deductionMonth && String(entry.deductionMonth).trim() < statementCutoffMonth && (
                                    <span
                                      className="inline-block mt-0.5 text-[10px] font-normal text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-body whitespace-nowrap"
                                      title={`Deducted in ${formatMonthLabel(entry.deductionMonth)} salary`}
                                    >
                                      Deducted in {formatMonthLabel(entry.deductionMonth)}
                                    </span>
                                  )}
                                </div>
                              ) : <span className="text-slate-300 font-normal">—</span>}
                            </td>
                            <td className="px-4 py-2.5 text-[11px] font-normal text-slate-600">
                              <span className="inline-flex items-center gap-1">
                                <span className={`w-1.5 h-1.5 rounded-full ${entry.status === 'Approved' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                                {entry.status || 'Pending'} · {entry.paymentStatus || 'Unpaid'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {filteredVoucherRegisterRows.length > voucherRegisterLimit && (
                  <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 flex items-center justify-between text-xs text-slate-500 font-body">
                    <span>Showing {Math.min(voucherRegisterLimit, filteredVoucherRegisterRows.length)} of {filteredVoucherRegisterRows.length} vouchers</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVoucherRegisterLimit((prev) => prev + 30)}
                        className="px-3 py-1 text-xs font-medium text-blue-600 bg-white border border-slate-200 rounded-md hover:bg-blue-50 transition-colors shadow-2xs"
                      >
                        Load +30 more
                      </button>
                      <button
                        type="button"
                        onClick={() => setVoucherRegisterLimit(filteredVoucherRegisterRows.length)}
                        className="px-3 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors shadow-2xs"
                      >
                        Show all ({filteredVoucherRegisterRows.length})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Approval Side Drawer - 30% width, minimalist */}
      {approvalDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop */}
          <div 
            className="absolute inset-0 bg-black/20 transition-opacity"
            onClick={closeApprovalDrawer}
          />
          
          {/* Drawer Panel - 30% width */}
          <div className="relative w-[30%] min-w-[320px] max-w-[450px] bg-white shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 bg-gray-50">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-gray-800">Just Submitted</h2>
                <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 text-[10px] font-semibold rounded">
                  {submittedItems.length}
                </span>
              </div>
              <button
                onClick={closeApprovalDrawer}
                className="p-1 hover:bg-gray-200 rounded transition-colors"
              >
                <X size={16} className="text-gray-500" />
              </button>
            </div>
            
            {/* Bulk Actions Bar */}
            <div className="px-3 py-2 border-b border-gray-200 bg-gray-50/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedForApproval.length === submittedItems.length && submittedItems.length > 0}
                  onChange={toggleSelectAll}
                  className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-[11px] text-gray-600">
                  {selectedForApproval.length > 0 ? `${selectedForApproval.length} selected` : 'Select all'}
                </span>
              </div>
              {selectedForApproval.length > 0 && (
                <div className="flex items-center gap-1">
                  {(isHR || isAdmin) && (
                    <select
                      onChange={(e) => {
                        if (e.target.value) {
                          bulkApprove('hr', e.target.value)
                          e.target.value = ''
                        }
                      }}
                      disabled={bulkProcessing}
                      className="px-2 py-1 bg-sky-600 text-white text-[10px] font-medium rounded hover:bg-sky-700 transition-colors disabled:opacity-50 cursor-pointer"
                      value=""
                    >
                      <option value="">HR Actions ({selectedForApproval.length})</option>
                      <option value="approve">✓ Approve All</option>
                      <option value="reject">✗ Reject All</option>
                      <option value="hold">⏸ Hold All</option>
                    </select>
                  )}
                  {(isMD || isAdmin) && (
                    <select
                      onChange={(e) => {
                        if (e.target.value) {
                          bulkApprove('md', e.target.value)
                          e.target.value = ''
                        }
                      }}
                      disabled={bulkProcessing}
                      className="px-2 py-1 bg-violet-600 text-white text-[10px] font-medium rounded hover:bg-violet-700 transition-colors disabled:opacity-50 cursor-pointer"
                      value=""
                    >
                      <option value="">MD Actions ({selectedForApproval.length})</option>
                      <option value="approve">✓ Approve All</option>
                      <option value="reject">✗ Reject All</option>
                      <option value="hold">⏸ Hold All</option>
                    </select>
                  )}
                </div>
              )}
            </div>
            
            {/* Drawer Content - Minimalist Table */}
            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead className="bg-gray-100 sticky top-0">
                  <tr className="border-b border-gray-200">
                    <th className="px-1 py-1.5 text-center font-semibold text-gray-600 w-8"></th>
                    <th className="px-2 py-1.5 text-left font-semibold text-gray-600">Date</th>
                    <th className="px-2 py-1.5 text-left font-semibold text-gray-600">Employee</th>
                    <th className="px-2 py-1.5 text-left font-semibold text-gray-600">Category</th>
                    <th className="px-2 py-1.5 text-right font-semibold text-gray-600">Amount</th>
                    <th className="px-1 py-1.5 text-center font-semibold text-gray-600 w-16">HR</th>
                    <th className="px-1 py-1.5 text-center font-semibold text-gray-600 w-16">MD</th>
                  </tr>
                </thead>
                <tbody>
                  {submittedItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-gray-400 text-[11px]">
                        No items submitted
                      </td>
                    </tr>
                  ) : (
                    submittedItems.map((item, idx) => (
                      <tr 
                        key={item.id || idx} 
                        className={`border-b border-gray-100 ${item._approved ? 'bg-green-50/50' : selectedForApproval.includes(item.transactionNo) ? 'bg-blue-50/50' : 'hover:bg-gray-50'}`}
                      >
                        <td className="px-1 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedForApproval.includes(item.transactionNo)}
                            onChange={() => toggleItemSelection(item.transactionNo)}
                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                          />
                        </td>
                        <td className="px-2 py-1.5 font-medium tabular-nums text-[10px] text-gray-600 whitespace-nowrap">
                          {new Date(item.date).toLocaleDateString('en-GB', { 
                            day: '2-digit', 
                            month: 'short' 
                          })}
                        </td>
                        <td className="px-2 py-1.5 font-medium text-gray-800 truncate max-w-[80px]">
                          {item.employeeName}
                        </td>
                        <td className="px-2 py-1.5 text-gray-600 truncate max-w-[80px]">
                          {item.category}
                        </td>
                        <td className="px-2 py-1.5 text-right font-semibold text-indigo-600 tabular-nums">
                          ₹{Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 0 })}
                        </td>
                        <td className="px-1 py-1.5 text-center">
                          {item.hrApproval === 'Approved' ? (
                            <span className="text-green-600 font-bold text-[12px]">✓</span>
                          ) : item.hrApproval === 'Rejected' ? (
                            <span className="text-red-600 font-bold text-[10px]">✗</span>
                          ) : item.hrApproval === 'Hold' ? (
                            <span className="text-amber-600 font-bold text-[10px]">⏸</span>
                          ) : (isHR || isAdmin) ? (
                            <select
                              onChange={(e) => {
                                if (e.target.value) {
                                  approveFromDrawer(item.transactionNo || item.id, 'hr', e.target.value)
                                  e.target.value = ''
                                }
                              }}
                              className="w-full px-1 py-0.5 bg-sky-600 text-white text-[9px] rounded hover:bg-sky-700 transition-colors cursor-pointer border-0 outline-none"
                              value=""
                            >
                              <option value="">Action</option>
                              <option value="approve">✓ Approve</option>
                              <option value="reject">✗ Reject</option>
                              <option value="hold">⏸ Hold</option>
                            </select>
                          ) : (
                            <span className="text-gray-400 text-[9px]">Pending</span>
                          )}
                        </td>
                        <td className="px-1 py-1.5 text-center">
                          {item.mdApproval === 'Approved' ? (
                            <span className="text-green-600 font-bold text-[12px]">✓</span>
                          ) : item.mdApproval === 'Rejected' ? (
                            <span className="text-red-600 font-bold text-[10px]">✗</span>
                          ) : item.mdApproval === 'Hold' ? (
                            <span className="text-amber-600 font-bold text-[10px]">⏸</span>
                          ) : (isMD || isAdmin) ? (
                            <select
                              onChange={(e) => {
                                if (e.target.value) {
                                  approveFromDrawer(item.transactionNo || item.id, 'md', e.target.value)
                                  e.target.value = ''
                                }
                              }}
                              className="w-full px-1 py-0.5 bg-violet-600 text-white text-[9px] rounded hover:bg-violet-700 transition-colors cursor-pointer border-0 outline-none"
                              value=""
                            >
                              <option value="">Action</option>
                              <option value="approve">✓ Approve</option>
                              <option value="reject">✗ Reject</option>
                              <option value="hold">⏸ Hold</option>
                            </select>
                          ) : (
                            <span className="text-gray-400 text-[9px]">Pending</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            
            {/* Drawer Footer */}
            <div className="px-3 py-2 border-t border-gray-200 bg-gray-50 flex justify-between items-center">
              <span className="text-[10px] text-gray-500">
                {submittedItems.filter(i => i._approved).length} of {submittedItems.length} approved
              </span>
              <button
                onClick={() => {
                  closeApprovalDrawer()
                  setActiveModule('Reports')
                }}
                className="px-3 py-1 bg-gray-800 text-white text-[11px] rounded hover:bg-gray-900 transition-colors"
              >
                View Reports
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Smooth Animated Success Modal Overlay */}
      {successModal.open && createPortal(
        <div 
          className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/30 animate-in fade-in duration-300"
          onClick={() => setSuccessModal({ open: false, title: '', message: '' })}
        >
          <div 
            className="bg-white text-slate-900 rounded-2xl p-7 shadow-2xl border border-slate-100 flex flex-col items-center justify-center text-center max-w-xs sm:max-w-sm w-full animate-in zoom-in-95 duration-300 transform transition-all"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Animated Green Circle with Checkmark Tick */}
            <div className="w-16 h-16 rounded-full bg-emerald-50 border-2 border-emerald-300 flex items-center justify-center text-emerald-600 mb-4 shadow-sm relative">
              <span className="absolute inset-0 rounded-full bg-emerald-400/20 animate-ping" />
              <Check size={36} className="stroke-[3] relative z-10 text-emerald-600" />
            </div>

            {/* Title: e.g. Expense Submitted */}
            <h3 className="text-lg font-extrabold text-slate-900 tracking-tight mb-1 font-heading">
              {successModal.title}
            </h3>

            {/* Message */}
            <p className="text-xs font-medium text-slate-500 mb-5 font-body">
              {successModal.message || 'Your submission has been recorded successfully.'}
            </p>

            {/* Done Button */}
            <button
              type="button"
              onClick={() => setSuccessModal({ open: false, title: '', message: '' })}
              className="w-full py-2.5 px-4 bg-emerald-600/75 hover:bg-emerald-600/90 active:scale-[0.98] text-white rounded-xl text-xs font-bold font-heading transition-all shadow-md shadow-emerald-200/50 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
