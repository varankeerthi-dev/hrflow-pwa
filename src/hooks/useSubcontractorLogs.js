import { useState, useEffect, useCallback } from 'react'
import { db } from '../lib/firebase'
import {
  collection,
  doc,
  addDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore'

/**
 * Real-time hook for daily sub-contractor site attendance & allowance logs
 * stored under organisations/{orgId}/subcontractor_logs.
 */
export function useSubcontractorLogs(orgId, user) {
  const [logs, setLogs] = useState([])
  const [loadedOrgId, setLoadedOrgId] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!orgId) {
      return undefined
    }

    const logsCol = collection(db, 'organisations', orgId, 'subcontractor_logs')
    const q = query(logsCol, orderBy('date', 'desc'))

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data()
        }))
        setLogs(list)
        setLoadedOrgId(orgId)
        setError(null)
      },
      (err) => {
        console.error('Error fetching subcontractor logs:', err)
        setError(err.message)
        setLoadedOrgId(orgId)
      }
    )

    return () => unsubscribe()
  }, [orgId])

  const effectiveLogs = orgId ? logs : []
  const loading = Boolean(orgId) && loadedOrgId !== orgId

  const emitAudit = useCallback(
    async (action, details) => {
      if (!orgId) return
      try {
        await addDoc(collection(db, 'organisations', orgId, 'audit_logs'), {
          module: 'Sub-Contractor Log',
          action,
          details,
          userName: user?.name || user?.email || 'User',
          userId: user?.uid || null,
          timestamp: serverTimestamp()
        })
      } catch (err) {
        console.warn('Subcontractor log audit write error:', err)
      }
    },
    [orgId, user]
  )

  /**
   * Save (replace or upsert) daily log rows for a given date.
   * Existing docs for that date that were removed from rows are deleted.
   */
  const saveLogsForDate = useCallback(
    async (dateStr, rows, existingIdsForDate = []) => {
      if (!orgId || !dateStr) throw new Error('Organization and Date are required')
      const validRows = (rows || []).filter((r) => (r.subcontractorId || r.subcontractorName?.trim()))
      const colRef = collection(db, 'organisations', orgId, 'subcontractor_logs')
      const batch = writeBatch(db)

      const keptExistingIds = new Set()

      validRows.forEach((row) => {
        const isExisting = row.id && !String(row.id).startsWith('tmp_')
        const docRef = isExisting ? doc(colRef, row.id) : doc(colRef)
        if (isExisting) keptExistingIds.add(row.id)

        const status = ['Present', 'Half-Day', 'Absent'].includes(row.status) ? row.status : 'Present'
        const isAbsent = status === 'Absent'
        const foodChecked = !isAbsent && Boolean(row.foodAllowance)
        const petrolChecked = !isAbsent && Boolean(row.petrolAllowance)
        const foodAmt = foodChecked ? Math.max(0, Number(row.foodAllowanceAmount || 0)) : 0
        const petrolAmt = petrolChecked ? Math.max(0, Number(row.petrolAllowanceAmount || 0)) : 0
        const contractorType = row.contractorType === 'company' ? 'company' : 'individual'
        const manpowerCount = contractorType === 'company'
          ? Math.max(1, parseInt(row.manpowerCount || 1, 10) || 1)
          : 1
        const dailyRate = Math.max(0, Number(row.dailyRate || 0)) || 0
        const dayMultiplier = isAbsent ? 0 : status === 'Half-Day' ? 0.5 : 1
        const wageAmount = Number((manpowerCount * dailyRate * dayMultiplier).toFixed(2))

        const payload = {
          date: dateStr,
          status,
          isAbsent,
          subcontractorId: row.subcontractorId || '',
          subcontractorName: String(row.subcontractorName || '').trim(),
          contractorType,
          manpowerCount,
          dailyRate,
          wageAmount,
          rateManual: Boolean(row.rateManual),
          otManual: Boolean(row.otManual),
          selectedWorkers: contractorType === 'company' && Array.isArray(row.selectedWorkers)
            ? row.selectedWorkers.filter(Boolean)
            : [],
          inTime: isAbsent ? '' : (row.inTime || ''),
          outTime: isAbsent ? '' : (row.outTime || ''),
          otHours: isAbsent ? '00:00' : (row.otHours || '00:00'),
          remarks: String(row.remarks || '').trim(),
          siteVisits: isAbsent ? [] : (Array.isArray(row.siteVisits) ? row.siteVisits : []),
          foodAllowance: foodChecked,
          foodAllowanceAmount: foodAmt,
          petrolAllowance: petrolChecked,
          petrolAllowanceAmount: petrolAmt,
          totalAllowanceAmount: foodAmt + petrolAmt,
          deductAllowancesFromPayable: Boolean(row.deductAllowancesFromPayable),
          updatedAt: serverTimestamp(),
          lastUpdatedBy: user?.name || user?.email || 'User',
          lastUpdatedById: user?.uid || null
        }

        if (!isExisting) {
          payload.createdAt = serverTimestamp()
          payload.createdBy = user?.name || user?.email || 'User'
          payload.createdById = user?.uid || null
          batch.set(docRef, payload)
        } else {
          batch.update(docRef, payload)
        }
      })

      ;(existingIdsForDate || []).forEach((oldId) => {
        if (oldId && !keptExistingIds.has(oldId)) {
          batch.delete(doc(colRef, oldId))
        }
      })

      await batch.commit()

      const totalManpower = validRows.reduce(
        (sum, r) => sum + (r.contractorType === 'company' ? Math.max(1, parseInt(r.manpowerCount || 1, 10) || 1) : 1),
        0
      )
      await emitAudit(
        'Save Sub-Contractor Daily Logs',
        `Saved ${validRows.length} log row(s) (${totalManpower} total manpower) for ${dateStr}`
      )
    },
    [orgId, user, emitAudit]
  )

  const deleteLog = useCallback(
    async (id, label = '') => {
      if (!orgId || !id) return
      await deleteDoc(doc(db, 'organisations', orgId, 'subcontractor_logs', id))
      await emitAudit('Delete Sub-Contractor Log', `Deleted sub-contractor log${label ? `: ${label}` : ` (${id})`}`)
    },
    [orgId, emitAudit]
  )

  const deleteLogsByDate = useCallback(
    async (dateStr) => {
      if (!orgId || !dateStr) return
      const matching = logs.filter((l) => l.date === dateStr)
      if (!matching.length) return
      const batch = writeBatch(db)
      matching.forEach((l) => {
        batch.delete(doc(db, 'organisations', orgId, 'subcontractor_logs', l.id))
      })
      await batch.commit()
      await emitAudit('Reset Sub-Contractor Logs', `Reset ${matching.length} sub-contractor log(s) for ${dateStr}`)
    },
    [orgId, logs, emitAudit]
  )

  return {
    logs: effectiveLogs,
    loading,
    error,
    saveLogsForDate,
    deleteLog,
    deleteLogsByDate
  }
}
