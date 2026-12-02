import { useState, useEffect, useCallback } from 'react'
import { db } from '../lib/firebase'
import {
  collection,
  doc,
  addDoc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from 'firebase/firestore'

/**
 * Real-time hook for sub-contractor bills and direct site expenses
 * stored under organisations/{orgId}/subcontractor_bills (plus 30-day trash).
 */
export function useSubcontractorBills(orgId, user) {
  const [bills, setBills] = useState([])
  const [deletedBills, setDeletedBills] = useState([])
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

    const delCol = collection(db, 'organisations', orgId, 'deleted_subcontractor_bills')
    const delQ = query(delCol, orderBy('deletedAtMs', 'desc'))
    const unsubDeleted = onSnapshot(
      delQ,
      (snapshot) => {
        const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
        setDeletedBills(
          snapshot.docs
            .map((d) => ({ deletedDocId: d.id, ...d.data() }))
            .filter((item) => !item.deletedAtMs || item.deletedAtMs >= cutoff)
        )
      },
      () => {}
    )

    return () => {
      unsubscribe()
      unsubDeleted()
    }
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
    const paidByType = ['employee', 'company_account'].includes(data.paidByType) ? data.paidByType : ''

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
      paymentMode: String(data.paymentMode || '').trim(),
      paidByType,
      paidByEmployeeId: paidByType === 'employee' ? String(data.paidByEmployeeId || '') : '',
      paidByEmployeeName: String(data.paidByEmployeeName || '').trim(),
      companyAccount: paidByType === 'company_account' ? String(data.companyAccount || '').trim() : '',
      deductFromPayable: entryKind === 'expense' ? Boolean(data.deductFromPayable) : false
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
      const targetRef = doc(db, 'organisations', orgId, 'subcontractor_bills', id)
      const snap = await getDoc(targetRef)
      if (snap.exists()) {
        await setDoc(doc(db, 'organisations', orgId, 'deleted_subcontractor_bills', id), {
          ...snap.data(),
          originalId: id,
          deletedAt: serverTimestamp(),
          deletedAtMs: Date.now(),
          deletedBy: user?.name || user?.email || 'User',
          deletedById: user?.uid || null
        })
      }
      await deleteDoc(targetRef)
      await emitAudit(
        'Delete Sub-Contractor Bill/Expense',
        `Moved sub-contractor bill/expense to Recently Deleted${label ? `: ${label}` : ` (${id})`}`
      )
    },
    [orgId, user, emitAudit]
  )

  const restoreBill = useCallback(
    async (deletedDocId) => {
      if (!orgId || !deletedDocId) throw new Error('Org ID and Deleted ID required')
      const delRef = doc(db, 'organisations', orgId, 'deleted_subcontractor_bills', deletedDocId)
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
      await setDoc(doc(db, 'organisations', orgId, 'subcontractor_bills', restoreId), {
        ...restoredData,
        restoredAt: serverTimestamp(),
        restoredBy: user?.name || user?.email || 'User'
      })
      await deleteDoc(delRef)
      await emitAudit(
        'Restore Sub-Contractor Bill/Expense',
        `Restored ${restoredData.entryKind || 'bill'} ${restoredData.billNo || restoreId} for ${restoredData.subcontractorName || ''}`
      )
    },
    [orgId, user, emitAudit]
  )

  return {
    bills: effectiveBills,
    deletedBills: orgId ? deletedBills : [],
    loading,
    error,
    addBill,
    updateBill,
    deleteBill,
    restoreBill
  }
}
