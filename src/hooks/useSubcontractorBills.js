import { useState, useEffect, useCallback } from 'react'
import { db } from '../lib/firebase'
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from 'firebase/firestore'

/**
 * Real-time hook for sub-contractor bills and direct site expenses
 * stored under organisations/{orgId}/subcontractor_bills.
 */
export function useSubcontractorBills(orgId, user) {
  const [bills, setBills] = useState([])
  const [loadedOrgId, setLoadedOrgId] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!orgId) {
      return undefined
    }

    const billsCol = collection(db, 'organisations', orgId, 'subcontractor_bills')
    const q = query(billsCol, orderBy('date', 'desc'))

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data()
        }))
        setBills(list)
        setLoadedOrgId(orgId)
        setError(null)
      },
      (err) => {
        console.error('Error fetching subcontractor bills:', err)
        setError(err.message)
        setLoadedOrgId(orgId)
      }
    )

    return () => unsubscribe()
  }, [orgId])

  const effectiveBills = orgId ? bills : []
  const loading = Boolean(orgId) && loadedOrgId !== orgId

  const emitAudit = useCallback(
    async (action, details) => {
      if (!orgId) return
      try {
        await addDoc(collection(db, 'organisations', orgId, 'audit_logs'), {
          module: 'Sub-Contractor Bills',
          action,
          details,
          userName: user?.name || user?.email || 'User',
          userId: user?.uid || null,
          timestamp: serverTimestamp()
        })
      } catch (err) {
        console.warn('Subcontractor bill audit write error:', err)
      }
    },
    [orgId, user]
  )

  const buildBillPayload = (data) => {
    const baseAmount = Math.max(0, Number(data.baseAmount ?? data.amount ?? 0))
    const gstAmount = Math.max(0, Number(data.gstAmount || 0))
    const totalAmount = Number((baseAmount + gstAmount).toFixed(2))
    const entryKind = data.entryKind === 'expense' ? 'expense' : 'bill'
    const status = ['Pending', 'Approved', 'Paid'].includes(data.status) ? data.status : 'Pending'

    return {
      entryKind,
      subcontractorId: data.subcontractorId || '',
      subcontractorName: String(data.subcontractorName || '').trim(),
      billNo: String(data.billNo || '').trim().toUpperCase(),
      date: String(data.date || '').slice(0, 10),
      siteName: String(data.siteName || '').trim(),
      category: String(data.category || (entryKind === 'expense' ? 'Sub-Contractor Expense' : 'Sub-Contractor Bill')).trim(),
      baseAmount,
      gstAmount,
      amount: totalAmount,
      description: String(data.description || '').trim(),
      remarks: String(data.remarks || '').trim(),
      status,
      paymentDate: status === 'Paid' ? (data.paymentDate || data.date || '') : (data.paymentDate || ''),
      paymentMode: String(data.paymentMode || '').trim()
    }
  }

  const addBill = useCallback(
    async (data) => {
      if (!orgId) throw new Error('Organization ID is required')
      if (!String(data.subcontractorName || '').trim()) {
        throw new Error('Sub-contractor name is required')
      }
      const base = buildBillPayload(data)
      const docRef = await addDoc(collection(db, 'organisations', orgId, 'subcontractor_bills'), {
        ...base,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: user?.name || user?.email || 'User',
        createdById: user?.uid || null
      })

      await emitAudit(
        base.entryKind === 'expense' ? 'Create Sub-Contractor Expense' : 'Create Sub-Contractor Bill',
        `${base.entryKind === 'expense' ? 'Expense' : `Bill ${base.billNo || '(No Ref)'}`} for ${base.subcontractorName}: ₹${base.amount} on ${base.date}`
      )

      return { id: docRef.id, ...base }
    },
    [orgId, user, emitAudit]
  )

  const updateBill = useCallback(
    async (id, data) => {
      if (!orgId || !id) throw new Error('Org ID and Bill ID required')
      const base = buildBillPayload(data)
      await updateDoc(doc(db, 'organisations', orgId, 'subcontractor_bills', id), {
        ...base,
        updatedAt: serverTimestamp(),
        lastUpdatedBy: user?.name || user?.email || 'User',
        lastUpdatedById: user?.uid || null
      })

      await emitAudit(
        'Update Sub-Contractor Bill/Expense',
        `Updated ${base.entryKind} ${base.billNo || id} for ${base.subcontractorName} (₹${base.amount}, Status: ${base.status})`
      )
    },
    [orgId, user, emitAudit]
  )

  const deleteBill = useCallback(
    async (id, label = '') => {
      if (!orgId || !id) throw new Error('Org ID and Bill ID required')
      await deleteDoc(doc(db, 'organisations', orgId, 'subcontractor_bills', id))
      await emitAudit(
        'Delete Sub-Contractor Bill/Expense',
        `Deleted sub-contractor bill/expense${label ? `: ${label}` : ` (${id})`}`
      )
    },
    [orgId, emitAudit]
  )

  return {
    bills: effectiveBills,
    loading,
    error,
    addBill,
    updateBill,
    deleteBill
  }
}
