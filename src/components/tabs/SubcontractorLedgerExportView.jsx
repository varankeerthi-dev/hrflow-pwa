import React, { useState, useMemo, useRef } from 'react'
import { format, parseISO } from 'date-fns'
import { jsPDF } from 'jspdf'
import { resolveContractorDailyRate } from '../../hooks/useSubcontractors'
import {
  getAccountingEntryType,
  isSubcontractorCategory,
  effectiveAmount,
  resolveReportEntryDetails
} from '../../lib/advanceExpenseCategories'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  Filter,
  Loader2
} from 'lucide-react'

function formatAmount(val) {
  const num = Number(val || 0)
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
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

function formatMonthLabel(monthStr) {
  if (!monthStr) return ''
  try {
    const [y, m] = monthStr.split('-').map(Number)
    return format(new Date(y, m - 1, 1), 'MMMM yyyy')
  } catch {
    return monthStr
  }
}

function getTodayIso() {
  return new Date().toISOString().split('T')[0]
}

function getMonthStartIso(monthStr) {
  return `${monthStr}-01`
}

function getPrimarySiteName(raw) {
  const first = String(raw || '')
    .split(',')[0]
    .trim()
  return first || 'General'
}

function resolveContractorFromEntry(entry, knownContractorNameSet) {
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
  if (empName && knownContractorNameSet.has(empName.toLowerCase())) return empName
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

const SHEET_STYLE = {
  width: '210mm',
  minHeight: '297mm',
  padding: '12mm',
  backgroundColor: '#ffffff',
  color: '#000000',
  fontFamily: "'Roboto', sans-serif"
}

export default function SubcontractorLedgerExportView({
  onBack,
  orgName = 'Organisation',
  subcontractors = [],
  filterDropdownContractors = [],
  logs = [],
  bills = [],
  advExpEntries = [],
  employees = [],
  knownContractorNameSet,
  siteOptions = [],
  initialMonth,
  initialContractor = 'all'
}) {
  const ledgerSheetRef = useRef(null)

  const [contractorFilter, setContractorFilter] = useState(initialContractor || 'all')
  const [siteFilter, setSiteFilter] = useState('all')
  const [dateMode, setDateMode] = useState('monthly') // 'monthly' | 'custom' | 'single' | 'all'
  const [selectedMonth, setSelectedMonth] = useState(initialMonth || getTodayIso().slice(0, 7))
  const [fromDate, setFromDate] = useState(() => getMonthStartIso(initialMonth || getTodayIso().slice(0, 7)))
  const [toDate, setToDate] = useState(getTodayIso)
  const [singleDate, setSingleDate] = useState(getTodayIso)

  // Left-panel section checkmarks (when checked, that split table renders in the ledger)
  const [sections, setSections] = useState({
    siteSummary: false,
    billsAndWages: true,
    payments: true,
    expenses: true
  })

  const [printingState, setPrintingState] = useState(null) // null | 'pdf' | 'print'

  const contractorProfileByName = useMemo(() => {
    const map = new Map()
    subcontractors.forEach((s) => {
      if (s.name?.trim()) map.set(s.name.trim().toLowerCase(), s)
    })
    return map
  }, [subcontractors])

  const selectedProfile = useMemo(() => {
    if (contractorFilter === 'all') return null
    return contractorProfileByName.get(contractorFilter.trim().toLowerCase()) || null
  }, [contractorFilter, contractorProfileByName])

  const allSitesList = useMemo(() => {
    const set = new Set(siteOptions.filter(Boolean))
    logs.forEach((l) => l.remarks && set.add(getPrimarySiteName(l.remarks)))
    bills.forEach((b) => b.siteName && set.add(b.siteName.trim()))
    advExpEntries.forEach((e) => {
      if (e.siteName) set.add(String(e.siteName).trim())
      if (e.settledSiteName) set.add(String(e.settledSiteName).trim())
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [siteOptions, logs, bills, advExpEntries])

  const matchesDate = useMemo(() => {
    return (dateStr) => {
      const d = String(dateStr || '').slice(0, 10)
      if (!d) return false
      if (dateMode === 'all') return true
      if (dateMode === 'monthly') return d.startsWith(selectedMonth)
      if (dateMode === 'single') return d === singleDate
      if (dateMode === 'custom') {
        if (fromDate && d < fromDate) return false
        if (toDate && d > toDate) return false
        return true
      }
      return true
    }
  }, [dateMode, selectedMonth, singleDate, fromDate, toDate])

  const matchesContractorAndSite = useMemo(() => {
    return (cName, sName) => {
      if (contractorFilter !== 'all') {
        if (String(cName || '').trim().toLowerCase() !== contractorFilter.trim().toLowerCase()) {
          return false
        }
      }
      if (siteFilter !== 'all') {
        if (String(sName || 'General').trim().toLowerCase() !== siteFilter.trim().toLowerCase()) {
          return false
        }
      }
      return true
    }
  }, [contractorFilter, siteFilter])

  const resolveEmployeeOrAcctName = useMemo(() => {
    return (b) => {
      if (b.paidByEmployeeName) return b.paidByEmployeeName
      if (b.paidByEmployeeId) {
        const emp = employees.find((e) => e.id === b.paidByEmployeeId)
        if (emp?.name) return emp.name
      }
      if (b.companyAccount) return b.companyAccount
      if (b.paymentMode) return b.paymentMode
      return '—'
    }
  }, [employees])

  // 1. Attendance Wages + Vendor Bills
  const wageAndBillRows = useMemo(() => {
    const attRows = logs
      .filter((l) => matchesDate(l.date))
      .map((l) => {
        const siteName = getPrimarySiteName(l.remarks)
        const prof = contractorProfileByName.get(String(l.subcontractorName || '').trim().toLowerCase())
        const rate = Number(l.dailyRate) > 0 ? Number(l.dailyRate) : resolveContractorDailyRate(prof, l.remarks)
        const manpower = l.contractorType === 'company' ? Math.max(1, Number(l.manpowerCount || 1)) : 1
        const wage = Number((manpower * rate).toFixed(2))
        return {
          id: `wage_${l.id}`,
          date: l.date,
          kind: 'Attendance Wage',
          refNo: `${manpower} MP × ${formatAmount(rate)}`,
          contractorName: l.subcontractorName || '—',
          siteName,
          paidBy: '—',
          amount: wage
        }
      })
      .filter((r) => r.amount > 0 && matchesContractorAndSite(r.contractorName, r.siteName))

    const billRows = bills
      .filter((b) => b.entryKind !== 'expense' && matchesDate(b.date))
      .map((b) => ({
        id: `bill_${b.id}`,
        date: b.date,
        kind: `Bill (${b.status || 'Pending'})`,
        refNo: b.billNo || 'BILL',
        contractorName: b.subcontractorName || '—',
        siteName: b.siteName || 'General',
        paidBy: resolveEmployeeOrAcctName(b),
        amount: Number(b.amount || 0),
        isPaidBill: b.status === 'Paid'
      }))
      .filter((r) => matchesContractorAndSite(r.contractorName, r.siteName))

    return [...attRows, ...billRows].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
  }, [logs, bills, matchesDate, matchesContractorAndSite, contractorProfileByName, resolveEmployeeOrAcctName])

  // Unified Payments (combines Advances & Settlements with a clear Type column)
  const paymentRows = useMemo(() => {
    const txRows = advExpEntries
      .filter((entry) => matchesDate(entry.date))
      .map((entry) => {
        const details = resolveReportEntryDetails(entry, employees, advExpEntries)
        const cName = resolveContractorFromEntry(entry, knownContractorNameSet)
        const entryKind = getAccountingEntryType(entry) // 'Advance' | 'Expense'
        const isSubCat = isSubcontractorCategory(details.displayCategory || entry.category)
        const isMatch =
          entryKind === 'Advance'
            ? isSubCat || Boolean(cName && knownContractorNameSet.has(cName.toLowerCase()))
            : isSubCat
        const sName = entry.settledSiteName || entry.siteName || entry.project || 'General'
        return { entry, details, cName, sName, entryKind, isMatch }
      })
      .filter((item) => item.isMatch && matchesContractorAndSite(item.cName || item.details.displayEmployeeName, item.sName))
      .map(({ entry, details, cName, sName, entryKind }) => {
        const netAmt = effectiveAmount(entry)
        const tdsAmt = Number(entry.tdsAmount || 0)
        const grossAmt = entry.grossAmount != null ? Number(entry.grossAmount) : netAmt + tdsAmt
        const isAdvance = entryKind === 'Advance'
        return {
          id: `pay_${entry.id}`,
          date: entry.date,
          refNo: entry.transactionNo || entry.referenceNo || '—',
          contractorName: cName || details.displayEmployeeName || '—',
          paymentKind: isAdvance ? 'Advance' : 'Settlement',
          siteName: sName,
          paidBy:
            entry.paymentSource === 'company_account' || entry.isCompanyAccountAdvance
              ? entry.companyAccount || entry.paidFromAccount || 'Company Account'
              : isAdvance
                ? details.displayGivenBy || entry.paidByName || '—'
                : details.displayEmployeeName || entry.paidByName || '—',
          grossAmount: grossAmt,
          tdsPercent: Number(entry.tdsPercent || 0),
          tdsAmount: tdsAmt,
          netAmount: netAmt,
          remarks: details.displayRemarks || entry.remarks || entry.reason || '—'
        }
      })

    const paidBillRows = bills
      .filter((b) => b.entryKind !== 'expense' && b.status === 'Paid' && matchesDate(b.paymentDate || b.date))
      .filter((b) => matchesContractorAndSite(b.subcontractorName, b.siteName || 'General'))
      .map((b) => ({
        id: `pb_${b.id}`,
        date: b.paymentDate || b.date,
        refNo: b.billNo || 'BILL',
        contractorName: b.subcontractorName || '—',
        paymentKind: 'Settlement',
        siteName: b.siteName || 'General',
        paidBy: resolveEmployeeOrAcctName(b),
        grossAmount: Number(b.amount || 0),
        tdsPercent: 0,
        tdsAmount: 0,
        netAmount: Number(b.amount || 0),
        remarks: b.description || b.remarks || 'Settled Bill'
      }))

    return [...txRows, ...paidBillRows].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
  }, [advExpEntries, bills, matchesDate, matchesContractorAndSite, employees, knownContractorNameSet, resolveEmployeeOrAcctName])

  // Expenses (Direct Site Expenses + Log Food/Petrol Allowances)
  const expenseRows = useMemo(() => {
    const directExpenses = bills
      .filter((b) => b.entryKind === 'expense' && matchesDate(b.date))
      .filter((b) => matchesContractorAndSite(b.subcontractorName, b.siteName || 'General'))
      .map((b) => ({
        id: `exp_${b.id}`,
        date: b.date,
        contractorName: b.subcontractorName || '—',
        source: b.category || 'Direct Expense',
        siteName: b.siteName || 'General',
        paidBy: resolveEmployeeOrAcctName(b),
        details: b.description || b.remarks || b.billNo || '—',
        deductFromPayable: Boolean(b.deductFromPayable),
        amount: Number(b.amount || 0)
      }))

    const logAllowances = logs
      .filter((l) => matchesDate(l.date))
      .map((l) => {
        const food = Number(l.foodAllowanceAmount || 0)
        const petrol = Number(l.petrolAllowanceAmount || 0)
        const total = food + petrol
        const parts = []
        if (l.foodAllowance && food > 0) parts.push(`Food ${formatAmount(food)}`)
        if (l.petrolAllowance && petrol > 0) parts.push(`Petrol ${formatAmount(petrol)}`)
        return {
          id: `logexp_${l.id}`,
          date: l.date,
          contractorName: l.subcontractorName || '—',
          source: 'Site Allowance',
          siteName: getPrimarySiteName(l.remarks),
          paidBy: 'Attendance Log',
          details: parts.join(' + ') || 'Site Allowance',
          deductFromPayable: Boolean(l.deductAllowancesFromPayable),
          amount: total
        }
      })
      .filter((r) => r.amount > 0 && matchesContractorAndSite(r.contractorName, r.siteName))

    return [...directExpenses, ...logAllowances].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
  }, [bills, logs, matchesDate, matchesContractorAndSite, resolveEmployeeOrAcctName])

  // Optional Site-Wise Summary inside filtered period
  const siteSummaryRows = useMemo(() => {
    const map = new Map()
    const ensure = (cName, sName) => {
      const c = String(cName || '—').trim()
      const s = String(sName || 'General').trim() || 'General'
      const key = `${c.toLowerCase()}__${s.toLowerCase()}`
      if (!map.has(key)) {
        map.set(key, {
          key,
          contractorName: c,
          siteName: s,
          payable: 0,
          expenses: 0,
          deductibleExpenses: 0,
          grossPaid: 0,
          tds: 0,
          netPaid: 0
        })
      }
      return map.get(key)
    }

    wageAndBillRows.forEach((r) => {
      ensure(r.contractorName, r.siteName).payable += r.amount
    })
    expenseRows.forEach((r) => {
      const row = ensure(r.contractorName, r.siteName)
      row.expenses += r.amount
      if (r.deductFromPayable) row.deductibleExpenses += r.amount
    })
    paymentRows.forEach((r) => {
      const row = ensure(r.contractorName, r.siteName)
      row.grossPaid += r.grossAmount
      row.tds += r.tdsAmount
      row.netPaid += r.netAmount
    })

    return Array.from(map.values())
      .map((r) => ({
        ...r,
        balance: Number((r.payable - r.grossPaid - r.deductibleExpenses).toFixed(2))
      }))
      .sort((a, b) => a.contractorName.localeCompare(b.contractorName))
  }, [wageAndBillRows, expenseRows, paymentRows])

  const ledgerTotals = useMemo(() => {
    const totalPayable = wageAndBillRows.reduce((s, r) => s + r.amount, 0)
    const totalExpenses = expenseRows.reduce((s, r) => s + r.amount, 0)
    const totalDeductibleExpenses = expenseRows.reduce((s, r) => s + (r.deductFromPayable ? r.amount : 0), 0)
    const totalPayGross = paymentRows.reduce((s, r) => s + r.grossAmount, 0)
    const totalPayNet = paymentRows.reduce((s, r) => s + r.netAmount, 0)
    const totalTds = paymentRows.reduce((s, r) => s + r.tdsAmount, 0)
    const balanceDue = Number((totalPayable - totalPayGross - totalDeductibleExpenses).toFixed(2))
    return {
      totalPayable,
      totalExpenses,
      totalDeductibleExpenses,
      totalPayGross,
      totalPayNet,
      totalTds,
      balanceDue
    }
  }, [wageAndBillRows, expenseRows, paymentRows])

  const periodTitle = useMemo(() => {
    if (dateMode === 'monthly') return `Month: ${formatMonthLabel(selectedMonth)}`
    if (dateMode === 'single') return `Date: ${formatDateText(singleDate)}`
    if (dateMode === 'custom') return `${formatDateText(fromDate)} to ${formatDateText(toDate)}`
    return 'All Recorded Dates'
  }, [dateMode, selectedMonth, singleDate, fromDate, toDate])

  const stepMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number)
    const d = new Date(y, m - 1 + delta, 1)
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  const toggleSection = (key) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleDownloadPdf = async () => {
    if (!ledgerSheetRef.current) return
    setPrintingState('pdf')
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready
      }
      const { default: html2canvas } = await import('html2canvas-pro')
      const canvas = await html2canvas(ledgerSheetRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        allowTaint: true,
        logging: false
      })

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      })

      const pageWidth = 210
      const pageHeight = 297
      const imgWidth = pageWidth
      const imgHeight = (canvas.height * imgWidth) / canvas.width
      const imgData = canvas.toDataURL('image/png')

      let heightLeft = imgHeight
      let position = 0

      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight)
      heightLeft -= pageHeight

      while (heightLeft > 1) {
        position = heightLeft - imgHeight
        pdf.addPage()
        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight)
        heightLeft -= pageHeight
      }

      const safeName = (contractorFilter === 'all' ? 'All_Subcontractors' : contractorFilter)
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
      const safeSite = siteFilter !== 'all' ? `_${siteFilter.replace(/[^a-zA-Z0-9_-]+/g, '_')}` : ''
      const safePeriod =
        dateMode === 'monthly'
          ? selectedMonth
          : dateMode === 'single'
            ? singleDate
            : dateMode === 'custom'
              ? `${fromDate}_to_${toDate}`
              : 'All_Dates'

      pdf.save(`Subcontractor_Ledger_${safeName}${safeSite}_${safePeriod}.pdf`)
    } catch (err) {
      console.error('Failed to export A4 PDF ledger:', err)
      alert(err.message || 'Failed to generate A4 PDF ledger')
    } finally {
      setPrintingState(null)
    }
  }

  const handlePrintLedger = async () => {
    setPrintingState('print')
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
      window.print()
    } finally {
      setPrintingState(null)
    }
  }

  return (
    <div className="flex flex-col lg:flex-row h-full bg-white overflow-y-auto lg:overflow-hidden">
      <style>{`@media print { @page { size: A4 portrait; margin: 8mm; } }`}</style>

      {/* LEFT PANEL: React Filters, Split Section Checkmarks, Download A4 PDF */}
      <aside className="no-print w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white p-3.5 sm:p-4 space-y-3.5 sm:space-y-4 lg:overflow-y-auto font-body">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Filter size={15} className="text-slate-900" />
            <h2 className="text-sm font-bold text-slate-900 font-heading">Ledger Filters &amp; PDF</h2>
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

        {/* Sub-Contractor & Site Select */}
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
              Sub-Contractor
            </label>
            <select
              value={contractorFilter}
              onChange={(e) => setContractorFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus-visible:ring-1 focus-visible:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Sub-Contractors ({filterDropdownContractors.length})</option>
              {filterDropdownContractors.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
              Site / Project
            </label>
            <select
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus-visible:ring-1 focus-visible:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Sites ({allSitesList.length})</option>
              {allSitesList.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Period Mode Selector */}
        <div className="border-t border-slate-200 pt-3 space-y-2.5">
          <label className="block text-sm font-medium text-slate-800 font-body">
            Date / Period Filter
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {[
              { id: 'monthly', label: 'Monthly' },
              { id: 'custom', label: 'Custom Dates' },
              { id: 'single', label: 'Single Date' },
              { id: 'all', label: 'All Dates' }
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setDateMode(m.id)}
                className={`h-8 rounded-md border text-xs font-bold font-heading cursor-pointer ${
                  dateMode === m.id
                    ? 'bg-slate-900 text-white border-slate-900'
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
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none"
                />
              </div>
              <div>
                <span className="block text-[11px] font-medium text-slate-600 mb-1">To</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800 outline-none"
                />
              </div>
            </div>
          )}

          {dateMode === 'single' && (
            <input
              type="date"
              value={singleDate}
              onChange={(e) => setSingleDate(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs font-mono text-slate-800 outline-none"
            />
          )}
        </div>

        {/* Include Split Sections Checkboxes */}
        <div className="border-t border-slate-200 pt-3 space-y-2">
          <span className="block text-sm font-medium text-slate-800 font-body">
            Include Ledger Tables
          </span>
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
            {[
              { key: 'payments', label: 'Payments (Advances & Settlements)', count: paymentRows.length },
              { key: 'expenses', label: 'Expenses', count: expenseRows.length },
              { key: 'billsAndWages', label: 'Wages & Bills', count: wageAndBillRows.length },
              { key: 'siteSummary', label: 'Site-Wise Summary', count: siteSummaryRows.length }
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-2 py-1 text-xs font-medium text-slate-800 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={sections[item.key]}
                    onChange={() => toggleSection(item.key)}
                    className="h-4 w-4 rounded border-slate-300 text-slate-900"
                  />
                  <span>{item.label}</span>
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-700">
                  {item.count}
                </span>
              </label>
            ))}
          </div>
        </div>

        {/* Download & Print Buttons */}
        <div className="border-t border-slate-200 pt-3 space-y-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={Boolean(printingState)}
            className="h-9 w-full rounded-md bg-slate-900 hover:bg-black text-white text-xs font-bold font-heading flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 transition-all"
          >
            {printingState === 'pdf' ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Download size={14} />
            )}
            <span>{printingState === 'pdf' ? 'Printing PDF...' : 'Download A4 Portrait PDF'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintLedger}
            disabled={Boolean(printingState)}
            className="h-9 w-full rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold font-heading flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 transition-all"
          >
            {printingState === 'print' ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Printer size={14} />
            )}
            <span>{printingState === 'print' ? 'Printing PDF...' : 'Print A4 Portrait'}</span>
          </button>
        </div>
      </aside>

      {/* RIGHT PANE: STRICT ROBOTO + MONOCHROME BLACK A4 PORTRAIT SHEET */}
      <div className="flex-1 bg-slate-100 p-3 sm:p-6 overflow-x-auto lg:overflow-auto relative">
        <div className="no-print lg:hidden mb-2 flex items-center justify-between text-[11px] font-medium text-slate-600 px-1">
          <span>A4 Portrait Print Preview</span>
          <span>Swipe sideways to view full width →</span>
        </div>
        {printingState && (
          <div className="no-print sticky top-3 z-30 mx-auto mb-3 w-fit rounded-full border border-slate-900 bg-black px-4 py-1.5 text-white shadow-lg flex items-center gap-2.5 text-xs font-semibold animate-in fade-in duration-150">
            <Loader2 size={13} className="animate-spin" />
            <span>Printing PDF...</span>
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
          </div>
        )}
        <div
          ref={ledgerSheetRef}
          id="subcontractor-ledger-a4-sheet"
          className="print-area mx-auto shadow-md"
          style={SHEET_STYLE}
        >
          {/* Sheet Header */}
          <div
            style={{
              borderBottom: '2px solid rgba(0, 0, 0, 0.9)',
              paddingBottom: '10px',
              marginBottom: '12px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'rgba(0, 0, 0, 1)', letterSpacing: '-0.01em' }}>
                {orgName}
              </div>
              <div style={{ fontSize: '11px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.65)', letterSpacing: '0.08em', textTransform: 'uppercase', marginTop: '2px' }}>
                Sub-Contractor Financial Ledger
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)' }}>
                {periodTitle}
              </div>
              <div style={{ fontSize: '10px', fontWeight: 400, color: 'rgba(0, 0, 0, 0.55)', marginTop: '2px' }}>
                Generated: {format(new Date(), 'dd MMM yyyy, hh:mm a')} · A4 Portrait
              </div>
            </div>
          </div>

          {/* Party / Scope Details Strip — Single-Line Sub-Contractor Name at Top */}
          <div
            style={{
              border: '1px solid rgba(0, 0, 0, 0.2)',
              padding: '8px 10px',
              marginBottom: '12px'
            }}
          >
            <div
              style={{
                borderBottom: '1px solid rgba(0, 0, 0, 0.12)',
                paddingBottom: '6px',
                marginBottom: '6px',
                display: 'flex',
                alignItems: 'baseline',
                gap: '8px',
                whiteSpace: 'nowrap',
                overflow: 'hidden'
              }}
            >
              <span style={{ fontSize: '9.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.52)', textTransform: 'uppercase', letterSpacing: '0.05em', shrink: 0 }}>
                Sub-Contractor:
              </span>
              <span style={{ fontSize: '14px', fontWeight: 700, color: 'rgba(0, 0, 0, 1)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {contractorFilter === 'all'
                  ? 'All Sub-Contractors'
                  : `${selectedProfile?.salutation ? `${selectedProfile.salutation}. ` : ''}${contractorFilter}`}
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '8px'
              }}
            >
              <div>
                <div style={{ fontSize: '9px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.5)', textTransform: 'uppercase' }}>
                  Site Scope
                </div>
                <div style={{ fontSize: '10.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.85)', marginTop: '2px' }}>
                  {siteFilter === 'all' ? 'All Sites' : siteFilter}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '9px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.5)', textTransform: 'uppercase' }}>
                  Contact / Tax
                </div>
                <div style={{ fontSize: '10px', fontWeight: 400, color: 'rgba(0, 0, 0, 0.72)', marginTop: '2px' }}>
                  {selectedProfile
                    ? [
                        selectedProfile.mobile || '',
                        selectedProfile.pan ? `PAN ${selectedProfile.pan}` : '',
                        selectedProfile.gst ? `GST ${selectedProfile.gst}` : ''
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'
                    : 'Consolidated'}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '9px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.5)', textTransform: 'uppercase' }}>
                  Rate / TDS Profile
                </div>
                <div style={{ fontSize: '10px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.8)', marginTop: '2px' }}>
                  {selectedProfile
                    ? `${Number(selectedProfile.dailyRate) > 0 ? `${formatAmount(selectedProfile.dailyRate)}/day` : 'No Base Rate'} · TDS ${Number(selectedProfile.tdsPercent || 0)}%`
                    : 'Per Entry'}
                </div>
              </div>
            </div>
          </div>

          {/* Executive Summary Row (Monochrome Weight & Opacity Hierarchy Only) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
              borderTop: '1px solid rgba(0, 0, 0, 0.85)',
              borderBottom: '1px solid rgba(0, 0, 0, 0.85)',
              padding: '8px 0',
              marginBottom: '16px',
              gap: '6px'
            }}
          >
            <div>
              <div style={{ fontSize: '8.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.52)', textTransform: 'uppercase' }}>
                Wages &amp; Bills
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.92)', marginTop: '2px' }}>
                {formatAmount(ledgerTotals.totalPayable)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '8.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.52)', textTransform: 'uppercase' }}>
                Site Expenses
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.8)', marginTop: '2px' }}>
                {formatAmount(ledgerTotals.totalExpenses)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '8.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.52)', textTransform: 'uppercase' }}>
                Payments (Gross)
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.85)', marginTop: '2px' }}>
                {formatAmount(ledgerTotals.totalPayGross)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '8.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.52)', textTransform: 'uppercase' }}>
                TDS Deducted
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.72)', marginTop: '2px' }}>
                {formatAmount(ledgerTotals.totalTds)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '8.5px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.52)', textTransform: 'uppercase' }}>
                Net Paid
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.92)', marginTop: '2px' }}>
                {formatAmount(ledgerTotals.totalPayNet)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '8.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.65)', textTransform: 'uppercase' }}>
                Net Balance Due
              </div>
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 1)', marginTop: '2px' }}>
                {formatAmount(ledgerTotals.balanceDue)}
              </div>
            </div>
          </div>

          {/* SITE SUMMARY (Optional, no serial number) */}
          {sections.siteSummary && (
            <section style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
                Site-Wise Summary ({siteSummaryRows.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.7)', color: 'rgba(0, 0, 0, 0.58)', fontWeight: 500, textTransform: 'uppercase', fontSize: '8.5px' }}>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Sub-Contractor</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Site</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Wages+Bills</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Gross Paid</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>TDS</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Net Paid</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {siteSummaryRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '10px 4px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.45)' }}>
                        No site activity in selected period.
                      </td>
                    </tr>
                  ) : (
                    siteSummaryRows.map((row) => (
                      <tr key={row.key} style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.1)' }}>
                        <td style={{ padding: '4.5px 4px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.9)' }}>{row.contractorName}</td>
                        <td style={{ padding: '4.5px 4px', fontWeight: 400, color: 'rgba(0, 0, 0, 0.78)' }}>{row.siteName}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', color: 'rgba(0, 0, 0, 0.85)' }}>{formatAmount(row.payable)}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', color: 'rgba(0, 0, 0, 0.85)' }}>{formatAmount(row.grossPaid)}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', color: 'rgba(0, 0, 0, 0.65)' }}>{row.tds > 0 ? formatAmount(row.tds) : '—'}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', color: 'rgba(0, 0, 0, 0.85)' }}>{formatAmount(row.netPaid)}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', fontWeight: 700, color: 'rgba(0, 0, 0, 1)' }}>{formatAmount(row.balance)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* WAGES & BILLS (No serial number) */}
          {sections.billsAndWages && (
            <section style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
                Wages &amp; Vendor Bills ({wageAndBillRows.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.7)', color: 'rgba(0, 0, 0, 0.58)', fontWeight: 500, textTransform: 'uppercase', fontSize: '8.5px' }}>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Date</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Sub-Contractor</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Type</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Site</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Ref / Rate</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {wageAndBillRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '10px 4px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.45)' }}>
                        No attendance wages or bills recorded in selected period.
                      </td>
                    </tr>
                  ) : (
                    wageAndBillRows.map((row) => (
                      <tr key={row.id} style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.1)' }}>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.75)', whiteSpace: 'nowrap' }}>{formatDateText(row.date)}</td>
                        <td style={{ padding: '4.5px 4px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.9)' }}>{row.contractorName}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.68)' }}>{row.kind}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.8)' }}>{row.siteName}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.62)' }}>{row.refNo}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)' }}>{formatAmount(row.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* UNIFIED PAYMENTS TABLE (Advances & Settlements with Type column & TDS, no serial number) */}
          {sections.payments && (
            <section style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
                Payments ({paymentRows.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.7)', color: 'rgba(0, 0, 0, 0.58)', fontWeight: 500, textTransform: 'uppercase', fontSize: '8.5px' }}>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Date</th>
                    {contractorFilter === 'all' && (
                      <th style={{ padding: '4px 4px', textAlign: 'left' }}>Sub-Contractor</th>
                    )}
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Type</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Ref #</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Site</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Paid By</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Gross</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>TDS</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Net Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentRows.length === 0 ? (
                    <tr>
                      <td colSpan={contractorFilter === 'all' ? 9 : 8} style={{ padding: '10px 4px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.45)' }}>
                        No payments or advances recorded in selected period.
                      </td>
                    </tr>
                  ) : (
                    paymentRows.map((row) => (
                      <tr key={row.id} style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.1)' }}>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.75)', whiteSpace: 'nowrap' }}>{formatDateText(row.date)}</td>
                        {contractorFilter === 'all' && (
                          <td style={{ padding: '4.5px 4px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.9)' }}>{row.contractorName}</td>
                        )}
                        <td style={{ padding: '4.5px 4px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.85)' }}>{row.paymentKind}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.6)' }}>{row.refNo}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.82)' }}>{row.siteName}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.72)' }}>{row.paidBy}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', color: 'rgba(0, 0, 0, 0.8)' }}>{formatAmount(row.grossAmount)}</td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', color: 'rgba(0, 0, 0, 0.62)' }}>
                          {row.tdsAmount > 0 ? `${formatAmount(row.tdsAmount)}${row.tdsPercent > 0 ? ` (${row.tdsPercent}%)` : ''}` : '—'}
                        </td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', fontWeight: 700, color: 'rgba(0, 0, 0, 1)' }}>{formatAmount(row.netAmount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* EXPENSES (Shown when left-panel Expenses checkbox is checked, no serial number) */}
          {sections.expenses && (
            <section style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
                Expenses &amp; Site Allowances ({expenseRows.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.7)', color: 'rgba(0, 0, 0, 0.58)', fontWeight: 500, textTransform: 'uppercase', fontSize: '8.5px' }}>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Date</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Sub-Contractor</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Source</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Paid By</th>
                    <th style={{ padding: '4px 4px', textAlign: 'left' }}>Site / Details</th>
                    <th style={{ padding: '4px 4px', textAlign: 'right' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {expenseRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '10px 4px', textAlign: 'center', color: 'rgba(0, 0, 0, 0.45)' }}>
                        No expenses recorded in selected period.
                      </td>
                    </tr>
                  ) : (
                    expenseRows.map((row) => (
                      <tr key={row.id} style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.1)' }}>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.75)', whiteSpace: 'nowrap' }}>{formatDateText(row.date)}</td>
                        <td style={{ padding: '4.5px 4px', fontWeight: 500, color: 'rgba(0, 0, 0, 0.9)' }}>{row.contractorName}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.65)' }}>{row.source}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.75)' }}>{row.paidBy}</td>
                        <td style={{ padding: '4.5px 4px', color: 'rgba(0, 0, 0, 0.68)' }}>
                          {row.siteName} · {row.details}{row.deductFromPayable ? ' (Deducted)' : ''}
                        </td>
                        <td style={{ padding: '4.5px 4px', textAlign: 'right', fontWeight: 700, color: 'rgba(0, 0, 0, 0.95)' }}>{formatAmount(row.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* Monochrome Statement Sign-off Footer */}
          <div
            style={{
              marginTop: '24px',
              paddingTop: '12px',
              borderTop: '1px solid rgba(0, 0, 0, 0.25)',
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: '24px',
              fontSize: '9.5px',
              color: 'rgba(0, 0, 0, 0.65)'
            }}
          >
            <div>
              <div style={{ height: '24px', borderBottom: '1px solid rgba(0, 0, 0, 0.35)', marginBottom: '4px' }} />
              <div style={{ fontWeight: 500 }}>Prepared By</div>
            </div>
            <div>
              <div style={{ height: '24px', borderBottom: '1px solid rgba(0, 0, 0, 0.35)', marginBottom: '4px' }} />
              <div style={{ fontWeight: 500 }}>Verified / Accounts</div>
            </div>
            <div>
              <div style={{ height: '24px', borderBottom: '1px solid rgba(0, 0, 0, 0.35)', marginBottom: '4px' }} />
              <div style={{ fontWeight: 500 }}>Sub-Contractor Signature</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
