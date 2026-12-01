export function normalizeExpenseCategory(cat) {
  if (!cat) return { name: '', payableToOthers: false, isMedical: false }
  if (typeof cat === 'string') {
    const lower = cat.toLowerCase()
    const isOthers = lower.includes('given to others') || lower.includes('salary to others') || lower.includes('subcontractor') || lower.includes('commission')
    const isMed = isMedicalCategory(cat)
    return { name: cat, payableToOthers: isOthers, isMedical: isMed }
  }
  const isMed = cat.isMedical !== undefined ? !!cat.isMedical : isMedicalCategory(cat.name)
  return { name: String(cat.name || '').trim(), payableToOthers: !!cat.payableToOthers, isMedical: isMed }
}

export const DEFAULT_ADVANCE_CATEGORIES = [
  'Cash Advance',
  'Salary Advance',
  'Travel Advance',
  'Site Advance',
  'Medical Advance',
  'Festival Advance',
  'Subcontractor Payment',
  'Others'
]

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Petrol', payableToOthers: false, isMedical: false },
  { name: 'Sitepetrol', payableToOthers: false, isMedical: false },
  { name: 'Medical Expense', payableToOthers: false, isMedical: true },
  { name: 'Food & Refreshment', payableToOthers: false, isMedical: false },
  { name: 'Office Supplies', payableToOthers: false, isMedical: false },
  { name: 'Hotel & Lodging', payableToOthers: false, isMedical: false },
  { name: 'Travel & Taxi', payableToOthers: false, isMedical: false },
  { name: 'Stationery', payableToOthers: false, isMedical: false },
  { name: 'Given to Others', payableToOthers: true, isMedical: false },
  { name: 'Subcontractor Payment', payableToOthers: true, isMedical: false },
  { name: 'Commission', payableToOthers: true, isMedical: false }
]

export const DEFAULT_COMPANY_ACCOUNTS = [
  'Petty Cash - HO',
  'Main Bank Account',
  'Cash in Hand',
  'Director Account'
]

export function isMedicalCategory(category, customMedicalCategories = []) {
  if (!category) return false
  if (typeof category === 'object' && category.isMedical === true) return true
  const raw = typeof category === 'string' ? category : category?.name || ''
  const clean = String(raw).replace(/\s*\[[^\]]*\]\s*$/, '').trim().toLowerCase()
  if (!clean) return false
  if (Array.isArray(customMedicalCategories) && customMedicalCategories.some(c => String(c).trim().toLowerCase() === clean)) {
    return true
  }
  const keywords = ['medical', 'hospital', 'medicine', 'doctor', 'health']
  return keywords.some(kw => clean.includes(kw))
}

export function isPetrolCategory(category) {
  if (!category) return false
  const raw = typeof category === 'string' ? category : category?.name || ''
  const clean = String(raw).toLowerCase().replace(/[\s_-]+/g, '')
  return (clean.includes('petrol') || clean.includes('sitepetrol') || clean.includes('fuel') || clean.includes('diesel')) && !clean.includes('advance')
}

export function isGivenToOthersCategory(category) {
  if (!category) return false
  const catName = typeof category === 'string' ? category : category?.name || ''
  return String(catName)
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .trim()
    .toLowerCase() === 'given to others'
}

export function isSubcontractorCategory(category) {
  if (!category) return false
  const raw = typeof category === 'string' ? category : category?.name || ''
  const clean = String(raw).toLowerCase().replace(/[\s_-]+/g, '')
  return clean.includes('subcontractor') || clean.includes('subcontract')
}

export function isAdvanceCategory(cat, advanceCategories = []) {
  if (!cat) return false
  const raw = typeof cat === 'string' ? cat : cat?.name || ''
  const clean = String(raw).replace(/\s*\[[^\]]*\]\s*$/, '').trim().toLowerCase()
  if (!clean) return false

  // "given to others" or "salary to others" is strictly an EXPENSE, NEVER an advance
  if (clean.includes('given to others') || clean.includes('salary to others')) return false

  // Petrol / Sitepetrol / Fuel / Diesel is strictly an EXPENSE, NEVER an advance (unless explicitly named e.g. "fuel advance")
  if (isPetrolCategory(clean)) return false

  const list = (advanceCategories && advanceCategories.length > 0 ? advanceCategories : DEFAULT_ADVANCE_CATEGORIES)
    .map(c => (typeof c === 'string' ? c : c?.name || '').trim().toLowerCase())
    .filter(Boolean)
    .filter(c => !isPetrolCategory(c))
    .filter(c => !c.includes('given to others') && !c.includes('salary to others'))
  if (list.includes(clean)) return true

  // Fallback keyword check: e.g. "Salary Advance", "Travel Advance", "Site Advance", etc.
  if (clean.includes('advance')) {
    return true
  }

  return false
}

export function isExpenseCategory(cat, expenseCategories = []) {
  if (!cat) return false
  const raw = typeof cat === 'string' ? cat : cat?.name || ''
  const clean = String(raw).replace(/\s*\[[^\]]*\]\s*$/, '').trim().toLowerCase()
  if (!clean) return false

  // If it explicitly mentions advance (and is not given/salary to others), it is an Advance, NOT an Expense
  if (clean.includes('advance') && !clean.includes('given to others') && !clean.includes('salary to others')) {
    return false
  }

  // Petrol, Sitepetrol, Fuel, Diesel are ALWAYS Expense categories
  if (isPetrolCategory(clean)) return true

  const list = (expenseCategories && expenseCategories.length > 0 ? expenseCategories : DEFAULT_EXPENSE_CATEGORIES)
    .map(c => (typeof c === 'string' ? c : c?.name || '').trim().toLowerCase())
    .filter(Boolean)
  if (list.includes(clean)) return true

  // Known expense keywords / patterns
  if (clean.includes('given to others') || clean.includes('salary to others')) return true
  if (clean.includes('food') || clean.includes('refreshment') || clean.includes('tea') || clean.includes('coffee')) return true
  if (clean.includes('hotel') || clean.includes('lodging') || clean.includes('taxi') || clean.includes('cab')) return true
  if (clean.includes('subcontractor') || clean.includes('commission')) return true
  if (clean.includes('supplies') || clean.includes('stationery') || clean.includes('hardware')) return true
  if (clean.includes('expense')) return true

  return false
}

export function getAccountingEntryType(entry, advanceCats = [], expenseCats = []) {
  if (!entry) return 'Expense'
  const rawCategory = entry.category || ''
  const cleanCategory = String(rawCategory).replace(/\s*\[[^\]]*\]\s*$/, '').trim()
  const lower = cleanCategory.toLowerCase()

  // 1. Explicit exception: Advances paid from Company Account / Bank Account are ALWAYS Advances, NEVER Expenses
  if (
    entry.paymentSource === 'company_account' ||
    entry.isCompanyAccountAdvance ||
    entry.paidFromAccount
  ) {
    return 'Advance'
  }

  // 1b. Explicit exception: "Given to Others" / "Salary to Others" out-of-pocket records are ALWAYS Expenses for the giver!
  // (Even if legacy records or yesterday's records were stored with type: 'Advance')
  if (lower.includes('given to others') || lower.includes('salary to others')) {
    return 'Expense'
  }

  // 1c. Explicit exception: Petrol, Sitepetrol, Fuel, Diesel are ALWAYS Expenses
  // (even if legacy documents were mistakenly stored with type: 'Advance')
  if (isPetrolCategory(cleanCategory)) {
    return 'Expense'
  }

  // 2. Explicit Advance categories (e.g. Salary Advance, Travel Advance, Cash Advance)
  // An entry with an explicit advance category is ALWAYS an Advance, even if created from the Expense module.
  if (lower.includes('advance') && !lower.includes('expense')) {
    return 'Advance'
  }

  // 3. Respect explicitly stored document type.
  // An entry created in the Expense module with type='Expense' remains an Expense for general
  // categories (e.g. Others), and type='Advance' remains an Advance.
  if (entry.type === 'Advance') return 'Advance'
  if (entry.type === 'Expense') return 'Expense'

  // 3. Fallback for legacy documents lacking an explicit stored type:
  // Check if definite Expense category
  if (cleanCategory && isExpenseCategory(cleanCategory, expenseCats)) {
    return 'Expense'
  }

  // Check if definite Advance category
  if (cleanCategory && isAdvanceCategory(cleanCategory, advanceCats)) {
    return 'Advance'
  }

  // 4. String heuristics fallback
  if (lower.includes('advance')) {
    return 'Advance'
  }
  if (lower.includes('expense')) {
    return 'Expense'
  }

  return 'Expense'
}

export function resolveAccountingEntryType(entry, advanceCats = [], expenseCats = []) {
  return getAccountingEntryType(entry, advanceCats, expenseCats)
}

/** Partial-aware amount: uses partialAmount when status is Partial. */
export function effectiveAmount(entry) {
  if (!entry) return 0
  if (entry.status === 'Partial' && entry.partialAmount != null && entry.partialAmount !== '') {
    return Number(entry.partialAmount) || 0
  }
  return Number(entry.amount || 0)
}

/**
 * A→B "Given to Others" / "Salary to Others" giver expense that is one side of a
 * transfer pair (linked Cash Advance for the recipient). Excluded from Cash Summary
 * category ledger / expense KPI (Option B) but still shown on the employee and register.
 */
export function isTransferPairGtoExpense(entry, allEntries = []) {
  if (!entry) return false
  if (entry.paymentSource === 'company_account' || entry.isCompanyAccountAdvance || entry.paidFromAccount) {
    return false
  }
  const clean = String(entry.category || '')
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .trim()
    .toLowerCase()
  if (!clean.includes('given to others') && !clean.includes('salary to others')) return false

  // Current A→B pair writes these flags on the giver expense.
  if (entry.linkedAdvanceId || entry.isCashAdvance) return true

  // paidToType may be absent on older rows; treat bare paidTo as employee recipient.
  if (entry.paidTo && entry.paidToType !== 'custom') return true
  if (entry.paidToType === 'employee' && entry.paidTo) return true

  // Reverse link: recipient advance points back at this expense.
  if (entry.id && Array.isArray(allEntries) && allEntries.length > 0) {
    if (allEntries.some((e) => e.linkedExpenseId === entry.id)) return true

    // Legacy "yesterday" shape: employeeId saved as recipient (B), givenByEmployeeId as giver (A).
    const hasDistinctGiver =
      entry.givenByEmployeeId &&
      (entry.givenByEmployeeId !== entry.employeeId ||
        (entry.givenByEmployeeName &&
          entry.employeeName &&
          String(entry.givenByEmployeeName).toLowerCase().trim() !==
            String(entry.employeeName).toLowerCase().trim()))

    // No explicit ids: same date + amount advance for a different employee whose id/name
    // matches paidTo / paidToName / transferredToName / category bracket [Name],
    // or reverse-shaped rows that have a counterpart advance.
    const bracket = String(entry.category || '').match(/\[(.*?)\]/)
    const recipientName =
      entry.paidToName ||
      entry.paidToCustomName ||
      entry.transferredToName ||
      (bracket ? bracket[1].trim() : null)
    const recipientId = entry.paidTo || null
    const amt = effectiveAmount(entry)
    const matchedAdvance = allEntries.find((e) => {
      if (getAccountingEntryType(e) !== 'Advance') return false
      if (e.id === entry.id) return false
      if (e.linkedExpenseId && e.linkedExpenseId !== entry.id) return false
      if (e.date !== entry.date) return false
      if (Math.abs(effectiveAmount(e) - amt) >= 0.01) return false
      // Same-employee advance without a link is not this transfer pair.
      if (e.employeeId && entry.employeeId && e.employeeId === entry.employeeId) return false
      if (recipientId && e.employeeId === recipientId) return true
      if (
        recipientName &&
        e.employeeName &&
        String(e.employeeName).toLowerCase().trim() === String(recipientName).toLowerCase().trim()
      ) {
        return true
      }
      if (hasDistinctGiver) return true
      return false
    })
    if (matchedAdvance) return true
  }

  return false
}

function findLinkedSourceExpense(entry, allEntries) {
  if (!entry || !Array.isArray(allEntries) || allEntries.length === 0) return null
  if (entry.linkedExpenseId) {
    const byId = allEntries.find((e) => e.id === entry.linkedExpenseId)
    if (byId) return byId
  }
  if (entry.id) {
    const byReverse = allEntries.find((e) => e.linkedAdvanceId === entry.id)
    if (byReverse) return byReverse
  }
  const lower = String(entry.category || '').toLowerCase()
  if (lower.includes('cash advance') || lower.includes('others') || lower.includes('given to others')) {
    return (
      allEntries.find((e) => {
        if (getAccountingEntryType(e) !== 'Expense') return false
        if (e.id === entry.id) return false
        const isTransfer =
          isGivenToOthersCategory(e.category) ||
          (e.paidTo && e.paidTo === entry.employeeId) ||
          (e.paidToName &&
            String(e.paidToName).toLowerCase().trim() === String(entry.employeeName || '').toLowerCase().trim())
        if (!isTransfer) return false
        const sameAmount = Math.abs(effectiveAmount(e) - effectiveAmount(entry)) < 0.01
        const sameDate = e.date === entry.date
        return sameAmount && sameDate && e.employeeId !== entry.employeeId
      }) || null
    )
  }
  return null
}

/**
 * Category strings an entry can match in Reports filters (raw, cleaned, display, linked source).
 * Lets Type=Advance + Category "Given to Others" include B's Cash Advance (Paid) rows.
 */
export function categoryMatchKeys(entry, allEntries = [], employees = []) {
  if (!entry) return []
  const keys = new Set()
  const add = (value) => {
    if (value == null) return
    const clean = String(value)
      .replace(/\s*\[[^\]]*\]\s*$/, '')
      .trim()
      .toLowerCase()
    if (clean) keys.add(clean)
    const raw = String(value).trim().toLowerCase()
    if (raw) keys.add(raw)
  }

  add(entry.category)
  add(entry.type)

  const details = resolveReportEntryDetails(entry, employees, allEntries)
  add(details.displayCategory)

  const source = findLinkedSourceExpense(entry, allEntries)
  if (source) add(source.category)

  const all = [...keys].join(' ')
  if (all.includes('given to others') || all.includes('salary to others')) {
    keys.add('given to others')
    keys.add('salary to others')
  }

  return [...keys]
}

/** Multi-select category match: OR across selected categories (substring, same as single-filter). */
export function matchesAnyCategory(entry, selectedCategories, allEntries = [], employees = []) {
  if (!Array.isArray(selectedCategories) || selectedCategories.length === 0) return true
  const keys = categoryMatchKeys(entry, allEntries, employees)
  if (keys.length === 0) return false
  return selectedCategories.some((selected) => {
    const needle = String(selected || '')
      .trim()
      .toLowerCase()
    if (!needle) return false
    return keys.some((key) => key.includes(needle) || needle.includes(key))
  })
}

export function resolveReportEntryDetails(entry, employees = [], allEntries = []) {
  if (!entry) {
    return {
      isTransferAdvance: false,
      effectiveEmployeeId: '',
      displayEmployeeName: '—',
      displayGivenBy: null,
      displayCategory: '—'
    }
  }

  const accountingType = getAccountingEntryType(entry)
  const isAdvance = accountingType === 'Advance'
  const rawCat = String(entry.category || '')
  const bracketMatch = rawCat.match(/\[(.*?)\]/)
  const bracketName = bracketMatch ? bracketMatch[1].trim() : null

  const recipientName = entry.paidToName || entry.paidToCustomName || entry.transferredToName || bracketName || null
  const recipientEmp = recipientName && Array.isArray(employees) && employees.length > 0
    ? employees.find(e => (entry.paidTo && e.id === entry.paidTo) || (e.name && e.name.toLowerCase().trim() === recipientName.toLowerCase().trim()))
    : (entry.paidTo && Array.isArray(employees) && employees.length > 0 ? employees.find(e => e.id === entry.paidTo) : null)

  const recipientId = recipientEmp?.id || (entry.paidTo && typeof entry.paidTo === 'string' ? entry.paidTo : null)

  const buildResult = (res) => {
    let displayRemarks = String(entry.remarks || entry.reason || '')
    if (res.displayGivenBy && displayRemarks) {
      if (/Cash paid from/i.test(displayRemarks)) {
        displayRemarks = displayRemarks.replace(/Cash paid from\s+.*?(?=\s*-|\n|$)/i, `Cash paid from ${res.displayGivenBy}`)
      }
    }
    return {
      ...res,
      displayRemarks: displayRemarks || (entry.remarks || entry.reason || '—')
    }
  }

  // 0. If this entry is an Advance directly from a Company Bank Account:
  if (isAdvance && (entry.paymentSource === 'company_account' || entry.isCompanyAccountAdvance || entry.paidFromAccount)) {
    const accountName = entry.companyAccount || entry.paidFromAccount || entry.paidByName || 'Company Account'
    const cleanCat = rawCat.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
    return buildResult({
      isTransferAdvance: true,
      effectiveEmployeeId: recipientId || entry.employeeId,
      displayEmployeeName: recipientEmp?.name || recipientName || entry.employeeName || '—',
      displayGivenBy: `Bank: ${accountName}`,
      displayCategory: cleanCat || 'Given to Others',
      recipientName: recipientEmp?.name || recipientName || entry.employeeName || null
    })
  }

  // 0b. If this entry is an EXPENSE where Employee A gave cash to Employee B ("Given to Others" / "Salary to Others"):
  const cleanCat = rawCat.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
  const lowerCat = cleanCat.toLowerCase()
  const isGivenToOthers = lowerCat.includes('given to others') || lowerCat.includes('salary to others')
  if (!isAdvance && isGivenToOthers) {
    // Check if this was a record (like yesterday's) where employeeId was saved as recipient (Employee B)
    // while givenByEmployeeId was saved as the giver (Employee A)
    const hasDistinctGiver = entry.givenByEmployeeId && (
      entry.givenByEmployeeId !== entry.employeeId ||
      (entry.givenByEmployeeName && entry.employeeName && entry.givenByEmployeeName.toLowerCase().trim() !== entry.employeeName.toLowerCase().trim())
    )

    if (hasDistinctGiver) {
      const giverEmp = employees.find(e => e.id === entry.givenByEmployeeId)
      const giverName = entry.givenByEmployeeName || giverEmp?.name || 'Unknown'
      const actualRecipientName = entry.employeeName || recipientName || (entry.employeeId ? employees.find(e => e.id === entry.employeeId)?.name : null) || 'Unknown'

      return buildResult({
        isTransferAdvance: false,
        effectiveEmployeeId: entry.givenByEmployeeId,
        displayEmployeeName: giverName,
        displayGivenBy: null,
        displayCategory: cleanCat || 'Given to Others',
        recipientName: actualRecipientName
      })
    } else {
      // Standard / previous records where employeeId is already the giver (Employee A)
      const actualRecipientName = recipientEmp?.name || recipientName || entry.paidToName || null
      return buildResult({
        isTransferAdvance: false,
        effectiveEmployeeId: entry.employeeId,
        displayEmployeeName: entry.employeeName || '—',
        displayGivenBy: null,
        displayCategory: cleanCat || 'Given to Others',
        recipientName: actualRecipientName
      })
    }
  }

  // 0c. If this entry is an EXPENSE that is a Medical Claim for a colleague:
  const isMedClaim = Boolean(entry.isMedical || isMedicalCategory(cleanCat))
  if (!isAdvance && isMedClaim) {
    const benId = entry.beneficiaryEmployeeId || (entry.paidTo && entry.paidToType === 'employee' ? entry.paidTo : null)
    const benEmp = benId && Array.isArray(employees) ? employees.find(e => e.id === benId) : null
    const benName = entry.beneficiaryEmployeeName || entry.paidToName || benEmp?.name || null

    // Case 1: Saved with employeeId = beneficiary and paidByEmployeeId = claimant/payer:
    // The incurring employee who incurred the out-of-pocket expense is paidByEmployeeId!
    if (entry.paidByEmployeeId && entry.paidByEmployeeId !== entry.employeeId) {
      const payerEmp = Array.isArray(employees) ? employees.find(e => e.id === entry.paidByEmployeeId) : null
      const payerName = payerEmp?.name || entry.paidByName || entry.createdBy || 'Employee'
      const actualBeneficiaryName = entry.employeeName || benName || 'Colleague'

      return buildResult({
        isTransferAdvance: false,
        effectiveEmployeeId: entry.paidByEmployeeId,
        displayEmployeeName: payerName,
        displayGivenBy: null,
        displayCategory: cleanCat || 'Medical Expense',
        recipientName: actualBeneficiaryName,
        beneficiaryName: actualBeneficiaryName
      })
    }

    // Case 2: Saved with employeeId = claimant/payer and beneficiaryEmployeeId = colleague:
    if (benId && benId !== entry.employeeId) {
      const payerEmp = Array.isArray(employees) ? employees.find(e => e.id === entry.employeeId) : null
      const payerName = entry.employeeName || payerEmp?.name || entry.paidByName || '—'
      const actualBeneficiaryName = benName || (benEmp ? benEmp.name : 'Colleague')
      return buildResult({
        isTransferAdvance: false,
        effectiveEmployeeId: entry.employeeId,
        displayEmployeeName: payerName,
        displayGivenBy: null,
        displayCategory: cleanCat || 'Medical Expense',
        recipientName: actualBeneficiaryName,
        beneficiaryName: actualBeneficiaryName
      })
    }
  }

  // If this entry is an Advance and was transferred/given to another employee:
  // The beneficiary of the advance is the recipient employee (Employee B)
  if (isAdvance && (recipientName || recipientId)) {
    const isDifferentPerson = (recipientName && recipientName.toLowerCase().trim() !== String(entry.employeeName || '').toLowerCase().trim()) ||
                              (recipientId && recipientId !== entry.employeeId)
    if (isDifferentPerson) {
      const cleanCat = rawCat.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
      return buildResult({
        isTransferAdvance: true,
        effectiveEmployeeId: recipientId || entry.employeeId,
        displayEmployeeName: recipientEmp?.name || recipientName || entry.employeeName || '—',
        displayGivenBy: entry.givenByEmployeeName || entry.employeeName || null,
        displayCategory: cleanCat || 'Others'
      })
    }
  }

  // If already tagged with givenByEmployeeName on the Advance document
  if (isAdvance && entry.givenByEmployeeName) {
    const cleanCat = rawCat.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
    return buildResult({
      isTransferAdvance: true,
      effectiveEmployeeId: entry.employeeId,
      displayEmployeeName: entry.employeeName || '—',
      displayGivenBy: entry.givenByEmployeeName,
      displayCategory: cleanCat || rawCat
    })
  }

  // 3. For linked advances (e.g. Cash Advance (Paid) created from a Given to Others expense):
  // Find the source expense in allEntries to determine the actual giver
  if (isAdvance && Array.isArray(allEntries) && allEntries.length > 0) {
    const cleanCat = rawCat.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
    let sourceExpense = null

    // Match by linkedExpenseId
    if (entry.linkedExpenseId) {
      sourceExpense = allEntries.find(e => e.id === entry.linkedExpenseId)
    }
    // Match by reverse link (an expense that has linkedAdvanceId === entry.id)
    if (!sourceExpense && entry.id) {
      sourceExpense = allEntries.find(e => e.linkedAdvanceId === entry.id)
    }
    // Match by transaction attributes: Given to Others on same date & amount for this employee
    if (!sourceExpense && (cleanCat.toLowerCase().includes('cash advance') || cleanCat.toLowerCase().includes('others'))) {
      sourceExpense = allEntries.find(e => {
        if (getAccountingEntryType(e) !== 'Expense') return false
        if (e.id === entry.id) return false
        const isTransfer = isGivenToOthersCategory(e.category) ||
          (e.paidTo && e.paidTo === entry.employeeId) ||
          (e.paidToName && String(e.paidToName).toLowerCase().trim() === String(entry.employeeName || '').toLowerCase().trim())
        if (!isTransfer) return false
        const sameAmount = Math.abs((parseFloat(e.amount) || 0) - (parseFloat(entry.amount) || 0)) < 0.01
        const sameDate = e.date === entry.date
        return sameAmount && sameDate && e.employeeId !== entry.employeeId
      })
    }

    if (sourceExpense) {
      const giverEmp = employees.find(e => e.id === sourceExpense.employeeId)
      const giverName = sourceExpense.employeeName || giverEmp?.name || null
      if (giverName && giverName.toLowerCase().trim() !== String(entry.employeeName || '').toLowerCase().trim()) {
        return buildResult({
          isTransferAdvance: true,
          effectiveEmployeeId: entry.employeeId,
          displayEmployeeName: entry.employeeName || '—',
          displayGivenBy: giverName,
          displayCategory: cleanCat || rawCat
        })
      }
    }
  }

  // 4. Fallback: Parse giver from reason if recorded as "Cash paid from [Name] - ..."
  if (isAdvance && entry.reason && !entry.givenByEmployeeName) {
    const match = String(entry.reason).match(/Cash paid from\s+([^-\n]+)/i)
    if (match) {
      const potentialGiver = match[1].trim()
      if (potentialGiver && potentialGiver.toLowerCase() !== String(entry.employeeName || '').toLowerCase()) {
        const cleanCat = rawCat.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
        return buildResult({
          isTransferAdvance: true,
          effectiveEmployeeId: entry.employeeId,
          displayEmployeeName: entry.employeeName || '—',
          displayGivenBy: potentialGiver,
          displayCategory: cleanCat || rawCat
        })
      }
    }
  }

  return buildResult({
    isTransferAdvance: false,
    effectiveEmployeeId: entry.employeeId,
    displayEmployeeName: entry.employeeName || '—',
    displayGivenBy: entry.givenByEmployeeName || null,
    displayCategory: rawCat,
    recipientName: recipientEmp?.name || recipientName || null
  })
}
