import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { addDoc, collection, deleteDoc, doc, getDoc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { format, parseISO } from 'date-fns'
import { db } from '../../lib/firebase'
import { useAuth } from '../../hooks/useAuth'
import { useSubcontractors, resolveContractorDailyRate } from '../../hooks/useSubcontractors'
import { useSubcontractorLogs } from '../../hooks/useSubcontractorLogs'
import { useSubcontractorBills } from '../../hooks/useSubcontractorBills'
import {
  getAccountingEntryType,
  isSubcontractorCategory,
  effectiveAmount,
  resolveReportEntryDetails
} from '../../lib/advanceExpenseCategories'
import { getDefaultAdvanceDeductionMonth } from '../../lib/advanceSalaryUtils'
import { useEmployees } from '../../hooks/useEmployees'
import { formatINR } from '../../lib/salaryUtils'
import Modal from '../ui/Modal'
import Spinner from '../ui/Spinner'
import SubcontractorLedgerExportView from './SubcontractorLedgerExportView'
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
  AlertCircle,
  IndianRupee,
  Download,
  History,
  RotateCcw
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
  const { bills, deletedBills = [], loading: billsLoading, addBill, updateBill, deleteBill, restoreBill } = useSubcontractorBills(user?.orgId, user)

  const [advExpEntries, setAdvExpEntries] = useState([])
  const [deletedAdvExpEntries, setDeletedAdvExpEntries] = useState([])
  const [siteOptions, setSiteOptions] = useState([])
  const [companyAccountsList, setCompanyAccountsList] = useState(['Main Bank Account', 'Petty Cash'])
  const [orgDisplayName, setOrgDisplayName] = useState(() => user?.orgName || 'Organisation')
  const [showLedgerExportView, setShowLedgerExportView] = useState(false)
  const [showRecentlyDeletedModal, setShowRecentlyDeletedModal] = useState(false)
  const [restoringId, setRestoringId] = useState(null)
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
    paymentMode: '',
    paidBySelect: '',
    deductFromPayable: false
  })
  const [billError, setBillError] = useState('')
  const [billSubmitting, setBillSubmitting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteAdvExpTarget, setDeleteAdvExpTarget] = useState(null)

  // Direct Payment & Site Settlement Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const [editingPaymentEntry, setEditingPaymentEntry] = useState(null)
  const [paymentForm, setPaymentForm] = useState({
    entryKind: 'payment', // 'payment' | 'advance'
    subcontractorId: '',
    subcontractorName: '',
    siteName: '',
    isSiteSettlement: false,
    paidBySelect: 'company:Main Bank Account',
    grossAmount: '',
    tdsPercent: '',
    date: getTodayIsoDate(),
    paymentMode: 'Bank Transfer',
    referenceNo: '',
    remarks: ''
  })
  const [paymentError, setPaymentError] = useState('')
  const [paymentSubmitting, setPaymentSubmitting] = useState(false)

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
    const delCol = collection(db, 'organisations', user.orgId, 'deleted_advances_expenses')
    const unsubDel = onSnapshot(
      delCol,
      (snap) => {
        const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
        const delRows = snap.docs
          .map((d) => ({ deletedDocId: d.id, ...d.data() }))
          .filter((r) => {
            const ms = r.deletedAt?.toMillis ? r.deletedAt.toMillis() : (r.deletedAtMs || 0)
            if (ms && ms < cutoff) return false
            return isSubcontractorCategory(r.category) || Boolean(r.subcontractorName)
          })
          .sort((a, b) => (b.deletedAtMs || 0) - (a.deletedAtMs || 0))
        setDeletedAdvExpEntries(delRows)
      },
      () => {}
    )

    return () => {
      unsub()
      unsubDel()
    }
  }, [user?.orgId])

  // Load site options and company accounts from org settings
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
        if (Array.isArray(data?.companyAccounts) && data.companyAccounts.length > 0) {
          setCompanyAccountsList(data.companyAccounts.filter(Boolean))
        }
        if (data?.displayName || data?.name) {
          setOrgDisplayName(data.displayName || data.name)
        }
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

  const contractorProfileByName = useMemo(() => {
    const map = new Map()
    subcontractors.forEach((s) => {
      if (s.name?.trim()) map.set(s.name.trim().toLowerCase(), s)
    })
    return map
  }, [subcontractors])

  const resolvePaidBySelection = useCallback(
    (selectVal) => {
      const raw = String(selectVal || '')
      if (raw.startsWith('company:')) {
        const acct = raw.slice(8).trim() || companyAccountsList[0] || 'Main Bank Account'
        return {
          paidByType: 'company_account',
          companyAccount: acct,
          paidByEmployeeId: '',
          paidByEmployeeName: acct
        }
      }
      if (raw.startsWith('emp:')) {
        const empId = raw.slice(4)
        const emp = (employees || []).find((e) => e.id === empId)
        return {
          paidByType: 'employee',
          companyAccount: '',
          paidByEmployeeId: emp?.id || empId,
          paidByEmployeeName: emp?.name || 'Employee'
        }
      }
      return {
        paidByType: '',
        companyAccount: '',
        paidByEmployeeId: '',
        paidByEmployeeName: ''
      }
    },
    [employees, companyAccountsList]
  )

  const resolveBillPaidByDisplay = useCallback(
    (b) => {
      if (b.paidByEmployeeName) return b.paidByEmployeeName
      if (b.paidByEmployeeId) {
        const emp = (employees || []).find((e) => e.id === b.paidByEmployeeId)
        if (emp?.name) return emp.name
      }
      if (b.companyAccount) return b.companyAccount
      if (b.paymentMode) return b.paymentMode
      return '—'
    },
    [employees]
  )

  const getPrimarySite = (raw) => {
    const first = String(raw || '')
      .split(',')[0]
      .trim()
    return first || 'General'
  }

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
          paidBy: 'Attendance Log',
          deductFromPayable: Boolean(l.deductAllowancesFromPayable) && total > 0,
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
      .filter((b) =>
        matchesFilters(b.subcontractorName, [
          b.siteName,
          b.category,
          b.description,
          b.remarks,
          b.billNo,
          b.paidByEmployeeName
        ])
      )
      .map((b) => ({
        id: `exp_${b.id}`,
        sourceType: 'Direct Expense',
        date: b.date,
        subcontractorName: b.subcontractorName || '—',
        contractorType: 'direct',
        manpowerCount: null,
        siteOrRemarks: [b.siteName, b.description || b.remarks].filter(Boolean).join(' · ') || '—',
        paidBy: resolveBillPaidByDisplay(b),
        deductFromPayable: Boolean(b.deductFromPayable),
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
  }, [logs, bills, selectedMonth, matchesFilters, resolveBillPaidByDisplay])

  // Monthly Attendance Wages earned (supports explicit log.dailyRate or fallback to profile site/default rate)
  const monthlyWageRows = useMemo(() => {
    return logs
      .filter((l) => String(l.date || '').startsWith(selectedMonth))
      .filter((l) => matchesFilters(l.subcontractorName, [l.remarks]))
      .map((l) => {
        const prof = contractorProfileByName.get(String(l.subcontractorName || '').trim().toLowerCase())
        const rate =
          Number(l.dailyRate) > 0
            ? Number(l.dailyRate)
            : resolveContractorDailyRate(prof, l.remarks)
        const manpower = l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1
        const wage = Number((manpower * rate).toFixed(2))
        return {
          id: l.id,
          subcontractorName: l.subcontractorName || '—',
          siteName: getPrimarySite(l.remarks),
          manpower,
          rate,
          wage
        }
      })
  }, [logs, selectedMonth, matchesFilters, contractorProfileByName])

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
          item.entry.transactionNo,
          item.entry.siteName
        ])
      )
      .map(({ entry, details, contractorName }) => {
        const netAmt = effectiveAmount(entry)
        const tdsAmt = Number(entry.tdsAmount || 0)
        const grossAmt = entry.grossAmount != null ? Number(entry.grossAmount) : netAmt
        return {
          id: entry.id,
          entryId: entry.id,
          date: entry.date,
          transactionNo: entry.transactionNo || '',
          subcontractorName: contractorName || details.displayEmployeeName || '—',
          siteName: entry.siteName || entry.settledSiteName || entry.project || '—',
          category: details.displayCategory || entry.category || 'Subcontractor Payment',
          paidFrom: details.displayGivenBy || entry.companyAccount || entry.paidFromAccount || entry.paidByName || '—',
          remarks: details.displayRemarks || entry.remarks || entry.reason || '—',
          grossAmount: grossAmt,
          tdsPercent: Number(entry.tdsPercent || 0),
          tdsAmount: tdsAmt,
          amount: netAmt,
          raw: entry
        }
      })
  }, [advExpEntries, selectedMonth, employees, knownContractorNameSet, matchesFilters])

  // 3. Monthly Bills = Bills (entryKind === 'bill') in subcontractor_bills
  const monthlyBillRows = useMemo(() => {
    return bills
      .filter((b) => b.entryKind !== 'expense' && String(b.date || '').startsWith(selectedMonth))
      .filter((b) =>
        matchesFilters(b.subcontractorName, [
          b.billNo,
          b.siteName,
          b.category,
          b.description,
          b.remarks,
          b.paidByEmployeeName
        ])
      )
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
        matchesFilters(item.contractorName, [
          item.details.displayCategory,
          item.details.displayRemarks,
          item.entry.transactionNo,
          item.entry.siteName
        ])
      )
      .map(({ entry, details, contractorName }) => {
        const netAmt = effectiveAmount(entry)
        const tdsAmt = Number(entry.tdsAmount || 0)
        const grossAmt = entry.grossAmount != null ? Number(entry.grossAmount) : netAmt + tdsAmt
        return {
          id: `tx_${entry.id}`,
          entryId: entry.id,
          source: entry.approvalSource === 'operations-subcontractor' ? 'Direct Payment' : 'Advance/Expense',
          date: entry.date,
          refNo: entry.transactionNo || entry.referenceNo || '—',
          subcontractorName: contractorName || '—',
          siteName: entry.siteName || entry.settledSiteName || entry.project || '—',
          isSiteSettlement: Boolean(entry.isSiteSettlement),
          paidBy:
            entry.paymentSource === 'company_account' || entry.isCompanyAccountAdvance
              ? entry.companyAccount || entry.paidFromAccount || 'Company Account'
              : details.displayEmployeeName || entry.paidByName || '—',
          remarks: details.displayRemarks || entry.remarks || entry.reason || '—',
          grossAmount: grossAmt,
          tdsPercent: Number(entry.tdsPercent || 0),
          tdsAmount: tdsAmt,
          amount: netAmt,
          raw: entry
        }
      })

    const paidBills = monthlyBillRows
      .filter((b) => b.status === 'Paid')
      .map((b) => ({
        id: `bill_${b.id}`,
        source: 'Bill Settled',
        date: b.paymentDate || b.date,
        refNo: b.billNo || 'BILL',
        subcontractorName: b.subcontractorName || '—',
        siteName: b.siteName || 'General',
        isSiteSettlement: false,
        paidBy: resolveBillPaidByDisplay(b),
        remarks: [b.siteName, b.description || b.remarks].filter(Boolean).join(' · ') || '—',
        grossAmount: Number(b.amount || 0),
        tdsPercent: 0,
        tdsAmount: 0,
        amount: Number(b.amount || 0)
      }))

    return [...txPayments, ...paidBills].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  }, [advExpEntries, monthlyBillRows, selectedMonth, employees, knownContractorNameSet, matchesFilters, resolveBillPaidByDisplay])

  // Cumulative (All-Time) Site-Wise Ledger for Multi-Site Balance Tracking & Site Settlement
  const siteSettlementLedger = useMemo(() => {
    const map = new Map()
    const ensure = (contractorName, siteName) => {
      const cName = String(contractorName || '').trim()
      const sName = String(siteName || 'General').trim() || 'General'
      const key = `${cName.toLowerCase()}__${sName.toLowerCase()}`
      if (!map.has(key)) {
        map.set(key, {
          key,
          contractorName: cName,
          siteName: sName,
          wages: 0,
          billed: 0,
          expenses: 0,
          advances: 0,
          grossPaid: 0,
          tds: 0,
          netPaid: 0,
          isSettled: false,
          settledDate: ''
        })
      }
      return map.get(key)
    }

    logs.forEach((l) => {
      if (!l.subcontractorName?.trim()) return
      const prof = contractorProfileByName.get(l.subcontractorName.trim().toLowerCase())
      const rate = Number(l.dailyRate) > 0 ? Number(l.dailyRate) : resolveContractorDailyRate(prof, l.remarks)
      const manpower = l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1
      const dayMult = l.status === 'Absent' || l.isAbsent ? 0 : l.status === 'Half-Day' ? 0.5 : 1
      const row = ensure(l.subcontractorName, getPrimarySite(l.remarks))
      row.wages += Number((manpower * rate * dayMult).toFixed(2))
      const logAllow = Number(l.foodAllowanceAmount || 0) + Number(l.petrolAllowanceAmount || 0)
      row.expenses += logAllow
      if (l.deductAllowancesFromPayable) {
        row.deductibleExpenses = (row.deductibleExpenses || 0) + logAllow
      }
    })

    bills.forEach((b) => {
      if (!b.subcontractorName?.trim()) return
      const row = ensure(b.subcontractorName, b.siteName || 'General')
      if (b.entryKind === 'expense') {
        row.expenses += Number(b.amount || 0)
        if (b.deductFromPayable) {
          row.deductibleExpenses = (row.deductibleExpenses || 0) + Number(b.amount || 0)
        }
      } else {
        row.billed += Number(b.amount || 0)
        if (b.status === 'Paid') {
          row.grossPaid += Number(b.amount || 0)
          row.netPaid += Number(b.amount || 0)
        }
      }
    })

    advExpEntries.forEach((entry) => {
      const details = resolveReportEntryDetails(entry, employees, advExpEntries)
      const cName = resolveContractorNameForTx(entry, knownContractorNameSet)
      const isSubCat = isSubcontractorCategory(details.displayCategory || entry.category)
      if (!cName || (!isSubCat && !knownContractorNameSet.has(cName.toLowerCase()))) return

      const sName = entry.settledSiteName || entry.siteName || entry.project || 'General'
      const row = ensure(cName, sName)
      const netAmt = effectiveAmount(entry)
      const tdsAmt = Number(entry.tdsAmount || 0)
      const grossAmt = entry.grossAmount != null ? Number(entry.grossAmount) : netAmt + tdsAmt

      if (getAccountingEntryType(entry) === 'Advance') {
        row.advances += grossAmt
        row.tds += tdsAmt
      } else if (isSubCat) {
        row.grossPaid += grossAmt
        row.tds += tdsAmt
        row.netPaid += netAmt
      }

      if (entry.isSiteSettlement) {
        row.isSettled = true
        if (!row.settledDate || String(entry.date || '') > row.settledDate) {
          row.settledDate = entry.date || ''
        }
      }
    })

    return Array.from(map.values())
      .map((r) => {
        const totalPayable = Number((r.wages + r.billed).toFixed(2))
        const deductible = Number((r.deductibleExpenses || 0).toFixed(2))
        const balance = Number((totalPayable - r.grossPaid - r.advances - deductible).toFixed(2))
        return { ...r, totalPayable, deductibleExpenses: deductible, balance }
      })
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance))
  }, [logs, bills, advExpEntries, employees, knownContractorNameSet, contractorProfileByName])

  const filteredSiteLedger = useMemo(() => {
    return siteSettlementLedger.filter((r) =>
      matchesFilters(r.contractorName, [r.siteName])
    )
  }, [siteSettlementLedger, matchesFilters])

  // Per-contractor settlement summary for selected month
  const contractorLedgerSummary = useMemo(() => {
    const map = new Map()
    const ensure = (name) => {
      const key = String(name || 'Unspecified').trim()
      if (!map.has(key)) {
        map.set(key, {
          name: key,
          wages: 0,
          expense: 0,
          advance: 0,
          billed: 0,
          grossPaid: 0,
          tds: 0,
          paid: 0
        })
      }
      return map.get(key)
    }
    monthlyWageRows.forEach((r) => {
      ensure(r.subcontractorName).wages += Number(r.wage || 0)
    })
    monthlyExpenseRows.forEach((r) => {
      const row = ensure(r.subcontractorName)
      row.expense += Number(r.amount || 0)
      if (r.deductFromPayable) {
        row.deductibleExpense = (row.deductibleExpense || 0) + Number(r.amount || 0)
      }
    })
    monthlyAdvanceRows.forEach((r) => {
      const row = ensure(r.subcontractorName)
      row.advance += Number(r.grossAmount ?? r.amount ?? 0)
      row.tds += Number(r.tdsAmount || 0)
    })
    monthlyBillRows.forEach((r) => {
      ensure(r.subcontractorName).billed += Number(r.amount || 0)
    })
    monthlyPaymentRows.forEach((r) => {
      const row = ensure(r.subcontractorName)
      row.grossPaid += Number(r.grossAmount ?? r.amount ?? 0)
      row.tds += Number(r.tdsAmount || 0)
      row.paid += Number(r.amount || 0)
    })
    return Array.from(map.values())
      .map((row) => ({
        ...row,
        balance: Number((row.wages + row.billed - row.grossPaid - row.advance - (row.deductibleExpense || 0)).toFixed(2))
      }))
      .sort(
        (a, b) =>
          b.wages + b.billed + b.expense + b.paid + b.advance -
          (a.wages + a.billed + a.expense + a.paid + a.advance)
      )
  }, [monthlyWageRows, monthlyExpenseRows, monthlyAdvanceRows, monthlyBillRows, monthlyPaymentRows])

  const totals = useMemo(() => ({
    expense: monthlyExpenseRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    advance: monthlyAdvanceRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    bills: monthlyBillRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    payments: monthlyPaymentRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    tds:
      monthlyPaymentRows.reduce((s, r) => s + Number(r.tdsAmount || 0), 0) +
      monthlyAdvanceRows.reduce((s, r) => s + Number(r.tdsAmount || 0), 0)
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
      paymentMode: '',
      paidBySelect: kind === 'expense' ? `company:${companyAccountsList[0] || 'Main Bank Account'}` : '',
      deductFromPayable: false
    })
    setIsBillModalOpen(true)
  }

  const openEditBillModal = (bill) => {
    setEditingBill(bill)
    setBillError('')
    let paidBySelect = ''
    if (bill.paidByType === 'company_account') {
      paidBySelect = `company:${bill.companyAccount || companyAccountsList[0] || 'Main Bank Account'}`
    } else if (bill.paidByType === 'employee' && bill.paidByEmployeeId) {
      paidBySelect = `emp:${bill.paidByEmployeeId}`
    }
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
      paymentMode: bill.paymentMode || '',
      paidBySelect,
      deductFromPayable: Boolean(bill.deductFromPayable)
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

    const paidMeta = resolvePaidBySelection(billForm.paidBySelect)
    const payload = {
      ...billForm,
      ...paidMeta
    }

    setBillSubmitting(true)
    setBillError('')
    try {
      if (editingBill) {
        await updateBill(editingBill.id, payload)
      } else {
        await addBill(payload)
      }
      setIsBillModalOpen(false)
    } catch (err) {
      console.error('Failed to save bill/expense:', err)
      setBillError(err.message || 'Failed to save entry')
    } finally {
      setBillSubmitting(false)
    }
  }

  const openPaymentModal = ({
    subcontractorName = '',
    siteName = '',
    grossAmount = '',
    isSiteSettlement = false
  } = {}) => {
    const initialName =
      subcontractorName ||
      (selectedContractorFilter !== 'all' ? selectedContractorFilter : '')
    const prof = initialName
      ? contractorProfileByName.get(initialName.trim().toLowerCase())
      : null
    setEditingPaymentEntry(null)
    setPaymentError('')
    setPaymentForm({
      entryKind: 'payment',
      subcontractorId: prof?.id || '',
      subcontractorName: initialName,
      siteName,
      isSiteSettlement,
      paidBySelect: `company:${companyAccountsList[0] || 'Main Bank Account'}`,
      grossAmount: grossAmount > 0 ? String(grossAmount) : '',
      tdsPercent: prof?.tdsPercent != null && prof.tdsPercent !== 0 ? String(prof.tdsPercent) : '0',
      date: getTodayIsoDate(),
      paymentMode: 'Bank Transfer',
      referenceNo: '',
      remarks: ''
    })
    setIsPaymentModalOpen(true)
  }

  const openEditPaymentModal = (entry) => {
    if (!entry) return
    const isAdv = getAccountingEntryType(entry) === 'Advance'
    const cName = resolveContractorNameForTx(entry, knownContractorNameSet) || entry.subcontractorName || ''
    const isCompany = entry.paymentSource === 'company_account' || entry.isCompanyAccountAdvance || Boolean(entry.companyAccount)
    const acctName = entry.companyAccount || entry.paidFromAccount || companyAccountsList[0] || 'Main Bank Account'
    const empId = entry.givenByEmployeeId || entry.paidByEmployeeId || entry.employeeId || ''
    const netAmt = effectiveAmount(entry)
    const tdsAmt = Number(entry.tdsAmount || 0)
    const grossAmt = entry.grossAmount != null ? Number(entry.grossAmount) : netAmt + tdsAmt

    setEditingPaymentEntry(entry)
    setPaymentError('')
    setPaymentForm({
      entryKind: isAdv ? 'advance' : 'payment',
      subcontractorId: entry.subcontractorId || '',
      subcontractorName: cName,
      siteName: entry.siteName || entry.settledSiteName || entry.project || '',
      isSiteSettlement: Boolean(entry.isSiteSettlement),
      paidBySelect: isCompany ? `company:${acctName}` : (empId ? `emp:${empId}` : `company:${acctName}`),
      grossAmount: grossAmt > 0 ? String(grossAmt) : '',
      tdsPercent: entry.tdsPercent != null ? String(entry.tdsPercent) : '0',
      date: String(entry.date || getTodayIsoDate()).slice(0, 10),
      paymentMode: entry.paymentMode || 'Bank Transfer',
      referenceNo: entry.referenceNo || '',
      remarks: entry.remarks || entry.reason || ''
    })
    setIsPaymentModalOpen(true)
  }

  const selectedContractorSiteBalances = useMemo(() => {
    if (!paymentForm.subcontractorName?.trim()) return []
    const lower = paymentForm.subcontractorName.trim().toLowerCase()
    return siteSettlementLedger.filter(
      (r) => r.contractorName.toLowerCase() === lower
    )
  }, [siteSettlementLedger, paymentForm.subcontractorName])

  const paymentCalc = useMemo(() => {
    const gross = Math.max(0, Number(paymentForm.grossAmount || 0)) || 0
    const tdsPct = Math.max(0, Math.min(100, Number(paymentForm.tdsPercent || 0) || 0))
    const tdsAmt = Number(((gross * tdsPct) / 100).toFixed(2))
    const netAmt = Number(Math.max(0, gross - tdsAmt).toFixed(2))
    return { gross, tdsPct, tdsAmt, netAmt }
  }, [paymentForm.grossAmount, paymentForm.tdsPercent])

  const handlePaymentSubmit = async (e) => {
    e.preventDefault()
    if (!user?.orgId) return
    if (!paymentForm.subcontractorName.trim()) {
      setPaymentError('Please select a Sub-Contractor.')
      return
    }
    if (paymentCalc.gross <= 0) {
      setPaymentError('Please enter a Gross Payment Amount greater than 0.')
      return
    }
    if (!paymentForm.date) {
      setPaymentError('Payment Date is required.')
      return
    }

    const paidMeta = resolvePaidBySelection(paymentForm.paidBySelect)
    if (!paidMeta.paidByType) {
      setPaymentError('Please select Paid By (Company Account or Employee).')
      return
    }

    const isCompanyAccount = paidMeta.paidByType === 'company_account'
    const isAdvance = paymentForm.entryKind === 'advance'
    const cleanSubName = paymentForm.subcontractorName.trim()
    const cleanSite = paymentForm.siteName.trim()
    const datePart = paymentForm.date.replace(/-/g, '')
    const txnNo = `${isAdvance ? 'ADV' : 'EXP'}-${datePart}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`

    const autoRemarkParts = [
      cleanSite ? `Site: ${cleanSite}` : '',
      paymentForm.isSiteSettlement && cleanSite ? `Settled (${cleanSite})` : '',
      paymentCalc.tdsPct > 0 ? `Gross ${formatINR(paymentCalc.gross)} · TDS ${paymentCalc.tdsPct}% (${formatINR(paymentCalc.tdsAmt)})` : '',
      paymentForm.paymentMode ? paymentForm.paymentMode : '',
      paymentForm.referenceNo ? `Ref: ${paymentForm.referenceNo}` : '',
      paymentForm.remarks.trim()
    ].filter(Boolean)

    const resolvedEmp = isCompanyAccount
      ? null
      : (employees || []).find((emp) => emp.id === paidMeta.paidByEmployeeId)

    setPaymentSubmitting(true)
    setPaymentError('')
    try {
      const paymentPayload = {
        employeeId: isCompanyAccount ? null : (resolvedEmp?.id || paidMeta.paidByEmployeeId),
        employeeName: isCompanyAccount ? cleanSubName : (resolvedEmp?.name || paidMeta.paidByEmployeeName),
        type: isAdvance ? 'Advance' : 'Expense',
        category: isAdvance ? 'Subcontractor Advance' : 'Subcontractor Payment',
        siteName: cleanSite || null,
        project: cleanSite || '',
        settledSiteName: paymentForm.isSiteSettlement ? (cleanSite || 'General') : null,
        isSiteSettlement: Boolean(paymentForm.isSiteSettlement),
        requestType: isAdvance ? 'Pre-Approval' : 'Reimbursement',
        payoutMethod: 'Immediate',
        grossAmount: paymentCalc.gross,
        tdsPercent: paymentCalc.tdsPct,
        tdsAmount: paymentCalc.tdsAmt,
        amount: paymentCalc.netAmt,
        date: paymentForm.date,
        deductionMonth: getDefaultAdvanceDeductionMonth(paymentForm.date),
        recoveryType: 'payroll',
        deductFromPayroll: false,
        reason: autoRemarkParts.join(' | '),
        remarks: autoRemarkParts.join(' | '),
        paymentMode: paymentForm.paymentMode || 'Bank Transfer',
        referenceNo: paymentForm.referenceNo.trim() || null,
        status: 'Approved',
        hrApproval: 'Approved',
        mdApproval: 'Approved',
        paymentStatus: 'Paid',
        approvalSource: 'operations-subcontractor',
        approvalRequired: false,
        approvalWorkflow: 'none',
        paidTo: null,
        paidToType: 'subcontractor',
        paidToName: cleanSubName,
        paidToCustomName: cleanSubName,
        subcontractorId: paymentForm.subcontractorId || null,
        subcontractorName: cleanSubName,
        paymentSource: isCompanyAccount ? 'company_account' : 'employee',
        companyAccount: isCompanyAccount ? paidMeta.companyAccount : null,
        paidFromAccount: isCompanyAccount ? paidMeta.companyAccount : null,
        isCompanyAccountAdvance: isCompanyAccount,
        givenByEmployeeId: isCompanyAccount ? null : (resolvedEmp?.id || paidMeta.paidByEmployeeId),
        givenByEmployeeName: isCompanyAccount ? paidMeta.companyAccount : (resolvedEmp?.name || paidMeta.paidByEmployeeName),
        paidByName: isCompanyAccount ? paidMeta.companyAccount : (resolvedEmp?.name || paidMeta.paidByEmployeeName),
        paidByEmployeeId: isCompanyAccount ? null : (resolvedEmp?.id || paidMeta.paidByEmployeeId)
      }

      if (editingPaymentEntry?.id) {
        await updateDoc(doc(db, 'organisations', user.orgId, 'advances_expenses', editingPaymentEntry.id), {
          ...paymentPayload,
          updatedAt: serverTimestamp(),
          lastUpdatedBy: user?.name || user?.email || 'User'
        })
      } else {
        await addDoc(collection(db, 'organisations', user.orgId, 'advances_expenses'), {
          ...paymentPayload,
          transactionNo: txnNo,
          approved_by: user.name || user.email,
          approved_at: serverTimestamp(),
          createdBy: user.name || user.email,
          submittedByUid: user.uid,
          createdAt: serverTimestamp()
        })
      }

      try {
        await addDoc(collection(db, 'organisations', user.orgId, 'audit_logs'), {
          module: 'Sub-Contractor Payment',
          action: editingPaymentEntry
            ? `Update Sub-Contractor ${isAdvance ? 'Advance' : 'Payment'}`
            : (isAdvance ? 'Record Sub-Contractor Advance' : 'Record Sub-Contractor Payment'),
          details: `${cleanSubName}${cleanSite ? ` [${cleanSite}]` : ''}: Gross ₹${paymentCalc.gross}, TDS ${paymentCalc.tdsPct}% (₹${paymentCalc.tdsAmt}), Net Paid ₹${paymentCalc.netAmt} via ${paidMeta.paidByEmployeeName}${paymentForm.isSiteSettlement ? ' — Site Marked Settled' : ''}`,
          userName: user?.name || user?.email || 'User',
          userId: user?.uid || null,
          timestamp: serverTimestamp()
        })
      } catch (auditErr) {
        console.warn('Payment audit log write error:', auditErr)
      }

      setEditingPaymentEntry(null)
      setIsPaymentModalOpen(false)
      if (!editingPaymentEntry) {
        setActiveMonthlyTab(isAdvance ? 'advance' : 'payments')
      }
    } catch (err) {
      console.error('Failed to record subcontractor payment:', err)
      setPaymentError(err.message || 'Failed to save payment')
    } finally {
      setPaymentSubmitting(false)
    }
  }

  const handleConfirmDeleteAdvExp = async () => {
    if (!user?.orgId || !deleteAdvExpTarget?.id) return
    try {
      const targetRef = doc(db, 'organisations', user.orgId, 'advances_expenses', deleteAdvExpTarget.id)
      const snap = await getDoc(targetRef)
      if (snap.exists()) {
        await setDoc(doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', deleteAdvExpTarget.id), {
          ...snap.data(),
          originalId: deleteAdvExpTarget.id,
          deletedAt: serverTimestamp(),
          deletedAtMs: Date.now(),
          deletedBy: user.name || user.email || 'User',
          deletedById: user.uid || null
        })
      }
      await deleteDoc(targetRef)
      try {
        await addDoc(collection(db, 'organisations', user.orgId, 'audit_logs'), {
          module: 'Sub-Contractor Payment',
          action: 'Delete Sub-Contractor Payment/Advance',
          details: `Moved ${deleteAdvExpTarget.label || deleteAdvExpTarget.id} to Recently Deleted`,
          userName: user?.name || user?.email || 'User',
          userId: user?.uid || null,
          timestamp: serverTimestamp()
        })
      } catch {
        // ignore audit failure
      }
      setDeleteAdvExpTarget(null)
    } catch (err) {
      console.error('Failed to delete payment/advance:', err)
      alert(err.message || 'Failed to delete entry')
    }
  }

  const handleRestoreAdvExp = async (deletedDocId) => {
    if (!user?.orgId || !deletedDocId) return
    setRestoringId(deletedDocId)
    try {
      const delRef = doc(db, 'organisations', user.orgId, 'deleted_advances_expenses', deletedDocId)
      const snap = await getDoc(delRef)
      if (!snap.exists()) throw new Error('Deleted record no longer exists')
      const {
        deletedAt: _da,
        deletedAtMs: _dm,
        deletedBy: _db,
        deletedById: _dbi,
        originalId,
        ...restoredData
      } = snap.data()
      const restoreId = originalId || deletedDocId
      await setDoc(doc(db, 'organisations', user.orgId, 'advances_expenses', restoreId), {
        ...restoredData,
        restoredAt: serverTimestamp(),
        restoredBy: user.name || user.email || 'User'
      })
      await deleteDoc(delRef)
    } catch (err) {
      console.error('Failed to restore payment/advance:', err)
      alert(err.message || 'Failed to restore record')
    } finally {
      setRestoringId(null)
    }
  }

  const handleRestoreDeletedBill = async (deletedDocId) => {
    setRestoringId(deletedDocId)
    try {
      await restoreBill(deletedDocId)
    } catch (err) {
      console.error('Failed to restore bill/expense:', err)
      alert(err.message || 'Failed to restore record')
    } finally {
      setRestoringId(null)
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

  if (showLedgerExportView) {
    return (
      <SubcontractorLedgerExportView
        onBack={() => setShowLedgerExportView(false)}
        orgName={orgDisplayName}
        subcontractors={subcontractors}
        filterDropdownContractors={filterDropdownContractors}
        logs={logs}
        bills={bills}
        advExpEntries={advExpEntries}
        employees={employees}
        knownContractorNameSet={knownContractorNameSet}
        siteOptions={siteOptions}
        initialMonth={selectedMonth}
        initialContractor={selectedContractorFilter}
      />
    )
  }

  return (
    <div className="flex flex-col h-full bg-white font-body p-3 sm:p-6 space-y-4 sm:space-y-5 overflow-auto">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200 bg-white">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 font-heading tracking-tight">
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

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setShowRecentlyDeletedModal(true)}
            className="h-9 px-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <History size={14} className="shrink-0" />
            <span className="truncate">Recently Deleted</span>
            {(deletedBills.length + deletedAdvExpEntries.length) > 0 && (
              <span className="rounded-full bg-slate-900 text-white px-1.5 py-0.5 text-[10px] font-mono shrink-0">
                {deletedBills.length + deletedAdvExpEntries.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowLedgerExportView(true)}
            className="h-9 px-3 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-bold font-heading flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download size={14} className="shrink-0" />
            <span className="truncate">Ledger PDF</span>
          </button>
          <button
            type="button"
            onClick={() => openPaymentModal()}
            className="h-9 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold font-heading shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
          >
            <IndianRupee size={14} className="shrink-0" />
            <span className="truncate">Record Payment</span>
          </button>
          <button
            type="button"
            onClick={() => openAddBillModal('expense')}
            className="h-9 px-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold font-heading flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus size={15} className="shrink-0" />
            <span className="truncate">Add Expense</span>
          </button>
          <button
            type="button"
            onClick={() => openAddBillModal('bill')}
            className="col-span-2 sm:col-span-1 h-10 sm:h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs sm:text-sm font-bold font-heading shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
          >
            <Plus size={16} />
            <span>Add Sub-Contractor Bill</span>
          </button>
        </div>
      </div>

      {/* Filters Row: Month Selector + Contractor Filter + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3 bg-white">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full md:w-auto">
          {/* Month Stepper */}
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs w-full sm:w-auto">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="h-8 w-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 rounded cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft size={15} />
            </button>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="h-8 px-2 text-xs font-bold text-slate-800 font-heading bg-white outline-none cursor-pointer flex-1 sm:flex-initial text-center"
              aria-label="Select month"
            />
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="h-8 w-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 rounded cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <select
            value={selectedContractorFilter}
            onChange={(e) => setSelectedContractorFilter(e.target.value)}
            className="h-9 w-full sm:w-auto rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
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
              <div className="text-[11px] text-slate-500 mt-0.5 flex items-center justify-between gap-2">
                <span>{formatMonthTitle(selectedMonth)}</span>
                {tab.id === 'payments' && totals.tds > 0 && (
                  <span className="font-mono font-semibold text-amber-700">
                    TDS: {formatINR(totals.tds)}
                  </span>
                )}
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
            <>
              <div className="md:hidden divide-y divide-slate-100">
                {monthlyExpenseRows.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-slate-500">
                    No sub-contractor expenses or site log allowances for {formatMonthTitle(selectedMonth)}.
                  </div>
                ) : (
                  monthlyExpenseRows.map((row) => (
                    <div key={row.id} className="p-3.5 space-y-2 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-bold text-slate-900 truncate">{row.subcontractorName}</span>
                            {row.contractorType === 'company' && row.manpowerCount && (
                              <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-mono text-blue-700">
                                {row.manpowerCount} MP
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                            <span className="font-mono">{formatDisplayDate(row.date)}</span>
                            <span className={`inline-flex rounded px-1.5 py-0.2 text-[10px] font-bold border ${
                              row.sourceType === 'Site Log'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}>
                              {row.sourceType}
                            </span>
                            {row.deductFromPayable && (
                              <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.2 text-[10px] font-bold text-amber-800">
                                Deducted
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="text-sm font-bold font-mono text-rose-700 shrink-0">
                          {formatINR(row.amount)}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 break-words">
                        <span className="text-slate-500">Site/Details:</span> {row.siteOrRemarks || '—'}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          {row.paidBy && (
                            <span className="truncate">Paid by <strong className="text-slate-800">{row.paidBy}</strong></span>
                          )}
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
                        </div>
                        {row.sourceType === 'Direct Expense' && canModifyRecord(row.raw) ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditBillModal(row.raw)}
                              className="h-8 w-8 flex items-center justify-center text-amber-600 hover:bg-amber-50 rounded-md border border-slate-200 cursor-pointer"
                              title="Edit expense"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(row.raw)}
                              className="h-8 w-8 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-md border border-slate-200 cursor-pointer"
                              title="Delete expense"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 shrink-0">Attendance Log</span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5">Sub-Contractor</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-3 py-2.5">Paid By</th>
                    <th className="px-3 py-2.5">Site / Details</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Food / Petrol</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {monthlyExpenseRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-500">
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
                        <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap font-medium">
                          {row.paidBy || '—'}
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
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-slate-500">{row.category}</span>
                              {row.deductFromPayable && (
                                <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800">
                                  Deducted
                                </span>
                              )}
                            </div>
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
            </>
          )}

          {/* 2. MONTHLY ADVANCE TAB */}
          {activeMonthlyTab === 'advance' && (
            <>
              <div className="md:hidden divide-y divide-slate-100">
                {monthlyAdvanceRows.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-slate-500">
                    No sub-contractor advances recorded in Advance/Expense for {formatMonthTitle(selectedMonth)}.
                  </div>
                ) : (
                  monthlyAdvanceRows.map((row) => (
                    <div key={row.id} className="p-3.5 space-y-2 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">{row.subcontractorName}</div>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500 font-mono">
                            <span>{formatDisplayDate(row.date)}</span>
                            {row.transactionNo && <span>· {row.transactionNo}</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold font-mono text-emerald-700">{formatINR(row.amount)}</div>
                          {row.tdsAmount > 0 && (
                            <div className="text-[10px] font-mono text-amber-700">TDS: {formatINR(row.tdsAmount)}</div>
                          )}
                        </div>
                      </div>
                      <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                        <span>Site: <strong className="text-slate-800">{row.siteName || '—'}</strong></span>
                        <span>From: <strong className="text-slate-800">{row.paidFrom}</strong></span>
                      </div>
                      {row.remarks && row.remarks !== '—' && (
                        <p className="text-[11px] text-slate-600 break-words">{row.remarks}</p>
                      )}
                      {row.raw && canModifyRecord(row.raw) && (
                        <div className="flex items-center justify-end gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => openEditPaymentModal(row.raw)}
                            className="h-8 px-2.5 flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50/70 border border-amber-200 rounded-md cursor-pointer"
                          >
                            <Edit2 size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteAdvExpTarget({
                                id: row.entryId,
                                label: `Advance ${row.transactionNo || ''} (${row.subcontractorName})`,
                                amount: row.amount
                              })
                            }
                            className="h-8 px-2.5 flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50/70 border border-red-200 rounded-md cursor-pointer"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Txn #</th>
                    <th className="px-3 py-2.5">Sub-Contractor</th>
                    <th className="px-3 py-2.5">Site</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5">Paid From</th>
                    <th className="px-3 py-2.5">Remarks</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">TDS</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Net Paid</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {monthlyAdvanceRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-500">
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
                        <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{row.siteName || '—'}</td>
                        <td className="px-3 py-2.5 text-slate-700">{row.category}</td>
                        <td className="px-3 py-2.5 text-slate-700">{row.paidFrom}</td>
                        <td className="px-3 py-2.5 text-slate-600 max-w-[240px] break-words">{row.remarks}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-amber-700 whitespace-nowrap">
                          {row.tdsAmount > 0 ? formatINR(row.tdsAmount) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {formatINR(row.amount)}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          {row.raw && canModifyRecord(row.raw) && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditPaymentModal(row.raw)}
                                className="p-1 text-amber-600 hover:bg-amber-50 rounded"
                                title="Edit advance"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteAdvExpTarget({
                                    id: row.entryId,
                                    label: `Advance ${row.transactionNo || ''} (${row.subcontractorName})`,
                                    amount: row.amount
                                  })
                                }
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                                title="Delete advance"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            </>
          )}

          {/* 3. MONTHLY BILLS TAB */}
          {activeMonthlyTab === 'bills' && (
            <>
              <div className="md:hidden divide-y divide-slate-100">
                {monthlyBillRows.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-slate-500">
                    No sub-contractor bills entered for {formatMonthTitle(selectedMonth)}. Click <strong>Add Sub-Contractor Bill</strong> to record one.
                  </div>
                ) : (
                  monthlyBillRows.map((bill) => {
                    const canEdit = canModifyRecord(bill)
                    return (
                      <div key={bill.id} className="p-3.5 space-y-2 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold text-slate-900 truncate">{bill.subcontractorName}</span>
                              <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold border ${
                                bill.status === 'Paid'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : bill.status === 'Approved'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}>
                                {bill.status || 'Pending'}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                              {formatDisplayDate(bill.date)}{bill.billNo ? ` · #${bill.billNo}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-sm font-bold font-mono text-slate-900">{formatINR(bill.amount)}</div>
                            {Number(bill.gstAmount) > 0 && (
                              <div className="text-[10px] font-mono text-slate-500">incl. GST {formatINR(bill.gstAmount)}</div>
                            )}
                          </div>
                        </div>

                        <div className="text-xs text-slate-700 break-words">
                          <span className="font-medium">{bill.siteName || 'General'}</span>
                          {(bill.description || bill.remarks) && (
                            <span className="text-slate-500 block text-[11px]">{bill.description || bill.remarks}</span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
                          <span className="truncate">Paid by: <strong className="text-slate-800">{resolveBillPaidByDisplay(bill)}</strong></span>
                          {canEdit && (
                            <div className="flex items-center gap-1 shrink-0">
                              {bill.status !== 'Paid' && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkBillStatus(bill, 'Paid')}
                                  className="h-8 px-2 flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md cursor-pointer"
                                  title="Mark as Paid"
                                >
                                  <CheckCircle2 size={12} /> Paid
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditBillModal(bill)}
                                className="h-8 w-8 flex items-center justify-center text-amber-600 hover:bg-amber-50 rounded-md border border-slate-200 cursor-pointer"
                                title="Edit Bill"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(bill)}
                                className="h-8 w-8 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-md border border-slate-200 cursor-pointer"
                                title="Delete Bill"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Bill No</th>
                    <th className="px-3 py-2.5">Sub-Contractor</th>
                    <th className="px-3 py-2.5">Site / Description</th>
                    <th className="px-3 py-2.5">Paid By</th>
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
                      <td colSpan={10} className="py-10 text-center text-slate-500">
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
                          <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">
                            {resolveBillPaidByDisplay(bill)}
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
            </>
          )}

          {/* 4. MONTHLY PAYMENTS & RECONCILIATION TAB */}
          {activeMonthlyTab === 'payments' && (
            <div className="divide-y divide-slate-200">
              {/* Cumulative Site-Wise Settlement Ledger (multi-site safe!) */}
              {filteredSiteLedger.length > 0 && (
                <div className="p-3 sm:p-4 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 font-heading">
                        Site-Wise Balance &amp; Settlement Ledger (All Dates)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Tracks earned wages + billed amounts per site independently so you can settle one completed site while another stays open.
                      </p>
                    </div>
                  </div>
                  <div className="md:hidden space-y-2.5">
                    {filteredSiteLedger.map((sRow) => (
                      <div key={sRow.key} className="rounded-xl border border-slate-200 p-3 space-y-2 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">{sRow.contractorName}</div>
                            <div className="text-xs font-semibold text-blue-700 truncate">{sRow.siteName}</div>
                          </div>
                          <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                            sRow.isSettled || (sRow.totalPayable > 0 && sRow.balance <= 0)
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}>
                            {sRow.isSettled ? 'Settled' : sRow.balance <= 0 && sRow.totalPayable > 0 ? 'Cleared' : 'Open'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-slate-50/70 rounded-lg p-2 border border-slate-100">
                          <div>
                            <span className="block text-[9.5px] text-slate-500 uppercase">Wages+Bills</span>
                            <span className="font-mono font-semibold text-slate-800">{formatINR(sRow.wages + sRow.billed)}</span>
                          </div>
                          <div>
                            <span className="block text-[9.5px] text-slate-500 uppercase">Adv + Paid</span>
                            <span className="font-mono font-semibold text-blue-700">{formatINR(sRow.advances + sRow.netPaid)}</span>
                          </div>
                          <div className="text-right">
                            <span className="block text-[9.5px] text-slate-500 uppercase">Balance</span>
                            <span className={`font-mono font-bold ${sRow.balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                              {formatINR(sRow.balance)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openPaymentModal({
                              subcontractorName: sRow.contractorName,
                              siteName: sRow.siteName,
                              grossAmount: sRow.balance > 0 ? sRow.balance : '',
                              isSiteSettlement: sRow.balance > 0
                            })
                          }
                          className="h-9 w-full rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold cursor-pointer"
                        >
                          {sRow.balance > 0 ? `Settle Site (${formatINR(sRow.balance)})` : 'Record Payment'}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          <th className="px-3 py-2">Sub-Contractor</th>
                          <th className="px-3 py-2">Site</th>
                          <th className="px-3 py-2 text-right">Wages</th>
                          <th className="px-3 py-2 text-right">Billed</th>
                          <th className="px-3 py-2 text-right">Advances</th>
                          <th className="px-3 py-2 text-right">Gross Paid</th>
                          <th className="px-3 py-2 text-right">TDS</th>
                          <th className="px-3 py-2 text-right">Net Paid</th>
                          <th className="px-3 py-2 text-right">Site Balance</th>
                          <th className="px-3 py-2 text-center">Status</th>
                          <th className="px-3 py-2 text-center">Settle</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSiteLedger.map((sRow) => (
                          <tr key={sRow.key} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2 font-semibold text-slate-900">{sRow.contractorName}</td>
                            <td className="px-3 py-2 font-medium text-blue-700">{sRow.siteName}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-700">{formatINR(sRow.wages)}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-700">{formatINR(sRow.billed)}</td>
                            <td className="px-3 py-2 text-right font-mono text-emerald-700">{formatINR(sRow.advances)}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-800">{formatINR(sRow.grossPaid)}</td>
                            <td className="px-3 py-2 text-right font-mono text-amber-700">
                              {sRow.tds > 0 ? formatINR(sRow.tds) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-blue-700">{formatINR(sRow.netPaid)}</td>
                            <td className={`px-3 py-2 text-right font-mono font-bold ${
                              sRow.balance > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }`}>
                              {formatINR(sRow.balance)}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold border ${
                                sRow.isSettled || (sRow.totalPayable > 0 && sRow.balance <= 0)
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}>
                                {sRow.isSettled ? 'Settled' : sRow.balance <= 0 && sRow.totalPayable > 0 ? 'Cleared' : 'Open'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  openPaymentModal({
                                    subcontractorName: sRow.contractorName,
                                    siteName: sRow.siteName,
                                    grossAmount: sRow.balance > 0 ? sRow.balance : '',
                                    isSiteSettlement: sRow.balance > 0
                                  })
                                }
                                className="h-7 px-2.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold cursor-pointer"
                              >
                                {sRow.balance > 0 ? 'Settle Site' : 'Pay'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {contractorLedgerSummary.length > 0 && (
                <div className="p-3 sm:p-4 bg-white">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 font-heading mb-2.5">
                    Contractor-Wise Settlement Summary — {formatMonthTitle(selectedMonth)}
                  </h3>
                  <div className="md:hidden space-y-2.5">
                    {contractorLedgerSummary.map((row) => (
                      <div key={row.name} className="rounded-xl border border-slate-200 p-3 space-y-2 bg-white">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">{row.name}</span>
                          <span className={`text-sm font-bold font-mono shrink-0 ${row.balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            Due: {formatINR(row.balance)}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50/70 rounded-lg p-2 border border-slate-100">
                          <div>
                            <span className="block text-[9.5px] text-slate-500 uppercase">Wages+Bills</span>
                            <span className="font-mono font-semibold text-slate-800">{formatINR(row.wages + row.billed)}</span>
                          </div>
                          <div>
                            <span className="block text-[9.5px] text-slate-500 uppercase">Expenses</span>
                            <span className="font-mono font-semibold text-rose-700">{formatINR(row.expense)}</span>
                          </div>
                          <div className="text-right">
                            <span className="block text-[9.5px] text-slate-500 uppercase">Adv+Paid</span>
                            <span className="font-mono font-semibold text-blue-700">{formatINR(row.advance + row.paid)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          <th className="px-3 py-2">Sub-Contractor</th>
                          <th className="px-3 py-2 text-right">Att. Wages</th>
                          <th className="px-3 py-2 text-right">Billed</th>
                          <th className="px-3 py-2 text-right">Site Expenses</th>
                          <th className="px-3 py-2 text-right">Advances</th>
                          <th className="px-3 py-2 text-right">Gross Settled</th>
                          <th className="px-3 py-2 text-right">TDS</th>
                          <th className="px-3 py-2 text-right">Net Paid</th>
                          <th className="px-3 py-2 text-right">Net Balance Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {contractorLedgerSummary.map((row) => (
                          <tr key={row.name}>
                            <td className="px-3 py-2 font-semibold text-slate-900">{row.name}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-700">{formatINR(row.wages)}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatINR(row.billed)}</td>
                            <td className="px-3 py-2 text-right font-mono text-rose-700">{formatINR(row.expense)}</td>
                            <td className="px-3 py-2 text-right font-mono text-emerald-700">{formatINR(row.advance)}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-800">{formatINR(row.grossPaid)}</td>
                            <td className="px-3 py-2 text-right font-mono text-amber-700">
                              {row.tds > 0 ? formatINR(row.tds) : '—'}
                            </td>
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

              <div className="md:hidden divide-y divide-slate-100">
                {monthlyPaymentRows.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-slate-500">
                    No sub-contractor payments recorded for {formatMonthTitle(selectedMonth)}.
                  </div>
                ) : (
                  monthlyPaymentRows.map((row) => (
                    <div key={row.id} className="p-3.5 space-y-2 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-bold text-slate-900 truncate">{row.subcontractorName}</span>
                            <span className={`inline-flex rounded border px-1.5 py-0.2 text-[10px] font-bold ${
                              row.source === 'Direct Payment'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}>
                              {row.source}
                            </span>
                            {row.isSiteSettlement && (
                              <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 text-[10px] font-bold text-emerald-700">
                                Settled
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {formatDisplayDate(row.date)} · {row.refNo}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold font-mono text-blue-700">{formatINR(row.amount)}</div>
                          {row.tdsAmount > 0 && (
                            <div className="text-[10px] font-mono text-amber-700">
                              TDS: {formatINR(row.tdsAmount)} {row.tdsPercent > 0 ? `(${row.tdsPercent}%)` : ''}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                        <span>Site: <strong className="text-slate-800">{row.siteName || '—'}</strong></span>
                        <span>By: <strong className="text-slate-800">{row.paidBy}</strong></span>
                      </div>
                      {row.remarks && row.remarks !== '—' && (
                        <p className="text-[11px] text-slate-600 break-words">{row.remarks}</p>
                      )}
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        {row.raw && canModifyRecord(row.raw) ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditPaymentModal(row.raw)}
                              className="h-8 px-2.5 flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50/70 border border-amber-200 rounded-md cursor-pointer"
                            >
                              <Edit2 size={12} /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteAdvExpTarget({
                                  id: row.entryId,
                                  label: `Payment ${row.refNo || ''} (${row.subcontractorName})`,
                                  amount: row.amount
                                })
                              }
                              className="h-8 px-2.5 flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50/70 border border-red-200 rounded-md cursor-pointer"
                            >
                              <Trash2 size={12} /> Delete
                            </button>
                          </>
                        ) : (
                          <span className="text-[10px] text-slate-400">Bill Tab</span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                      <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Source</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Ref / Txn #</th>
                      <th className="px-3 py-2.5">Sub-Contractor</th>
                      <th className="px-3 py-2.5">Site</th>
                      <th className="px-3 py-2.5">Paid By / Mode</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Gross</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">TDS</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Net Paid</th>
                      <th className="px-3 py-2.5">Remarks</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {monthlyPaymentRows.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-10 text-center text-slate-500">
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
                            <span className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold ${
                              row.source === 'Direct Payment'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}>
                              {row.source}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">{row.refNo}</td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">{row.subcontractorName}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="font-medium text-slate-700">{row.siteName || '—'}</span>
                            {row.isSiteSettlement && (
                              <span className="ml-1.5 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700">
                                Settled
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{row.paidBy}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                            {formatINR(row.grossAmount ?? row.amount)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-amber-700 whitespace-nowrap">
                            {row.tdsAmount > 0 ? (
                              <span>
                                {formatINR(row.tdsAmount)}
                                {row.tdsPercent > 0 ? (
                                  <span className="text-[10px] text-slate-500 ml-1">({row.tdsPercent}%)</span>
                                ) : null}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-blue-700 whitespace-nowrap">
                            {formatINR(row.amount)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 max-w-[220px] break-words">{row.remarks}</td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {row.raw && canModifyRecord(row.raw) ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditPaymentModal(row.raw)}
                                  className="p-1 text-amber-600 hover:bg-amber-50 rounded"
                                  title="Edit payment"
                                >
                                  <Edit2 size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteAdvExpTarget({
                                      id: row.entryId,
                                      label: `Payment ${row.refNo || ''} (${row.subcontractorName})`,
                                      amount: row.amount
                                    })
                                  }
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  title="Delete payment"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400">Bill Tab</span>
                            )}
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
        <form onSubmit={handleBillSubmit} className="p-4 sm:p-6 space-y-4 bg-white">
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
                  className={`min-h-10 sm:h-9 px-2 py-1.5 rounded-md border text-xs font-bold font-heading transition-all cursor-pointer leading-tight ${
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
                Paid By (Organisation Employee / Company Account)
              </label>
              <select
                value={billForm.paidBySelect}
                onChange={(e) => setBillForm((p) => ({ ...p, paidBySelect: e.target.value }))}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
              >
                <option value="">Not Paid Yet / Unassigned</option>
                <optgroup label="Company Accounts">
                  {companyAccountsList.map((acct) => (
                    <option key={`company:${acct}`} value={`company:${acct}`}>
                      Company Account — {acct}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Organisation Employees (Paid Out-of-Pocket)">
                  {(employees || [])
                    .filter((emp) => (emp.status || 'Active') !== 'Inactive' && emp.name)
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((emp) => (
                      <option key={`emp:${emp.id}`} value={`emp:${emp.id}`}>
                        {emp.name}
                      </option>
                    ))}
                </optgroup>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Work Description / Remarks
              </label>
              <input
                type="text"
                value={billForm.description}
                onChange={(e) => setBillForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Summary of work completed, measurement, or food/fuel details"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
              />
            </div>

            {billForm.entryKind === 'expense' && (
              <div className="sm:col-span-2">
                <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/40 p-2.5 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(billForm.deductFromPayable)}
                    onChange={(e) => setBillForm((p) => ({ ...p, deductFromPayable: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    <strong className="block font-semibold text-slate-900">
                      Deduct from Sub-Contractor Total Payable
                    </strong>
                    <span className="text-[11px] text-slate-600">
                      Enable when company paid a non-salary/food expense on their behalf that must be subtracted from their final balance due.
                    </span>
                  </span>
                </label>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Amount</span>
            <span className="text-base font-bold font-mono text-slate-900">
              {formatINR((Number(billForm.baseAmount || 0) || 0) + (Number(billForm.gstAmount || 0) || 0))}
            </span>
          </div>

          <div className="border-t border-slate-200 pt-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              disabled={billSubmitting}
              onClick={() => setIsBillModalOpen(false)}
              className="h-10 sm:h-9 px-4 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={billSubmitting}
              className="h-10 sm:h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              {billSubmitting ? 'Saving...' : (editingBill ? 'Save Changes' : 'Save Entry')}
            </button>
          </div>
        </form>
      </Modal>

      {/* DIRECT PAYMENT & SITE SETTLEMENT MODAL */}
      <Modal
        isOpen={isPaymentModalOpen}
        onClose={() => !paymentSubmitting && setIsPaymentModalOpen(false)}
        title={editingPaymentEntry ? 'Edit Sub-Contractor Payment / Advance' : 'Record Sub-Contractor Payment / Advance'}
        size="2xl"
      >
        <form onSubmit={handlePaymentSubmit} className="p-4 sm:p-6 space-y-4 bg-white">
          {paymentError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-semibold text-red-700 flex items-center gap-2">
              <AlertCircle size={15} />
              <span>{paymentError}</span>
            </div>
          )}

          {/* Type Toggle: Payment vs Advance */}
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
              Transaction Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'payment', label: 'Sub-Contractor Payment (Expense)' },
                { id: 'advance', label: 'Sub-Contractor Advance' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentForm((p) => ({ ...p, entryKind: opt.id }))}
                  className={`min-h-10 sm:h-9 px-2 py-1.5 rounded-md border text-xs font-bold font-heading transition-all cursor-pointer leading-tight ${
                    paymentForm.entryKind === opt.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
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
                value={paymentForm.subcontractorName}
                onChange={(e) => {
                  const chosen = modalContractorOptions.find((o) => o.name === e.target.value)
                  const prof = contractorProfileByName.get(String(e.target.value || '').trim().toLowerCase())
                  setPaymentForm((p) => ({
                    ...p,
                    subcontractorId: chosen?.id || prof?.id || '',
                    subcontractorName: e.target.value,
                    tdsPercent: prof?.tdsPercent != null ? String(prof.tdsPercent) : '0'
                  }))
                }}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
              >
                <option value="">Select Sub-Contractor...</option>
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
                value={paymentForm.date}
                onChange={(e) => setPaymentForm((p) => ({ ...p, date: e.target.value }))}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 outline-none"
              />
            </div>
          </div>

          {/* Open Site Balances Chips for Multi-Site Settlement */}
          {selectedContractorSiteBalances.length > 0 && (
            <div className="rounded-xl border border-blue-200 bg-white p-3 space-y-2">
              <span className="block text-xs font-bold text-slate-700 font-heading">
                Active Sites for {paymentForm.subcontractorName} — Click a site to settle its balance separately:
              </span>
              <div className="flex flex-wrap gap-2">
                {selectedContractorSiteBalances.map((sb) => {
                  const isChosen =
                    paymentForm.siteName.trim().toLowerCase() === sb.siteName.toLowerCase()
                  return (
                    <button
                      key={sb.key}
                      type="button"
                      onClick={() =>
                        setPaymentForm((p) => ({
                          ...p,
                          siteName: sb.siteName,
                          grossAmount: sb.balance > 0 ? String(sb.balance) : p.grossAmount,
                          isSiteSettlement: sb.balance > 0
                        }))
                      }
                      className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isChosen
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      <span className="font-semibold">{sb.siteName}</span>
                      <span className={`font-mono text-[11px] ${isChosen ? 'text-blue-100' : sb.balance > 0 ? 'text-amber-700 font-bold' : 'text-emerald-700'}`}>
                        {sb.balance > 0 ? `Due ${formatINR(sb.balance)}` : sb.isSettled ? 'Settled' : formatINR(sb.balance)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Site / Project Being Paid For
              </label>
              <input
                type="text"
                list="subcontractor-site-options"
                value={paymentForm.siteName}
                onChange={(e) => setPaymentForm((p) => ({ ...p, siteName: e.target.value }))}
                placeholder="e.g. FinTech (or leave blank for general)"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Paid From / Paid By <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={paymentForm.paidBySelect}
                onChange={(e) => setPaymentForm((p) => ({ ...p, paidBySelect: e.target.value }))}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
              >
                <optgroup label="Company Accounts">
                  {companyAccountsList.map((acct) => (
                    <option key={`company:${acct}`} value={`company:${acct}`}>
                      Company Account — {acct}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Organisation Employee">
                  {(employees || [])
                    .filter((emp) => (emp.status || 'Active') !== 'Inactive' && emp.name)
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((emp) => (
                      <option key={`emp:${emp.id}`} value={`emp:${emp.id}`}>
                        {emp.name}
                      </option>
                    ))}
                </optgroup>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Gross Settlement Amount (₹) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={paymentForm.grossAmount}
                onChange={(e) => setPaymentForm((p) => ({ ...p, grossAmount: e.target.value }))}
                placeholder="0.00"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                TDS Deduction (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={paymentForm.tdsPercent}
                onChange={(e) => setPaymentForm((p) => ({ ...p, tdsPercent: e.target.value }))}
                placeholder="0"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Payment Mode
              </label>
              <select
                value={paymentForm.paymentMode}
                onChange={(e) => setPaymentForm((p) => ({ ...p, paymentMode: e.target.value }))}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
              >
                <option value="Bank Transfer">Bank Transfer / NEFT / IMPS</option>
                <option value="GPay / UPI">GPay / UPI</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                UTR / Reference No
              </label>
              <input
                type="text"
                value={paymentForm.referenceNo}
                onChange={(e) => setPaymentForm((p) => ({ ...p, referenceNo: e.target.value.toUpperCase() }))}
                placeholder="Optional UTR / Cheque No"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono uppercase focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={paymentForm.isSiteSettlement}
                  onChange={(e) => setPaymentForm((p) => ({ ...p, isSiteSettlement: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                <span>
                  Mark {paymentForm.siteName ? `"${paymentForm.siteName}"` : 'this site'} as Settled after completion
                </span>
              </label>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                Remarks / Settlement Note
              </label>
              <input
                type="text"
                value={paymentForm.remarks}
                onChange={(e) => setPaymentForm((p) => ({ ...p, remarks: e.target.value }))}
                placeholder="Final site settlement note or work milestone"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
              />
            </div>
          </div>

          {/* Live Gross / TDS / Net Payable Breakdown */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-center">
            <div>
              <span className="block text-[10px] font-semibold uppercase text-slate-500">Gross Settled</span>
              <span className="text-sm font-bold font-mono text-slate-900">{formatINR(paymentCalc.gross)}</span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase text-amber-700">
                TDS ({paymentCalc.tdsPct}%)
              </span>
              <span className="text-sm font-bold font-mono text-amber-700">-{formatINR(paymentCalc.tdsAmt)}</span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase text-emerald-700">Net Cash Paid</span>
              <span className="text-base font-bold font-mono text-emerald-700">{formatINR(paymentCalc.netAmt)}</span>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              disabled={paymentSubmitting}
              onClick={() => setIsPaymentModalOpen(false)}
              className="h-10 sm:h-9 px-4 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={paymentSubmitting}
              className="h-10 sm:h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              {paymentSubmitting ? 'Saving...' : 'Save Payment & Post to Register'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Payment / Advance Confirmation Modal */}
      {deleteAdvExpTarget && (
        <Modal
          isOpen={true}
          onClose={() => setDeleteAdvExpTarget(null)}
          title="Move Entry to Recently Deleted?"
          size="md"
        >
          <div className="p-5 space-y-4 bg-white">
            <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertCircle size={18} className="text-amber-600 shrink-0" />
              <span>
                Move <strong>{deleteAdvExpTarget.label}</strong> ({formatINR(deleteAdvExpTarget.amount)}) to{' '}
                <strong>Recently Deleted</strong>? You can restore it anytime within 30 days.
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteAdvExpTarget(null)}
                className="h-9 px-4 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAdvExp}
                className="h-9 px-5 rounded-md bg-red-600 hover:bg-red-700 text-white text-sm font-bold font-heading"
              >
                Move to Trash
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Recently Deleted (30-Day Restore) Modal */}
      {showRecentlyDeletedModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowRecentlyDeletedModal(false)}
          title="Recently Deleted Sub-Contractor Records (30 Days)"
          size="2xl"
        >
          <div className="p-5 space-y-4 bg-white">
            {deletedBills.length === 0 && deletedAdvExpEntries.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No deleted sub-contractor bills, expenses, payments, or advances in the last 30 days.
              </div>
            ) : (
              <div className="space-y-3 max-h-[60vh] overflow-y-auto">
                {deletedBills.map((item) => (
                  <div key={item.deletedDocId} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        {item.subcontractorName || '—'} · {item.entryKind === 'expense' ? 'Direct Expense' : `Bill ${item.billNo || ''}`}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Date: {formatDisplayDate(item.date)} · {item.siteName || 'General'} · Deleted by {item.deletedBy || 'User'}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-bold text-slate-900">{formatINR(item.amount)}</span>
                      <button
                        type="button"
                        disabled={restoringId === item.deletedDocId}
                        onClick={() => handleRestoreDeletedBill(item.deletedDocId)}
                        className="h-8 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw size={12} />
                        <span>{restoringId === item.deletedDocId ? 'Restoring...' : 'Restore'}</span>
                      </button>
                    </div>
                  </div>
                ))}

                {deletedAdvExpEntries.map((item) => (
                  <div key={item.deletedDocId} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        {item.subcontractorName || item.paidToCustomName || item.employeeName || '—'} · {item.category || item.type}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Date: {formatDisplayDate(item.date)} · {item.siteName || 'General'} · Deleted by {item.deletedBy || 'User'}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-bold text-slate-900">{formatINR(item.grossAmount ?? item.amount)}</span>
                      <button
                        type="button"
                        disabled={restoringId === item.deletedDocId}
                        onClick={() => handleRestoreAdvExp(item.deletedDocId)}
                        className="h-8 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw size={12} />
                        <span>{restoringId === item.deletedDocId ? 'Restoring...' : 'Restore'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowRecentlyDeletedModal(false)}
                className="h-9 px-5 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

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
