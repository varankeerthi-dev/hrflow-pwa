import { useState, useEffect, useCallback, useMemo } from 'react'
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
  serverTimestamp,
  setDoc,
  arrayUnion,
  arrayRemove
} from 'firebase/firestore'

function getTodayIsoDate() {
  return new Date().toISOString().split('T')[0]
}

function sanitizeWorkers(rawWorkers) {
  if (!Array.isArray(rawWorkers)) return []
  return rawWorkers
    .map((w, idx) => {
      if (typeof w === 'string') {
        const trimmed = w.trim()
        return trimmed ? { id: `w_${idx}_${trimmed.toLowerCase().replace(/[^a-z0-9]/g, '')}`, name: trimmed, mobile: '', trade: '' } : null
      }
      const name = String(w?.name || '').trim()
      if (!name) return null
      return {
        id: String(w?.id || `w_${Date.now()}_${idx}`),
        name,
        mobile: String(w?.mobile || '').replace(/[^0-9+ -]/g, '').slice(0, 15).trim(),
        trade: String(w?.trade || '').trim()
      }
    })
    .filter(Boolean)
}

function sanitizeSiteRates(rawSiteRates) {
  if (!Array.isArray(rawSiteRates)) return []
  const seen = new Set()
  return rawSiteRates
    .map((entry) => {
      const siteName = String(entry?.siteName || '').trim()
      const dailyRate = Math.max(0, Number(entry?.dailyRate || 0))
      if (!siteName || seen.has(siteName.toLowerCase())) return null
      seen.add(siteName.toLowerCase())
      return {
        siteName,
        dailyRate: Number.isFinite(dailyRate) ? dailyRate : 0
      }
    })
    .filter(Boolean)
}

/**
 * Resolves effective per-day salary/wage rate for a sub-contractor at a given site.
 * Priority: exact site override -> default profile dailyRate -> 0.
 */
export function resolveContractorDailyRate(contractor, siteOrRemarks = '') {
  if (!contractor) return 0
  const siteRates = Array.isArray(contractor.siteRates) ? contractor.siteRates : []
  const rawSiteTokens = String(siteOrRemarks || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  for (const token of rawSiteTokens) {
    const match = siteRates.find(
      (sr) => sr.siteName && sr.siteName.trim().toLowerCase() === token.toLowerCase()
    )
    if (match && Number(match.dailyRate) > 0) {
      return Number(match.dailyRate)
    }
  }

  return Math.max(0, Number(contractor.dailyRate || 0)) || 0
}

/**
 * Hook to manage multi-tenant Sub-Contractors for an organization.
 * Automatically synchronizes with organisations/{orgId}/subcontractors
 * and legacy organisations/{orgId}.subcontractorNames.
 */
export function useSubcontractors(orgId, user) {
  const [subcontractors, setSubcontractors] = useState([])
  const [legacyOrgNames, setLegacyOrgNames] = useState([])
  const [loadedOrgId, setLoadedOrgId] = useState(null)
  const [error, setError] = useState(null)

  // Real-time listener for subcontractors subcollection + org legacy names
  useEffect(() => {
    if (!orgId) {
      return undefined
    }

    const subCol = collection(db, 'organisations', orgId, 'subcontractors')
    const q = query(subCol, orderBy('name', 'asc'))

    const unsubscribeSubs = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data()
        }))
        setSubcontractors(list)
        setLoadedOrgId(orgId)
        setError(null)
      },
      (err) => {
        console.error('Error fetching subcontractors:', err)
        setError(err.message)
        setLoadedOrgId(orgId)
      }
    )

    const unsubscribeOrg = onSnapshot(
      doc(db, 'organisations', orgId),
      (orgSnap) => {
        if (!orgSnap.exists()) {
          setLegacyOrgNames([])
          return
        }
        const names = Array.isArray(orgSnap.data()?.subcontractorNames)
          ? orgSnap.data().subcontractorNames.map((n) => String(n || '').trim()).filter(Boolean)
          : []
        setLegacyOrgNames(names)
      },
      (err) => {
        console.warn('Error fetching legacy subcontractor names:', err)
      }
    )

    return () => {
      unsubscribeSubs()
      unsubscribeOrg()
    }
  }, [orgId])

  const effectiveSubcontractors = useMemo(() => (orgId ? subcontractors : []), [orgId, subcontractors])
  const effectiveLegacyNames = useMemo(() => (orgId ? legacyOrgNames : []), [orgId, legacyOrgNames])
  const loading = Boolean(orgId) && loadedOrgId !== orgId

  // Active sub-contractor profiles only
  const activeSubcontractors = useMemo(() => {
    return effectiveSubcontractors.filter((s) => (s.status || 'Active') !== 'Inactive' && s.name?.trim())
  }, [effectiveSubcontractors])

  // Extract distinct active subcontractor names (including legacy org names not yet profiled)
  const subcontractorNames = useMemo(() => {
    const profileMap = new Map()
    effectiveSubcontractors.forEach((s) => {
      if (s.name?.trim()) {
        profileMap.set(s.name.trim().toLowerCase(), s)
      }
    })
    const activeNames = activeSubcontractors.map((s) => s.name.trim())
    const seen = new Set(activeNames.map((n) => n.toLowerCase()))
    effectiveLegacyNames.forEach((legacyName) => {
      const key = legacyName.toLowerCase()
      const profile = profileMap.get(key)
      // Only include legacy name if not explicitly marked Inactive in subcontractors collection
      if (!profile && !seen.has(key)) {
        seen.add(key)
        activeNames.push(legacyName)
      }
    })
    return activeNames.sort((a, b) => a.localeCompare(b))
  }, [effectiveSubcontractors, activeSubcontractors, effectiveLegacyNames])

  const buildPayload = useCallback(
    (contractorData, existingRecord = null) => {
      const name = (contractorData.name || '').trim()
      const cleanPan = (contractorData.pan || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
      const cleanGst = (contractorData.gst || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)
      const cleanIfsc = (contractorData.ifsc || contractorData.bankAccount?.ifsc || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 11)
      const cleanAadhar = String(contractorData.aadharNo || '').replace(/\D/g, '').slice(0, 12)
      const gpayNo = (contractorData.gpayNo || contractorData.upi || '').trim()
      const altGpayNo = (contractorData.altGpayNo || '').trim()
      const contractorType = contractorData.contractorType === 'company' ? 'company' : 'individual'
      const salutation = contractorData.salutation === 'Mrs' ? 'Mrs' : 'Mr'
      const status = contractorData.status === 'Inactive' ? 'Inactive' : 'Active'
      const statusEffectiveDate = (contractorData.statusEffectiveDate || existingRecord?.statusEffectiveDate || getTodayIsoDate()).trim()

      const prevHistory = Array.isArray(existingRecord?.statusHistory) ? existingRecord.statusHistory : []
      const prevStatus = existingRecord?.status || 'Active'
      const statusChanged = existingRecord ? prevStatus !== status : true
      const statusHistory = statusChanged
        ? [
            ...prevHistory,
            {
              status,
              effectiveDate: statusEffectiveDate,
              changedAt: new Date().toISOString(),
              changedBy: user?.name || user?.email || 'User',
              changedById: user?.uid || null
            }
          ]
        : prevHistory

      return {
        salutation,
        contractorType,
        name,
        mobile: (contractorData.mobile || '').trim(),
        gpayNo,
        altGpayNo,
        upi: gpayNo,
        aadharNo: cleanAadhar,
        address: (contractorData.address || '').trim(),
        pan: cleanPan,
        gst: cleanGst,
        bankAccount: {
          bankName: (contractorData.bankName || contractorData.bankAccount?.bankName || '').trim(),
          accountNumber: (contractorData.accountNumber || contractorData.bankAccount?.accountNumber || '').trim(),
          ifsc: cleanIfsc,
          holderName: (contractorData.holderName || contractorData.bankAccount?.holderName || name).trim()
        },
        workers: contractorType === 'company' ? sanitizeWorkers(contractorData.workers) : [],
        emergencyContact: (contractorData.emergencyContact || '').trim(),
        bloodGroup: (contractorData.bloodGroup || '').trim(),
        specialization: (contractorData.specialization || '').trim(),
        dailyRate: Math.max(0, Number(contractorData.dailyRate || 0)) || 0,
        siteRates: sanitizeSiteRates(contractorData.siteRates),
        tdsPercent: Math.max(0, Math.min(100, Number(contractorData.tdsPercent || 0) || 0)),
        status,
        statusEffectiveDate,
        statusHistory,
        notes: (contractorData.notes || '').trim()
      }
    },
    [user]
  )

  // Add new subcontractor with audit logging
  const addSubcontractor = useCallback(
    async (contractorData) => {
      if (!orgId) throw new Error('Organization ID is required')
      const name = (contractorData.name || '').trim()
      if (!name) throw new Error('Contractor Name is required')

      const base = buildPayload(contractorData, null)
      const docPayload = {
        ...base,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdById: user?.uid || null,
        createdBy: user?.name || user?.email || 'User'
      }

      const docRef = await addDoc(collection(db, 'organisations', orgId, 'subcontractors'), docPayload)

      try {
        await setDoc(
          doc(db, 'organisations', orgId),
          { subcontractorNames: arrayUnion(name) },
          { merge: true }
        )
      } catch (err) {
        console.warn('Could not sync subcontractor name to root org:', err)
      }

      try {
        await addDoc(collection(db, 'organisations', orgId, 'audit_logs'), {
          module: 'Sub-Contractor',
          action: 'Add Subcontractor',
          details: `Added ${base.contractorType} sub-contractor: ${base.salutation}. ${name} (Status: ${base.status}, Mobile: ${base.mobile || 'N/A'})`,
          userName: user?.name || user?.email || 'User',
          userId: user?.uid || null,
          timestamp: serverTimestamp()
        })
      } catch (auditErr) {
        console.warn('Audit log write error:', auditErr)
      }

      return { id: docRef.id, ...docPayload }
    },
    [orgId, user, buildPayload]
  )

  // Update existing subcontractor with status effective-date tracking & audit logging
  const updateSubcontractor = useCallback(
    async (id, contractorData, previousRecordOrName) => {
      if (!orgId || !id) throw new Error('Org ID and Contractor ID required')
      const existingRecord = typeof previousRecordOrName === 'object' && previousRecordOrName !== null
        ? previousRecordOrName
        : subcontractors.find((s) => s.id === id) || { name: previousRecordOrName || '' }
      const previousName = existingRecord?.name || (typeof previousRecordOrName === 'string' ? previousRecordOrName : '')
      const name = (contractorData.name || '').trim()
      if (!name) throw new Error('Contractor Name is required')

      const base = buildPayload(contractorData, existingRecord)
      const updatePayload = {
        ...base,
        updatedAt: serverTimestamp(),
        lastUpdatedBy: user?.name || user?.email || 'User',
        lastUpdatedById: user?.uid || null
      }

      await updateDoc(doc(db, 'organisations', orgId, 'subcontractors', id), updatePayload)

      if (previousName && previousName !== name) {
        try {
          await setDoc(
            doc(db, 'organisations', orgId),
            { subcontractorNames: arrayRemove(previousName) },
            { merge: true }
          )
          await setDoc(
            doc(db, 'organisations', orgId),
            { subcontractorNames: arrayUnion(name) },
            { merge: true }
          )
        } catch (err) {
          console.warn('Could not update subcontractor name in root org:', err)
        }
      }

      try {
        const statusNote = existingRecord?.status && existingRecord.status !== base.status
          ? ` | Status changed ${existingRecord.status} -> ${base.status} (Effective ${base.statusEffectiveDate})`
          : ''
        await addDoc(collection(db, 'organisations', orgId, 'audit_logs'), {
          module: 'Sub-Contractor',
          action: 'Update Subcontractor',
          details: `Updated sub-contractor: ${base.salutation}. ${name}${statusNote}`,
          userName: user?.name || user?.email || 'User',
          userId: user?.uid || null,
          timestamp: serverTimestamp()
        })
      } catch (auditErr) {
        console.warn('Audit log write error:', auditErr)
      }
    },
    [orgId, user, subcontractors, buildPayload]
  )

  // Delete subcontractor with audit logging
  const deleteSubcontractor = useCallback(
    async (id, contractorName) => {
      if (!orgId || !id) throw new Error('Org ID and Contractor ID required')

      await deleteDoc(doc(db, 'organisations', orgId, 'subcontractors', id))

      if (contractorName) {
        try {
          await setDoc(
            doc(db, 'organisations', orgId),
            { subcontractorNames: arrayRemove(contractorName) },
            { merge: true }
          )
        } catch (err) {
          console.warn('Could not remove subcontractor name from root org:', err)
        }
      }

      try {
        await addDoc(collection(db, 'organisations', orgId, 'audit_logs'), {
          module: 'Sub-Contractor',
          action: 'Delete Subcontractor',
          details: `Deleted sub-contractor: ${contractorName || id}`,
          userName: user?.name || user?.email || 'User',
          userId: user?.uid || null,
          timestamp: serverTimestamp()
        })
      } catch (auditErr) {
        console.warn('Audit log write error:', auditErr)
      }
    },
    [orgId, user]
  )

  // Quick inline add name (used by Advance-Expense fast category flow)
  const quickAddSubcontractorName = useCallback(
    async (rawName) => {
      const name = (rawName || '').trim()
      if (!name || !orgId) return null

      const existing = subcontractors.find((s) => s.name?.toLowerCase() === name.toLowerCase())
      if (existing) return existing

      return addSubcontractor({
        name,
        status: 'Active',
        contractorType: 'individual',
        salutation: 'Mr',
        statusEffectiveDate: getTodayIsoDate()
      })
    },
    [orgId, subcontractors, addSubcontractor]
  )

  return {
    subcontractors: effectiveSubcontractors,
    activeSubcontractors,
    legacyOrgNames: effectiveLegacyNames,
    subcontractorNames,
    loading,
    error,
    addSubcontractor,
    updateSubcontractor,
    deleteSubcontractor,
    quickAddSubcontractorName
  }
}
