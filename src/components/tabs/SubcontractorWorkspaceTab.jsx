import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { collection, doc, getDoc, onSnapshot, orderBy, query } from 'firebase/firestore'
import { format, parseISO } from 'date-fns'
import { db } from '../../lib/firebase'
import { useAuth } from '../../hooks/useAuth'
import { useSubcontractors } from '../../hooks/useSubcontractors'
import { useSubcontractorLogs } from '../../hooks/useSubcontractorLogs'
import { useSubcontractorBills } from '../../hooks/useSubcontractorBills'
import {
  getAccountingEntryType,
  isSubcontractorCategory,
  effectiveAmount,
  resolveReportEntryDetails
} from '../../lib/advanceExpenseCategories'
import { useEmployees } from '../../hooks/useEmployees'
import { formatINR } from '../../lib/salaryUtils'
import Modal from '../ui/Modal'
import Spinner from '../ui/Spinner'
import {
  HardHat,
  Plus,
  ChevronLeft,
  ChevronRight,
  Search,
  Receipt,
  Wallet,
  CreditCard,
  TrendingUp,
  Edit2,
  Trash2,
  CheckCircle2,
  Utensils,
  Fuel,
  AlertCircle
} from 'lucide-react'

const BILL_CATEGORIES = [
  'Sub-Contractor Bill',
  'Work Contract',
  'Labour Charges',
  'Maintenance & Service',
  'Material & Site Work',
  'Sub-Contractor Expense'
]

function getCurrentMonthStr() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function getTodayIsoDate() {
  return new Date().toISOString().split('T')[0]
}

function formatMonthTitle(monthStr) {
  if (!monthStr) return ''
  try {
    const [y, m] = monthStr.split('-').map(Number)
    return format(new Date(y, m - 1, 1), 'MMMM yyyy')
  } catch {
    return monthStr
  }
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return '—'
  try {
    const parsed = parseISO(String(dateStr).slice(0, 10))
    if (!isNaN(parsed.getTime())) return format(parsed, 'dd MMM yyyy')
  } catch {
    // fallback
  }
  return String(dateStr)
}

function resolveContractorNameForTx(entry, allSubNamesSet) {
  const rawRecipient = String(
    entry.subcontractorName ||
    entry.paidToCustomName ||
    entry.paidToName ||
    entry.transferredToName ||
    ''
  ).trim()
  if (rawRecipient) return rawRecipient
  const bracket = String(entry.category || '').match(/\[(.*?)\]/)
  if (bracket && bracket[1]?.trim()) return bracket[1].trim()
  const empName = String(entry.employeeName || '').trim()
  if (empName && allSubNamesSet.has(empName.toLowerCase())) return empName
  if (
    isSubcontractorCategory(entry.category) &&
    (entry.paymentSource === 'company_account' || entry.isCompanyAccountAdvance || entry.paidFromAccount) &&
    empName &&
    empName.toLowerCase() !== 'unknown'
  ) {
    return empName
  }
  return ''
}

export default function SubcontractorWorkspaceTab() {
  const { user } = useAuth()
  const { employees } = useEmployees(user?.orgId)
  const {
    subcontractors,
    activeSubcontractors,
    subcontractorNames,
    legacyOrgNames
  } = useSubcontractors(user?.orgId, user)
  const { logs, loading: logsLoading } = useSubcontractorLogs(user?.orgId, user)
  const { bills, loading: billsLoading, addBill, updateBill, deleteBill } = useSubcontractorBills(user?.orgId, user)

  const [advExpEntries, setAdvExpEntries] = useState([])
  const [siteOptions, setSiteOptions] = useState([])
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthStr)
  const [activeMonthlyTab, setActiveMonthlyTab] = useState('expense') // 'expense' | 'advance' | 'bills' | 'payments'
  const [selectedContractorFilter, setSelectedContractorFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')

  // Add / Edit Bill or Expense Modal State
  const [isBillModalOpen, setIsBillModalOpen] = useState(false)
  const [editingBill, setEditingBill] = useState(null)
  const [billForm, setBillForm] = useState({
    entryKind: 'bill',
    subcontractorId: '',
    subcontractorName: '',
    billNo: '',
    date: getTodayIsoDate(),
    siteName: '',
    category: 'Sub-Contractor Bill',
    baseAmount: '',
    gstAmount: '',
    description: '',
    remarks: '',
    status: 'Pending',
    paymentMode: ''
  })
  const [billError, setBillError] = useState('')
  const [billSubmitting, setBillSubmitting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const isAdmin = user?.role?.toLowerCase() === 'admin'
  const canModifyRecord = (record) => {
    if (!user || !record) return false
    if (isAdmin) return true
    return (
      record.createdById === user.uid ||
      record.createdBy === user.name ||
      record.createdBy === user.email
    )
  }

  // Subscribe to advances_expenses for monthly Subcontractor Advances & Payments tabs
  useEffect(() => {
    if (!user?.orgId) {
      setAdvExpEntries([])
      return
    }
    const colRef = collection(db, 'organisations', user.orgId, 'advances_expenses')
    const q = query(colRef, orderBy('date', 'desc'))
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((r) => !r.deletedAt)
        setAdvExpEntries(rows)
      },
      (err) => console.error('Error loading advances_expenses for subcontractor ledger:', err)
    )
    return () => unsub()
  }, [user?.orgId])

  // Load site options from org settings
  useEffect(() => {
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

  const stepMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number)
    const d = new Date(y, m - 1 + delta, 1)
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  // Historical subcontractor names found in old Advance/Expense entries
  const historicalAdvExpNames = useMemo(() => {
    const baseSet = new Set()
    subcontractors.forEach((s) => s.name?.trim() && baseSet.add(s.name.trim().toLowerCase()))
    legacyOrgNames.forEach((n) => n && baseSet.add(n.toLowerCase()))
    const names = []
    const seen = new Set()
    advExpEntries.forEach((e) => {
      if (!isSubcontractorCategory(e.category) && !e.subcontractorName) return
      const resolved = resolveContractorNameForTx(e, baseSet)
      if (resolved && !seen.has(resolved.toLowerCase())) {
        seen.add(resolved.toLowerCase())
        names.push(resolved)
      }
    })
    return names
  }, [advExpEntries, subcontractors, legacyOrgNames])

  // Combined set of known subcontractor names (profiles + legacy + historical bills/logs/adv-exp)
  const knownContractorNameSet = useMemo(() => {
    const set = new Set()
    subcontractors.forEach((s) => s.name?.trim() && set.add(s.name.trim().toLowerCase()))
    legacyOrgNames.forEach((n) => n && set.add(n.toLowerCase()))
    historicalAdvExpNames.forEach((n) => n && set.add(n.toLowerCase()))
    bills.forEach((b) => b.subcontractorName?.trim() && set.add(b.subcontractorName.trim().toLowerCase()))
    logs.forEach((l) => l.subcontractorName?.trim() && set.add(l.subcontractorName.trim().toLowerCase()))
    return set
  }, [subcontractors, legacyOrgNames, historicalAdvExpNames, bills, logs])

  const filterDropdownContractors = useMemo(() => {
    const names = new Set()
    subcontractors.forEach((s) => s.name?.trim() && names.add(s.name.trim()))
    subcontractorNames.forEach((n) => n && names.add(n))
    historicalAdvExpNames.forEach((n) => n && names.add(n))
    bills.forEach((b) => b.subcontractorName?.trim() && names.add(b.subcontractorName.trim()))
    logs.forEach((l) => l.subcontractorName?.trim() && names.add(l.subcontractorName.trim()))
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [subcontractors, subcontractorNames, historicalAdvExpNames, bills, logs])

  // Options available inside Add/Edit Bill/Expense modal: active contractors + legacy active/historical names
  const modalContractorOptions = useMemo(() => {
    const inactiveNames = new Set(
      subcontractors
        .filter((s) => s.status === 'Inactive' && s.name?.trim())
        .map((s) => s.name.trim().toLowerCase())
    )
    const list = activeSubcontractors.map((s) => ({
      id: s.id,
      name: s.name.trim(),
      label: `${s.salutation ? `${s.salutation}. ` : ''}${s.name} (${s.contractorType === 'company' ? 'Company' : 'Individual'})`
    }))
    const seen = new Set(list.map((i) => i.name.toLowerCase()))
    ;[...subcontractorNames, ...historicalAdvExpNames].forEach((name) => {
      const lower = String(name || '').trim().toLowerCase()
      if (lower && !seen.has(lower) && !inactiveNames.has(lower)) {
        seen.add(lower)
        list.push({ id: '', name: name.trim(), label: `${name.trim()} (Saved)` })
      }
    })
    if (editingBill && editingBill.subcontractorName && !seen.has(editingBill.subcontractorName.toLowerCase())) {
      list.unshift({
        id: editingBill.subcontractorId || '',
        name: editingBill.subcontractorName,
        label: `${editingBill.subcontractorName} (Historical)`
      })
    }
    return list
  }, [activeSubcontractors, subcontractors, subcontractorNames, historicalAdvExpNames, editingBill])

  const matchesFilters = useCallback((contractorName, searchFields = []) => {
    if (selectedContractorFilter !== 'all') {
      if (String(contractorName || '').trim().toLowerCase() !== selectedContractorFilter.toLowerCase()) {
        return false
      }
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      return [contractorName, ...searchFields].some((f) => String(f || '').toLowerCase().includes(q))
    }
    return true
  }, [selectedContractorFilter, searchQuery])

  // 1. Monthly Expenses = Site Logs (with allowances) + Direct Expense entries in subcontractor_bills
  const monthlyExpenseRows = useMemo(() => {
    const logExpenseRows = logs
      .filter((l) => String(l.date || '').startsWith(selectedMonth))
      .filter((l) => matchesFilters(l.subcontractorName, [l.remarks, l.inTime, l.outTime]))
      .map((l) => {
        const food = Number(l.foodAllowanceAmount || 0)
        const petrol = Number(l.petrolAllowanceAmount || 0)
        const total = food + petrol
        return {
          id: `log_${l.id}`,
          sourceType: 'Site Log',
          date: l.date,
          subcontractorName: l.subcontractorName || '—',
          contractorType: l.contractorType || 'individual',
          manpowerCount: l.manpowerCount || 1,
          siteOrRemarks: l.remarks || '—',
          foodAllowance: Boolean(l.foodAllowance),
          foodAmount: food,
          petrolAllowance: Boolean(l.petrolAllowance),
          petrolAmount: petrol,
          amount: total,
          raw: l
        }
      })

    const directExpenseRows = bills
      .filter((b) => b.entryKind === 'expense' && String(b.date || '').startsWith(selectedMonth))
      .filter((b) => matchesFilters(b.subcontractorName, [b.siteName, b.category, b.description, b.remarks, b.billNo]))
      .map((b) => ({
        id: `exp_${b.id}`,
        sourceType: 'Direct Expense',
        date: b.date,
        subcontractorName: b.subcontractorName || '—',
        contractorType: 'direct',
        manpowerCount: null,
        siteOrRemarks: [b.siteName, b.description || b.remarks].filter(Boolean).join(' · ') || '—',
        category: b.category || 'Sub-Contractor Expense',
        foodAllowance: false,
        foodAmount: 0,
        petrolAllowance: false,
        petrolAmount: 0,
        amount: Number(b.amount || 0),
        raw: b
      }))

    return [...directExpenseRows, ...logExpenseRows].sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || ''))
    )
  }, [logs, bills, selectedMonth, matchesFilters])

  // 2. Monthly Advances = Advances in advances_expenses linked to Subcontractor Payment or known contractor
  const monthlyAdvanceRows = useMemo(() => {
    return advExpEntries
      .filter((entry) => String(entry.date || '').startsWith(selectedMonth))
      .filter((entry) => getAccountingEntryType(entry) === 'Advance')
      .map((entry) => {
        const details = resolveReportEntryDetails(entry, employees, advExpEntries)
        const contractorName = resolveContractorNameForTx(entry, knownContractorNameSet)
        const isSubCat = isSubcontractorCategory(details.displayCategory || entry.category)
        return {
          entry,
          details,
          contractorName,
          isMatch: isSubCat || Boolean(contractorName && knownContractorNameSet.has(contractorName.toLowerCase()))
        }
      })
      .filter((item) => item.isMatch)
      .filter((item) =>
        matchesFilters(item.contractorName || item.details.displayEmployeeName, [
          item.details.displayCategory,
          item.details.displayRemarks,
          item.entry.transactionNo
        ])
      )
      .map(({ entry, details, contractorName }) => ({
        id: entry.id,
        date: entry.date,
        transactionNo: entry.transactionNo || '',
        subcontractorName: contractorName || details.displayEmployeeName || '—',
        category: details.displayCategory || entry.category || 'Subcontractor Payment',
        paidFrom: details.displayGivenBy || entry.companyAccount || entry.paidFromAccount || entry.paidByName || '—',
        remarks: details.displayRemarks || entry.remarks || entry.reason || '—',
        amount: effectiveAmount(entry)
      }))
  }, [advExpEntries, selectedMonth, employees, knownContractorNameSet, matchesFilters])

  // 3. Monthly Bills = Bills (entryKind === 'bill') in subcontractor_bills
  const monthlyBillRows = useMemo(() => {
    return bills
      .filter((b) => b.entryKind !== 'expense' && String(b.date || '').startsWith(selectedMonth))
      .filter((b) => matchesFilters(b.subcontractorName, [b.billNo, b.siteName, b.category, b.description, b.remarks]))
  }, [bills, selectedMonth, matchesFilters])

  // 4. Monthly Payments = Subcontractor Payment Expenses in advances_expenses + Paid Bills
  const monthlyPaymentRows = useMemo(() => {
    const txPayments = advExpEntries
      .filter((entry) => String(entry.date || '').startsWith(selectedMonth))
      .filter((entry) => getAccountingEntryType(entry) === 'Expense')
      .map((entry) => {
        const details = resolveReportEntryDetails(entry, employees, advExpEntries)
        const contractorName = resolveContractorNameForTx(entry, knownContractorNameSet)
        const isSubCat = isSubcontractorCategory(details.displayCategory || entry.category)
        return { entry, details, contractorName, isSubCat }
      })
      .filter((item) => item.isSubCat)
      .filter((item) =>
        matchesFilters(item.contractorName, [item.details.displayCategory, item.details.displayRemarks, item.entry.transactionNo])
      )
      .map(({ entry, details, contractorName }) => ({
        id: `tx_${entry.id}`,
        source: 'Advance/Expense',
        date: entry.date,
        refNo: entry.transactionNo || '—',
        subcontractorName: contractorName || '—',
        paidBy: details.displayEmployeeName || entry.companyAccount || entry.paidByName || '—',
        remarks: details.displayRemarks || entry.remarks || entry.reason || '—',
        amount: effectiveAmount(entry)
      }))

    const paidBills = monthlyBillRows
      .filter((b) => b.status === 'Paid')
      .map((b) => ({
        id: `bill_${b.id}`,
        source: 'Bill Settled',
        date: b.paymentDate || b.date,
        refNo: b.billNo || 'BILL',
        subcontractorName: b.subcontractorName || '—',
        paidBy: b.paymentMode || 'Settled',
        remarks: [b.siteName, b.description || b.remarks].filter(Boolean).join(' · ') || '—',
        amount: Number(b.amount || 0)
      }))

    return [...txPayments, ...paidBills].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  }, [advExpEntries, monthlyBillRows, selectedMonth, employees, knownContractorNameSet, matchesFilters])

  // Per-contractor settlement summary for Payments tab
  const contractorLedgerSummary = useMemo(() => {
    const map = new Map()
    const ensure = (name) => {
      const key = String(name || 'Unspecified').trim()
      if (!map.has(key)) {
        map.set(key, { name: key, expense: 0, advance: 0, billed: 0, paid: 0 })
      }
      return map.get(key)
    }
    monthlyExpenseRows.forEach((r) => {
      ensure(r.subcontractorName).expense += Number(r.amount || 0)
    })
    monthlyAdvanceRows.forEach((r) => {
      ensure(r.subcontractorName).advance += Number(r.amount || 0)
    })
    monthlyBillRows.forEach((r) => {
      ensure(r.subcontractorName).billed += Number(r.amount || 0)
    })
    monthlyPaymentRows.forEach((r) => {
      ensure(r.subcontractorName).paid += Number(r.amount || 0)
    })
    return Array.from(map.values())
      .map((row) => ({
        ...row,
        balance: row.billed - row.paid - row.advance
      }))
      .sort((a, b) => (b.billed + b.expense + b.paid + b.advance) - (a.billed + a.expense + a.paid + a.advance))
  }, [monthlyExpenseRows, monthlyAdvanceRows, monthlyBillRows, monthlyPaymentRows])

  const totals = useMemo(() => ({
    expense: monthlyExpenseRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    advance: monthlyAdvanceRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    bills: monthlyBillRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    payments: monthlyPaymentRows.reduce((s, r) => s + Number(r.amount || 0), 0)
  }), [monthlyExpenseRows, monthlyAdvanceRows, monthlyBillRows, monthlyPaymentRows])

  const openAddBillModal = (kind = 'bill') => {
    setEditingBill(null)
    setBillError('')
    setBillForm({
      entryKind: kind,
      subcontractorId: '',
      subcontractorName: selectedContractorFilter !== 'all' ? selectedContractorFilter : '',
      billNo: '',
      date: getTodayIsoDate(),
      siteName: '',
      category: kind === 'expense' ? 'Sub-Contractor Expense' : 'Sub-Contractor Bill',
      baseAmount: '',
      gstAmount: '',
      description: '',
      remarks: '',
      status: kind === 'expense' ? 'Paid' : 'Pending',
      paymentMode: ''
    })
    setIsBillModalOpen(true)
  }

  const openEditBillModal = (bill) => {
    setEditingBill(bill)
    setBillError('')
    setBillForm({
      entryKind: bill.entryKind === 'expense' ? 'expense' : 'bill',
      subcontractorId: bill.subcontractorId || '',
      subcontractorName: bill.subcontractorName || '',
      billNo: bill.billNo || '',
      date: bill.date || getTodayIsoDate(),
      siteName: bill.siteName || '',
      category: bill.category || 'Sub-Contractor Bill',
      baseAmount: bill.baseAmount != null ? String(bill.baseAmount) : String(bill.amount || ''),
      gstAmount: bill.gstAmount ? String(bill.gstAmount) : '',
      description: bill.description || '',
      remarks: bill.remarks || '',
      status: bill.status || 'Pending',
      paymentMode: bill.paymentMode || ''
    })
    setIsBillModalOpen(true)
  }

  const handleBillSubmit = async (e) => {
    e.preventDefault()
    if (!billForm.subcontractorName.trim()) {
      setBillError('Please select a Sub-Contractor.')
      return
    }
    const baseNum = Number(billForm.baseAmount || 0)
    if (!Number.isFinite(baseNum) || baseNum <= 0) {
      setBillError('Please enter a valid Base Amount greater than 0.')
      return
    }
    if (!billForm.date) {
      setBillError('Date is required.')
      return
    }

    setBillSubmitting(true)
    setBillError('')
    try {
      if (editingBill) {
        await updateBill(editingBill.id, billForm)
      } else {
        await addBill(billForm)
      }
      setIsBillModalOpen(false)
    } catch (err) {
      console.error('Failed to save bill/expense:', err)
      setBillError(err.message || 'Failed to save entry')
    } finally {
      setBillSubmitting(false)
    }
  }

  const handleMarkBillStatus = async (bill, nextStatus) => {
    try {
      await updateBill(bill.id, { ...bill, status: nextStatus })
    } catch (err) {
      console.error('Failed to update bill status:', err)
      alert(err.message || 'Failed to update status')
    }
  }

  const handleConfirmDeleteBill = async () => {
    if (!deleteTarget) return
    try {
      await deleteBill(deleteTarget.id, `${deleteTarget.billNo || deleteTarget.entryKind} (${deleteTarget.subcontractorName})`)
      setDeleteTarget(null)
    } catch (err) {
      console.error('Failed to delete bill/expense:', err)
      alert(err.message || 'Failed to delete entry')
    }
  }

  const monthlyTabs = [
    { id: 'expense', label: 'Expense', count: monthlyExpenseRows.length, total: totals.expense, icon: TrendingUp },
    { id: 'advance', label: 'Advance', count: monthlyAdvanceRows.length, total: totals.advance, icon: Wallet },
    { id: 'bills', label: 'Bills', count: monthlyBillRows.length, total: totals.bills, icon: Receipt },
    { id: 'payments', label: 'Payments', count: monthlyPaymentRows.length, total: totals.payments, icon: CreditCard }
  ]

  return (
    <div className="flex flex-col h-full bg-white font-body p-4 sm:p-6 space-y-5 overflow-auto">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200 bg-white">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading tracking-tight">
              Sub-Contractor Ledger & Bills
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 font-mono">
              {activeSubcontractors.length} Active
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Track monthly expenses, advances, vendor bills, and settlements. Manage vendor profiles in{' '}
            <strong className="text-slate-700">Settings → Sub-Contractors</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openAddBillModal('expense')}
            className="h-9 px-3.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold font-heading flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={15} />
            <span>Add Expense</span>
          </button>
          <button
            type="button"
            onClick={() => openAddBillModal('bill')}
            className="h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs sm:text-sm font-bold font-heading shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-[0.98]"
          >
            <Plus size={16} />
            <span>Add Sub-Contractor Bill</span>
          </button>
        </div>
      </div>

      {/* Filters Row: Month Selector + Contractor Filter + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Month Stepper */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="p-1.5 text-slate-600 hover:bg-slate-50 rounded"
              aria-label="Previous month"
            >
              <ChevronLeft size={15} />
            </button>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="h-7 px-2 text-xs font-bold text-slate-800 font-heading bg-white outline-none cursor-pointer"
              aria-label="Select month"
            />
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="p-1.5 text-slate-600 hover:bg-slate-50 rounded"
              aria-label="Next month"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <select
            value={selectedContractorFilter}
            onChange={(e) => setSelectedContractorFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
          >
            <option value="all">All Sub-Contractors ({filterDropdownContractors.length})</option>
            {filterDropdownContractors.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </div>

        <div className="relative w-full md:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search bill no, site, remarks..."
            className="h-9 w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 text-xs focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
          />
        </div>
      </div>

      {/* Monthly KPI Tabs: Expense | Advance | Bills | Payments */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {monthlyTabs.map((tab) => {
          const Icon = tab.icon
          const active = activeMonthlyTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveMonthlyTab(tab.id)}
              className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer bg-white ${
                active
                  ? 'border-blue-600 ring-2 ring-blue-100 shadow-sm'
                  : 'border-slate-200 hover:border-slate-300 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-bold uppercase tracking-wider font-heading flex items-center gap-1.5 ${
                  active ? 'text-blue-700' : 'text-slate-600'
                }`}>
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold ${
                  active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                }`}>
                  {tab.count}
                </span>
              </div>
              <div className="text-lg sm:text-xl font-bold font-mono text-slate-900 mt-1.5">
                {formatINR(tab.total)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {formatMonthTitle(selectedMonth)}
              </div>
            </button>
          )
        })}
      </div>

      {/* Tab Content Area */}
      {logsLoading || billsLoading ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-12">
          <Spinner size="lg" />
          <span className="text-xs text-slate-500 mt-2">Loading sub-contractor records...</span>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          {/* 1. MONTHLY EXPENSE TAB */}
          {activeMonthlyTab === 'expense' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5">Sub-Contractor</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-3 py-2.5">Site / Details</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Food / Petrol</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {monthlyExpenseRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        No sub-contractor expenses or site log allowances for {formatMonthTitle(selectedMonth)}.
                      </td>
                    </tr>
                  ) : (
                    monthlyExpenseRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                          {formatDisplayDate(row.date)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">
                          {row.subcontractorName}
                          {row.contractorType === 'company' && row.manpowerCount && (
                            <span className="ml-1.5 rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-mono text-blue-700">
                              {row.manpowerCount} MP
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold border ${
                            row.sourceType === 'Site Log'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                            {row.sourceType}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 max-w-[260px] break-words">
                          {row.siteOrRemarks}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {row.sourceType === 'Site Log' ? (
                            <div className="flex items-center gap-2 text-[11px]">
                              {row.foodAllowance && (
                                <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 font-mono">
                                  <Utensils size={10} /> {formatINR(row.foodAmount)}
                                </span>
                              )}
                              {row.petrolAllowance && (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800 font-mono">
                                  <Fuel size={10} /> {formatINR(row.petrolAmount)}
                                </span>
                              )}
                              {!row.foodAllowance && !row.petrolAllowance && <span className="text-slate-400">—</span>}
                            </div>
                          ) : (
                            <span className="text-slate-500">{row.category}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                          {formatINR(row.amount)}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          {row.sourceType === 'Direct Expense' && canModifyRecord(row.raw) ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditBillModal(row.raw)}
                                className="p-1 text-amber-600 hover:bg-amber-50 rounded"
                                title="Edit expense"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(row.raw)}
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                                title="Delete expense"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">Attendance Log</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 2. MONTHLY ADVANCE TAB */}
          {activeMonthlyTab === 'advance' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Txn #</th>
                    <th className="px-3 py-2.5">Sub-Contractor</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5">Paid From</th>
                    <th className="px-3 py-2.5">Remarks</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {monthlyAdvanceRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        No sub-contractor advances recorded in Advance/Expense for {formatMonthTitle(selectedMonth)}.
                      </td>
                    </tr>
                  ) : (
                    monthlyAdvanceRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                          {formatDisplayDate(row.date)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-500">
                          {row.transactionNo || '—'}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">
                          {row.subcontractorName}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{row.category}</td>
                        <td className="px-3 py-2.5 text-slate-700">{row.paidFrom}</td>
                        <td className="px-3 py-2.5 text-slate-600 max-w-[240px] break-words">{row.remarks}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {formatINR(row.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 3. MONTHLY BILLS TAB */}
          {activeMonthlyTab === 'bills' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Bill No</th>
                    <th className="px-3 py-2.5">Sub-Contractor</th>
                    <th className="px-3 py-2.5">Site / Description</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Base</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">GST</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Total</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Status</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {monthlyBillRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        No sub-contractor bills entered for {formatMonthTitle(selectedMonth)}. Click <strong>Add Sub-Contractor Bill</strong> to record one.
                      </td>
                    </tr>
                  ) : (
                    monthlyBillRows.map((bill) => {
                      const canEdit = canModifyRecord(bill)
                      return (
                        <tr key={bill.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                            {formatDisplayDate(bill.date)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono font-semibold text-slate-800">
                            {bill.billNo || '—'}
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {bill.subcontractorName}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700 max-w-[240px] break-words">
                            <span className="font-medium">{bill.siteName || 'General'}</span>
                            {(bill.description || bill.remarks) && (
                              <span className="text-slate-500 block text-[11px]">
                                {bill.description || bill.remarks}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                            {formatINR(bill.baseAmount ?? bill.amount)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                            {bill.gstAmount ? formatINR(bill.gstAmount) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                            {formatINR(bill.amount)}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                              bill.status === 'Paid'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : bill.status === 'Approved'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}>
                              {bill.status || 'Pending'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {canEdit && (
                              <div className="inline-flex items-center gap-1">
                                {bill.status !== 'Paid' && (
                                  <button
                                    type="button"
                                    onClick={() => handleMarkBillStatus(bill, 'Paid')}
                                    className="p-1 text-emerald-600 hover:bg-emerald-50 rounded"
                                    title="Mark as Paid"
                                  >
                                    <CheckCircle2 size={13} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditBillModal(bill)}
                                  className="p-1 text-amber-600 hover:bg-amber-50 rounded"
                                  title="Edit Bill"
                                >
                                  <Edit2 size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(bill)}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  title="Delete Bill"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 4. MONTHLY PAYMENTS & RECONCILIATION TAB */}
          {activeMonthlyTab === 'payments' && (
            <div className="divide-y divide-slate-200">
              {contractorLedgerSummary.length > 0 && (
                <div className="p-4 bg-white">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 font-heading mb-2.5">
                    Contractor-Wise Settlement Summary — {formatMonthTitle(selectedMonth)}
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          <th className="px-3 py-2">Sub-Contractor</th>
                          <th className="px-3 py-2 text-right">Billed</th>
                          <th className="px-3 py-2 text-right">Site Expenses</th>
                          <th className="px-3 py-2 text-right">Advances</th>
                          <th className="px-3 py-2 text-right">Payments</th>
                          <th className="px-3 py-2 text-right">Net Balance Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {contractorLedgerSummary.map((row) => (
                          <tr key={row.name}>
                            <td className="px-3 py-2 font-semibold text-slate-900">{row.name}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatINR(row.billed)}</td>
                            <td className="px-3 py-2 text-right font-mono text-rose-700">{formatINR(row.expense)}</td>
                            <td className="px-3 py-2 text-right font-mono text-emerald-700">{formatINR(row.advance)}</td>
                            <td className="px-3 py-2 text-right font-mono text-blue-700">{formatINR(row.paid)}</td>
                            <td className={`px-3 py-2 text-right font-mono font-bold ${
                              row.balance > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }`}>
                              {formatINR(row.balance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                      <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Source</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Ref / Txn #</th>
                      <th className="px-3 py-2.5">Sub-Contractor</th>
                      <th className="px-3 py-2.5">Paid By / Mode</th>
                      <th className="px-3 py-2.5">Remarks</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {monthlyPaymentRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-500">
                          No sub-contractor payments recorded for {formatMonthTitle(selectedMonth)}.
                        </td>
                      </tr>
                    ) : (
                      monthlyPaymentRows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                            {formatDisplayDate(row.date)}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="inline-flex rounded bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 text-[10px] font-bold">
                              {row.source}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">{row.refNo}</td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">{row.subcontractorName}</td>
                          <td className="px-3 py-2.5 text-slate-700">{row.paidBy}</td>
                          <td className="px-3 py-2.5 text-slate-600 max-w-[240px] break-words">{row.remarks}</td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-blue-700 whitespace-nowrap">
                            {formatINR(row.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT BILL OR EXPENSE MODAL */}
      <Modal
        isOpen={isBillModalOpen}
        onClose={() => !billSubmitting && setIsBillModalOpen(false)}
        title={editingBill ? 'Edit Sub-Contractor Entry' : (billForm.entryKind === 'expense' ? 'Add Sub-Contractor Expense' : 'Add Sub-Contractor Bill')}
        size="2xl"
      >
        <form onSubmit={handleBillSubmit} className="p-5 sm:p-6 space-y-4 bg-white">
          {billError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-semibold text-red-700 flex items-center gap-2">
              <AlertCircle size={15} />
              <span>{billError}</span>
            </div>
          )}

          {/* Type Toggle: Bill vs Expense */}
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
              Entry Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'bill', label: 'Sub-Contractor Bill' },
                { id: 'expense', label: 'Direct Site Expense' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBillForm((p) => ({
                    ...p,
                    entryKind: opt.id,
                    category: opt.id === 'expense' ? 'Sub-Contractor Expense' : 'Sub-Contractor Bill',
                    status: !editingBill ? (opt.id === 'expense' ? 'Paid' : 'Pending') : p.status
                  }))}
                  className={`h-9 rounded-md border text-xs font-bold font-heading transition-all cursor-pointer ${
                    billForm.entryKind === opt.id
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Sub-Contractor <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={billForm.subcontractorName}
                onChange={(e) => {
                  const chosen = modalContractorOptions.find((o) => o.name === e.target.value)
                  setBillForm((p) => ({
                    ...p,
                    subcontractorId: chosen?.id || '',
                    subcontractorName: e.target.value
                  }))
                }}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
              >
                <option value="">Select Active Sub-Contractor...</option>
                {modalContractorOptions.map((opt) => (
                  <option key={opt.id || opt.name} value={opt.name}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={billForm.date}
                onChange={(e) => setBillForm((p) => ({ ...p, date: e.target.value }))}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                {billForm.entryKind === 'bill' ? 'Bill / Invoice No' : 'Voucher / Ref No'}
              </label>
              <input
                type="text"
                value={billForm.billNo}
                onChange={(e) => setBillForm((p) => ({ ...p, billNo: e.target.value.toUpperCase() }))}
                placeholder="e.g. INV-2026-014"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono uppercase focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Site / Project
              </label>
              <input
                type="text"
                list="subcontractor-site-options"
                value={billForm.siteName}
                onChange={(e) => setBillForm((p) => ({ ...p, siteName: e.target.value }))}
                placeholder="Select or type site name..."
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
              />
              <datalist id="subcontractor-site-options">
                {siteOptions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Category
              </label>
              <select
                value={billForm.category}
                onChange={(e) => setBillForm((p) => ({ ...p, category: e.target.value }))}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
              >
                {BILL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Status
              </label>
              <select
                value={billForm.status}
                onChange={(e) => setBillForm((p) => ({ ...p, status: e.target.value }))}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
              >
                <option value="Pending">Pending</option>
                <option value="Approved">Approved</option>
                <option value="Paid">Paid</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Base Amount (₹) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={billForm.baseAmount}
                onChange={(e) => setBillForm((p) => ({ ...p, baseAmount: e.target.value }))}
                placeholder="0.00"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                GST Amount (₹) <span className="text-xs text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={billForm.gstAmount}
                onChange={(e) => setBillForm((p) => ({ ...p, gstAmount: e.target.value }))}
                placeholder="0.00"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Work Description / Remarks
              </label>
              <input
                type="text"
                value={billForm.description}
                onChange={(e) => setBillForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Summary of work completed, measurement, or payment note"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Amount</span>
            <span className="text-base font-bold font-mono text-slate-900">
              {formatINR((Number(billForm.baseAmount || 0) || 0) + (Number(billForm.gstAmount || 0) || 0))}
            </span>
          </div>

          <div className="border-t border-slate-200 pt-4 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={billSubmitting}
              onClick={() => setIsBillModalOpen(false)}
              className="h-9 px-4 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={billSubmitting}
              className="h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              {billSubmitting ? 'Saving...' : (editingBill ? 'Save Changes' : 'Save Entry')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <Modal
          isOpen={true}
          onClose={() => setDeleteTarget(null)}
          title="Delete Sub-Contractor Entry"
          size="md"
        >
          <div className="p-5 space-y-4 bg-white">
            <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertCircle size={18} className="text-amber-600 shrink-0" />
              <span>
                Delete <strong>{deleteTarget.billNo || deleteTarget.entryKind}</strong> for{' '}
                <strong>{deleteTarget.subcontractorName}</strong> ({formatINR(deleteTarget.amount)})?
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteBill}
                className="h-9 px-5 rounded-md bg-red-600 hover:bg-red-700 text-white text-sm font-bold font-heading"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
