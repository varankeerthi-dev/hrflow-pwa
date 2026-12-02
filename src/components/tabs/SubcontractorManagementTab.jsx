import React, { useState, useMemo, useEffect } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../../lib/firebase'
import { useAuth } from '../../hooks/useAuth'
import { useSubcontractors } from '../../hooks/useSubcontractors'
import { formatINR } from '../../lib/salaryUtils'
import Modal from '../ui/Modal'
import Spinner from '../ui/Spinner'
import {
  HardHat,
  Plus,
  Search,
  Phone,
  MapPin,
  CreditCard,
  AlertCircle,
  Edit2,
  Trash2,
  Copy,
  Check,
  Building,
  Building2,
  User,
  Users,
  ShieldCheck,
  Calendar,
  IndianRupee,
  X
} from 'lucide-react'

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']

function getTodayIsoDate() {
  return new Date().toISOString().split('T')[0]
}

const getInitialFormState = () => ({
  salutation: 'Mr',
  contractorType: 'individual',
  name: '',
  mobile: '',
  gpayNo: '',
  altGpayNo: '',
  aadharNo: '',
  address: '',
  pan: '',
  gst: '',
  bankName: '',
  accountNumber: '',
  ifsc: '',
  holderName: '',
  emergencyContact: '',
  bloodGroup: '',
  specialization: '',
  dailyRate: '',
  siteRates: [],
  tdsPercent: '',
  workers: [],
  status: 'Active',
  statusEffectiveDate: getTodayIsoDate(),
  notes: ''
})

export default function SubcontractorManagementTab() {
  const { user } = useAuth()
  const {
    subcontractors,
    legacyOrgNames = [],
    loading,
    addSubcontractor,
    updateSubcontractor,
    deleteSubcontractor
  } = useSubcontractors(user?.orgId, user)

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all') // 'all', 'Active', 'Inactive'
  const [typeFilter, setTypeFilter] = useState('all') // 'all', 'individual', 'company'
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingContractor, setEditingContractor] = useState(null)
  const [originalStatus, setOriginalStatus] = useState('Active')
  const [formData, setFormData] = useState(getInitialFormState)
  const [workerDraft, setWorkerDraft] = useState({ name: '', mobile: '', trade: '' })
  const [siteRateDraft, setSiteRateDraft] = useState({ siteName: '', dailyRate: '' })
  const [orgSiteOptions, setOrgSiteOptions] = useState([])
  const [formErrors, setFormErrors] = useState({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const [selectedDetailsContractor, setSelectedDetailsContractor] = useState(null)

  useEffect(() => {
    if (!user?.orgId) return
    getDoc(doc(db, 'organisations', user.orgId))
      .then((snap) => {
        if (!snap.exists()) return
        const data = snap.data()
        const reg = Array.isArray(data?.siteConfig?.regular) ? data.siteConfig.regular : []
        const rare = Array.isArray(data?.siteConfig?.rare) ? data.siteConfig.rare : []
        const rem = Array.isArray(data?.remarksOptions) ? data.remarksOptions : []
        setOrgSiteOptions([...new Set([...reg, ...rare, ...rem].filter(Boolean))])
      })
      .catch(() => {})
  }, [user?.orgId])

  const isAdmin = user?.role?.toLowerCase() === 'admin'

  const canModify = (contractor) => {
    if (!user) return false
    if (isAdmin) return true
    return (
      contractor.createdById === user.uid ||
      contractor.createdBy === user.name ||
      contractor.createdBy === user.email
    )
  }

  const handleOpenAddModal = () => {
    setEditingContractor(null)
    setOriginalStatus('Active')
    setFormData(getInitialFormState())
    setWorkerDraft({ name: '', mobile: '', trade: '' })
    setSiteRateDraft({ siteName: '', dailyRate: '' })
    setFormErrors({})
    setIsModalOpen(true)
  }

  const handleOpenAddWithPrefillName = (prefillName) => {
    setEditingContractor(null)
    setOriginalStatus('Active')
    setFormData({
      ...getInitialFormState(),
      name: String(prefillName || '').trim()
    })
    setWorkerDraft({ name: '', mobile: '', trade: '' })
    setSiteRateDraft({ siteName: '', dailyRate: '' })
    setFormErrors({})
    setIsModalOpen(true)
  }

  const handleOpenEditModal = (contractor) => {
    const currentStatus = contractor.status === 'Inactive' ? 'Inactive' : 'Active'
    setEditingContractor(contractor)
    setOriginalStatus(currentStatus)
    setFormData({
      salutation: contractor.salutation === 'Mrs' ? 'Mrs' : 'Mr',
      contractorType: contractor.contractorType === 'company' ? 'company' : 'individual',
      name: contractor.name || '',
      mobile: contractor.mobile || '',
      gpayNo: contractor.gpayNo || contractor.upi || '',
      altGpayNo: contractor.altGpayNo || '',
      aadharNo: contractor.aadharNo || '',
      address: contractor.address || '',
      pan: contractor.pan || '',
      gst: contractor.gst || '',
      bankName: contractor.bankAccount?.bankName || '',
      accountNumber: contractor.bankAccount?.accountNumber || '',
      ifsc: contractor.bankAccount?.ifsc || '',
      holderName: contractor.bankAccount?.holderName || '',
      emergencyContact: contractor.emergencyContact || '',
      bloodGroup: contractor.bloodGroup || '',
      specialization: contractor.specialization || '',
      dailyRate: contractor.dailyRate ? String(contractor.dailyRate) : '',
      siteRates: Array.isArray(contractor.siteRates) ? contractor.siteRates : [],
      tdsPercent: contractor.tdsPercent != null && contractor.tdsPercent !== 0 ? String(contractor.tdsPercent) : '',
      workers: Array.isArray(contractor.workers) ? contractor.workers : [],
      status: currentStatus,
      statusEffectiveDate: contractor.statusEffectiveDate || getTodayIsoDate(),
      notes: contractor.notes || ''
    })
    setWorkerDraft({ name: '', mobile: '', trade: '' })
    setSiteRateDraft({ siteName: '', dailyRate: '' })
    setFormErrors({})
    setIsModalOpen(true)
  }

  const handleInputChange = (field, value) => {
    let sanitized = value

    if (field === 'pan') {
      sanitized = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
    } else if (field === 'gst') {
      sanitized = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)
    } else if (field === 'ifsc') {
      sanitized = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11)
    } else if (field === 'aadharNo') {
      sanitized = value.replace(/\D/g, '').slice(0, 12)
    } else if (field === 'mobile' || field === 'emergencyContact') {
      sanitized = value.replace(/[^0-9+ -]/g, '').slice(0, 15)
    }

    setFormData((prev) => {
      const next = { ...prev, [field]: sanitized }
      // When toggling Active <-> Inactive on edit, default effective date to today so user enters/confirms the change date
      if (field === 'status' && editingContractor && sanitized !== originalStatus) {
        next.statusEffectiveDate = getTodayIsoDate()
      }
      return next
    })
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: null }))
    }
  }

  const handleAddWorker = () => {
    const trimmed = workerDraft.name.trim()
    if (!trimmed) return
    const nextWorker = {
      id: `w_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      mobile: workerDraft.mobile.replace(/[^0-9+ -]/g, '').slice(0, 15).trim(),
      trade: workerDraft.trade.trim()
    }
    setFormData((prev) => ({
      ...prev,
      workers: [...(prev.workers || []), nextWorker]
    }))
    setWorkerDraft({ name: '', mobile: '', trade: '' })
  }

  const handleRemoveWorker = (workerId) => {
    setFormData((prev) => ({
      ...prev,
      workers: (prev.workers || []).filter((w) => w.id !== workerId)
    }))
  }

  const handleAddSiteRate = () => {
    const siteName = siteRateDraft.siteName.trim()
    const rate = Number(siteRateDraft.dailyRate || 0)
    if (!siteName || !Number.isFinite(rate) || rate <= 0) return
    setFormData((prev) => {
      const filtered = (prev.siteRates || []).filter(
        (sr) => sr.siteName.trim().toLowerCase() !== siteName.toLowerCase()
      )
      return {
        ...prev,
        siteRates: [...filtered, { siteName, dailyRate: rate }]
      }
    })
    setSiteRateDraft({ siteName: '', dailyRate: '' })
  }

  const handleRemoveSiteRate = (siteName) => {
    setFormData((prev) => ({
      ...prev,
      siteRates: (prev.siteRates || []).filter(
        (sr) => sr.siteName.trim().toLowerCase() !== String(siteName || '').trim().toLowerCase()
      )
    }))
  }

  const isStatusTransition = Boolean(editingContractor && formData.status !== originalStatus)

  const validateForm = () => {
    const errors = {}
    if (!formData.name.trim()) {
      errors.name = formData.contractorType === 'company' ? 'Company Name is required' : 'Contractor Name is required'
    }
    if (formData.pan && formData.pan.length !== 10) {
      errors.pan = 'PAN must be 10 uppercase alphanumeric characters'
    }
    if (formData.gst && formData.gst.length !== 15) {
      errors.gst = 'GST must be 15 uppercase alphanumeric characters'
    }
    if (formData.aadharNo && formData.aadharNo.length !== 12) {
      errors.aadharNo = 'Aadhar Number must be 12 digits'
    }
    if (formData.ifsc && formData.ifsc.length !== 11) {
      errors.ifsc = 'IFSC must be 11 characters'
    }
    if (isStatusTransition && !formData.statusEffectiveDate) {
      errors.statusEffectiveDate = 'Effective date is required when changing status'
    }
    setFormErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validateForm()) return

    setIsSubmitting(true)
    try {
      // Auto-include typed worker draft if user forgot to click Add
      const finalWorkers = workerDraft.name.trim() && formData.contractorType === 'company'
        ? [
            ...(formData.workers || []),
            {
              id: `w_${Date.now()}`,
              name: workerDraft.name.trim(),
              mobile: workerDraft.mobile.replace(/[^0-9+ -]/g, '').slice(0, 15).trim(),
              trade: workerDraft.trade.trim()
            }
          ]
        : formData.workers

      const draftSiteName = siteRateDraft.siteName.trim()
      const draftSiteRate = Number(siteRateDraft.dailyRate || 0)
      const finalSiteRates =
        draftSiteName && Number.isFinite(draftSiteRate) && draftSiteRate > 0
          ? [
              ...(formData.siteRates || []).filter(
                (sr) => sr.siteName.trim().toLowerCase() !== draftSiteName.toLowerCase()
              ),
              { siteName: draftSiteName, dailyRate: draftSiteRate }
            ]
          : formData.siteRates

      const payload = { ...formData, workers: finalWorkers, siteRates: finalSiteRates }

      if (editingContractor) {
        await updateSubcontractor(editingContractor.id, payload, editingContractor)
      } else {
        await addSubcontractor(payload)
      }
      setIsModalOpen(false)
    } catch (err) {
      console.error('Failed to save subcontractor:', err)
      setFormErrors((prev) => ({ ...prev, submit: err.message || 'Failed to save contractor' }))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteConfirmTarget) return
    try {
      await deleteSubcontractor(deleteConfirmTarget.id, deleteConfirmTarget.name)
      setDeleteConfirmTarget(null)
    } catch (err) {
      console.error('Failed to delete subcontractor:', err)
      alert(err.message || 'Failed to delete subcontractor')
    }
  }

  const handleCopy = (text, id) => {
    if (!text) return
    navigator.clipboard.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1800)
  }

  const filteredContractors = useMemo(() => {
    return subcontractors.filter((item) => {
      const itemStatus = item.status === 'Inactive' ? 'Inactive' : 'Active'
      const itemType = item.contractorType === 'company' ? 'company' : 'individual'
      if (statusFilter !== 'all' && itemStatus !== statusFilter) return false
      if (typeFilter !== 'all' && itemType !== typeFilter) return false
      if (!searchQuery.trim()) return true

      const q = searchQuery.toLowerCase()
      const fields = [
        item.name,
        item.mobile,
        item.gpayNo,
        item.altGpayNo,
        item.upi,
        item.aadharNo,
        item.pan,
        item.gst,
        item.specialization,
        item.address,
        ...(Array.isArray(item.workers) ? item.workers.map((w) => w.name) : [])
      ]
      return fields.some((f) => String(f || '').toLowerCase().includes(q))
    })
  }, [subcontractors, searchQuery, statusFilter, typeFilter])

  const stats = useMemo(() => {
    const total = subcontractors.length
    const active = subcontractors.filter((s) => s.status !== 'Inactive').length
    const companies = subcontractors.filter((s) => s.contractorType === 'company').length
    const individuals = total - companies
    return { total, active, companies, individuals }
  }, [subcontractors])

  // Previously saved sub-contractor names from legacy org list that don't yet have a full profile document
  const unprofiledLegacyNames = useMemo(() => {
    const profileNames = new Set(subcontractors.map((s) => String(s.name || '').trim().toLowerCase()))
    return legacyOrgNames.filter((name) => name && !profileNames.has(name.trim().toLowerCase()))
  }, [subcontractors, legacyOrgNames])

  return (
    <div className="flex flex-col h-full bg-white font-body p-3 sm:p-6 space-y-4 sm:space-y-5">
      {/* Top Header / Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 font-heading tracking-tight">
              Sub-Contractors Directory
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 font-mono">
              {stats.total}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 font-body">
            Configure individuals and contractor firms, company workers, GPay/bank details, KYC, and Active/Inactive status
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="h-10 sm:h-9 w-full sm:w-auto px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98]"
          >
            <Plus size={16} />
            <span>New Sub-Contractor</span>
          </button>
        </div>
      </div>

      {/* Quick Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Registered</div>
          <div className="text-xl font-bold text-slate-900 font-mono mt-1">{stats.total}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
          <div className="text-[11px] font-semibold text-emerald-600 uppercase tracking-wider">Active</div>
          <div className="text-xl font-bold text-emerald-700 font-mono mt-1">{stats.active}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
          <div className="text-[11px] font-semibold text-blue-600 uppercase tracking-wider">Companies / Firms</div>
          <div className="text-xl font-bold text-blue-700 font-mono mt-1">{stats.companies}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
          <div className="text-[11px] font-semibold text-purple-600 uppercase tracking-wider">Individuals</div>
          <div className="text-xl font-bold text-purple-700 font-mono mt-1">{stats.individuals}</div>
        </div>
      </div>

      {/* Unprofiled Legacy Sub-Contractor Names Banner */}
      {unprofiledLegacyNames.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-2xs space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-slate-900 font-heading">
                  Previously Saved Sub-Contractors Missing Full Profiles ({unprofiledLegacyNames.length})
                </h3>
                <p className="text-[11px] text-slate-600 font-body">
                  These names still appear across Advance/Expense, Attendance, and Reports as fallback options. Click to add Mr/Mrs, Individual/Company type, Mobile, GPay, Aadhar, PAN, or GST.
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {unprofiledLegacyNames.map((legacyName) => (
              <button
                key={legacyName}
                type="button"
                onClick={() => handleOpenAddWithPrefillName(legacyName)}
                className="h-8 px-3 rounded-md border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>{legacyName}</span>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-blue-600">
                  <Plus size={12} /> Complete Profile
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-white">
        <div className="relative w-full md:w-80">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, worker, phone, GPay, Aadhar, PAN..."
            className="h-9 w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body shadow-2xs outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
            >
              Clear
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="text-xs font-medium text-slate-500 mr-1">Type:</span>
            {[
              { id: 'all', label: 'All' },
              { id: 'individual', label: 'Individual' },
              { id: 'company', label: 'Company' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  typeFilter === t.id
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <span className="text-xs font-medium text-slate-500 mr-1">Status:</span>
            {['all', 'Active', 'Inactive'].map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`h-8 px-2.5 rounded-md text-xs font-semibold capitalize transition-all cursor-pointer ${
                  statusFilter === status
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {status === 'all' ? 'All' : status}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Content Area */}
      {loading ? (
        <div className="flex flex-col items-center justify-center p-12 bg-white rounded-xl border border-slate-200">
          <Spinner size="lg" />
          <span className="text-xs text-slate-500 mt-2">Loading sub-contractors...</span>
        </div>
      ) : filteredContractors.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-12 bg-white rounded-2xl border border-slate-200 text-center shadow-2xs">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3">
            <HardHat size={24} />
          </div>
          <h3 className="text-base font-bold text-slate-900 font-heading">
            {searchQuery || statusFilter !== 'all' || typeFilter !== 'all'
              ? 'No matching sub-contractors found'
              : 'No Sub-Contractors Yet'}
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mt-1 mb-4 font-body">
            {searchQuery || statusFilter !== 'all' || typeFilter !== 'all'
              ? 'Try adjusting your search terms or filter settings.'
              : 'Add your first individual worker or sub-contractor firm to enable site logging, bills, and payments.'}
          </p>
          {!searchQuery && statusFilter === 'all' && typeFilter === 'all' && (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus size={16} />
              <span>Add First Sub-Contractor</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredContractors.map((contractor) => {
            const isCompany = contractor.contractorType === 'company'
            const gpay = contractor.gpayNo || contractor.upi || ''
            const hasBank = !!(contractor.bankAccount?.accountNumber || gpay || contractor.altGpayNo)
            const hasTax = !!(contractor.pan || contractor.gst || contractor.aadharNo)
            const workersList = Array.isArray(contractor.workers) ? contractor.workers : []
            const isUserPermitted = canModify(contractor)

            return (
              <div
                key={contractor.id}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs hover:shadow-md transition-shadow flex flex-col justify-between relative group"
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                            isCompany
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : 'bg-purple-50 text-purple-700 border-purple-200'
                          }`}
                        >
                          {isCompany ? <Building2 size={10} /> : <User size={10} />}
                          {isCompany ? 'Company' : 'Individual'}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                            contractor.status === 'Inactive'
                              ? 'bg-slate-100 text-slate-600 border border-slate-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {contractor.status || 'Active'}
                        </span>
                      </div>

                      <h2 className="text-base font-bold text-slate-900 font-heading truncate mt-1.5">
                        {contractor.salutation ? `${contractor.salutation}. ` : ''}
                        {contractor.name}
                      </h2>

                      <div className="flex items-center gap-2 flex-wrap mt-0.5">
                        {contractor.specialization && (
                          <span className="text-xs text-blue-600 font-medium font-body">
                            {contractor.specialization}
                          </span>
                        )}
                        {contractor.statusEffectiveDate && (
                          <span className="text-[10px] text-slate-500 font-mono">
                            (Eff: {contractor.statusEffectiveDate})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isUserPermitted && (
                        <>
                          <button
                            type="button"
                            title="Edit Sub-Contractor"
                            onClick={() => handleOpenEditModal(contractor)}
                            className="h-9 w-9 sm:h-auto sm:w-auto sm:p-1.5 flex items-center justify-center text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            title="Delete Sub-Contractor"
                            onClick={() => setDeleteConfirmTarget(contractor)}
                            className="h-9 w-9 sm:h-auto sm:w-auto sm:p-1.5 flex items-center justify-center text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Contact Info */}
                  <div className="space-y-1.5 text-xs text-slate-600 border-t border-slate-100 pt-2.5 mb-3 font-body">
                    {contractor.mobile && (
                      <div className="flex items-center gap-2">
                        <Phone size={13} className="text-slate-400 shrink-0" />
                        <span className="font-mono text-slate-800 font-medium">{contractor.mobile}</span>
                      </div>
                    )}
                    {contractor.address && (
                      <div className="flex items-start gap-2">
                        <MapPin size={13} className="text-slate-400 shrink-0 mt-0.5" />
                        <span className="line-clamp-2 text-slate-600">{contractor.address}</span>
                      </div>
                    )}
                    {isCompany && workersList.length > 0 && (
                      <div className="flex items-start gap-2 pt-0.5">
                        <Users size={13} className="text-blue-500 shrink-0 mt-0.5" />
                        <div className="flex flex-wrap gap-1">
                          {workersList.slice(0, 4).map((w) => (
                            <span key={w.id || w.name} className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                              {w.name}
                            </span>
                          ))}
                          {workersList.length > 4 && (
                            <span className="rounded bg-blue-50 text-blue-700 px-1.5 py-0.5 text-[10px] font-semibold">
                              +{workersList.length - 4} more
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                    {/* Pay Rate, Site Overrides & TDS */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {Number(contractor.dailyRate) > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-mono font-bold text-emerald-800">
                          <IndianRupee size={10} />
                          {formatINR(contractor.dailyRate)}/day
                        </span>
                      ) : !isCompany && isUserPermitted ? (
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(contractor)}
                          className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 hover:bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 cursor-pointer"
                        >
                          <Plus size={10} />
                          <span>Set Rate/day</span>
                        </button>
                      ) : null}

                      {Array.isArray(contractor.siteRates) && contractor.siteRates.length > 0 && (
                        <span
                          title={contractor.siteRates.map((sr) => `${sr.siteName}: ${formatINR(sr.dailyRate)}`).join(', ')}
                          className="inline-flex items-center rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700"
                        >
                          +{contractor.siteRates.length} site rate{contractor.siteRates.length > 1 ? 's' : ''}
                        </span>
                      )}

                      {Number(contractor.tdsPercent) > 0 && (
                        <span className="inline-flex items-center rounded bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-mono font-semibold text-slate-700">
                          TDS {contractor.tdsPercent}%
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Tax & KYC Pills */}
                  {hasTax && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-3">
                      {contractor.aadharNo && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono font-semibold text-slate-800">
                          <span className="text-[9px] uppercase text-slate-500 font-body">Aadhar:</span>
                          <span>{contractor.aadharNo}</span>
                        </div>
                      )}
                      {contractor.pan && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono font-semibold text-slate-800">
                          <span className="text-[9px] uppercase text-slate-500 font-body">PAN:</span>
                          <span>{contractor.pan}</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(contractor.pan, `pan-${contractor.id}`)}
                            title="Copy PAN"
                            className="text-slate-400 hover:text-slate-700 ml-0.5"
                          >
                            {copiedId === `pan-${contractor.id}` ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                          </button>
                        </div>
                      )}
                      {contractor.gst && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono font-semibold text-slate-800">
                          <span className="text-[9px] uppercase text-slate-500 font-body">GST:</span>
                          <span>{contractor.gst}</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(contractor.gst, `gst-${contractor.id}`)}
                            title="Copy GST"
                            className="text-slate-400 hover:text-slate-700 ml-0.5"
                          >
                            {copiedId === `gst-${contractor.id}` ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Payout Box */}
                  {hasBank && (
                    <div className="bg-white rounded-lg p-2.5 border border-slate-200 text-xs space-y-1 mb-2 font-body">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                        <span className="flex items-center gap-1 text-slate-700">
                          <CreditCard size={12} className="text-blue-600" />
                          <span>Payout Details</span>
                        </span>
                        {gpay && (
                          <button
                            type="button"
                            onClick={() => handleCopy(gpay, `upi-${contractor.id}`)}
                            className="flex items-center gap-1 text-[10px] text-blue-700 font-mono hover:underline cursor-pointer"
                          >
                            {copiedId === `upi-${contractor.id}` ? 'Copied!' : 'Copy GPay'}
                          </button>
                        )}
                      </div>

                      {contractor.bankAccount?.accountNumber && (
                        <div className="font-mono text-slate-800 text-[11px]">
                          <span className="text-slate-500">A/c:</span> {contractor.bankAccount.accountNumber}
                          {contractor.bankAccount.ifsc && (
                            <span className="ml-2 text-slate-500">IFSC: {contractor.bankAccount.ifsc}</span>
                          )}
                        </div>
                      )}
                      {gpay && (
                        <div className="font-mono text-blue-800 text-[11px] truncate">
                          GPay: {gpay}
                        </div>
                      )}
                      {contractor.altGpayNo && (
                        <div className="font-mono text-slate-600 text-[11px] truncate">
                          Alt GPay: {contractor.altGpayNo}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="truncate">Added by: {contractor.createdBy || 'Admin'}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedDetailsContractor(contractor)}
                    className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                  >
                    View Details
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* CREATE / EDIT SUB-CONTRACTOR MODAL */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => !isSubmitting && setIsModalOpen(false)}
        title={editingContractor ? 'Edit Sub-Contractor' : 'New Sub-Contractor'}
        size="3xl"
      >
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 sm:space-y-5 bg-white">
          {formErrors.submit && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-semibold text-red-700 flex items-center gap-2">
              <AlertCircle size={15} />
              <span>{formErrors.submit}</span>
            </div>
          )}

          {/* Section 1: Classification & Identity */}
          <div>
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 font-heading flex items-center gap-1.5">
              <Building size={14} className="text-blue-600" />
              <span>1. Type, Salutation & Contact Profile</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              {/* Individual vs Company */}
              <div className="sm:col-span-6">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Sub-Contractor Type <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'individual', label: 'Individual', icon: User },
                    { id: 'company', label: 'Company / Firm', icon: Building2 }
                  ].map((opt) => {
                    const Icon = opt.icon
                    const active = formData.contractorType === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleInputChange('contractorType', opt.id)}
                        className={`h-9 px-3 rounded-md border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer font-heading ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Icon size={14} />
                        <span>{opt.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Salutation: Mr / Mrs */}
              <div className="sm:col-span-6">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Salutation (Mr / Mrs) <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {['Mr', 'Mrs'].map((sal) => {
                    const active = formData.salutation === sal
                    return (
                      <button
                        key={sal}
                        type="button"
                        onClick={() => handleInputChange('salutation', sal)}
                        className={`h-9 px-3 rounded-md border text-xs font-bold transition-all cursor-pointer font-heading ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {sal}.
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Name */}
              <div className="sm:col-span-7">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  {formData.contractorType === 'company' ? 'Company / Firm Name' : 'Contractor Name'}{' '}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => handleInputChange('name', e.target.value)}
                  placeholder={formData.contractorType === 'company' ? 'e.g. Sri Balaji Electricals Pvt Ltd' : 'e.g. Rajesh Kumar'}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                />
                {formErrors.name && <p className="text-xs text-red-600 mt-1">{formErrors.name}</p>}
              </div>

              {/* Mobile */}
              <div className="sm:col-span-5">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={formData.mobile}
                  onChange={(e) => handleInputChange('mobile', e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
              </div>

              {/* Trade & Address */}
              <div className="sm:col-span-5">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Specialization / Trade
                </label>
                <input
                  type="text"
                  value={formData.specialization}
                  onChange={(e) => handleInputChange('specialization', e.target.value)}
                  placeholder="e.g. Civil, Electrical, Plumbing"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                />
              </div>

              <div className="sm:col-span-7">
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Address
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => handleInputChange('address', e.target.value)}
                  placeholder="Complete office, workshop, or residential address"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                />
              </div>
            </div>
          </div>

          {/* Company Employees Section (shown only for Company type) */}
          {formData.contractorType === 'company' && (
            <div className="border-t border-slate-200 pt-4">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 font-heading flex items-center gap-1.5">
                <Users size={14} className="text-blue-600" />
                <span>Firm Employees / Workers ({(formData.workers || []).length})</span>
              </h4>
              <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-3.5 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                  <div className="col-span-2 sm:col-span-5">
                    <input
                      type="text"
                      value={workerDraft.name}
                      onChange={(e) => setWorkerDraft((p) => ({ ...p, name: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleAddWorker()
                        }
                      }}
                      placeholder="Worker / Employee Name"
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-3">
                    <input
                      type="tel"
                      inputMode="tel"
                      value={workerDraft.mobile}
                      onChange={(e) => setWorkerDraft((p) => ({ ...p, mobile: e.target.value }))}
                      placeholder="Mobile (optional)"
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <input
                      type="text"
                      value={workerDraft.trade}
                      onChange={(e) => setWorkerDraft((p) => ({ ...p, trade: e.target.value }))}
                      placeholder="Role / Trade"
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-2">
                    <button
                      type="button"
                      onClick={handleAddWorker}
                      className="h-9 w-full rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold font-heading flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus size={14} />
                      Add Worker
                    </button>
                  </div>
                </div>

                {(formData.workers || []).length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {formData.workers.map((w) => (
                      <span
                        key={w.id || w.name}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 shadow-2xs"
                      >
                        <span className="font-semibold">{w.name}</span>
                        {w.trade && <span className="text-[11px] text-slate-500">({w.trade})</span>}
                        {w.mobile && <span className="text-[11px] font-mono text-slate-500">· {w.mobile}</span>}
                        <button
                          type="button"
                          onClick={() => handleRemoveWorker(w.id)}
                          className="text-slate-400 hover:text-red-600 ml-0.5"
                          title="Remove worker"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Section 2: KYC & Statutory Tax */}
          <div className="border-t border-slate-200 pt-4">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 font-heading flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-purple-600" />
              <span>2. KYC & Tax Details</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Aadhar Card No
                </label>
                <input
                  type="text"
                  maxLength={12}
                  value={formData.aadharNo}
                  onChange={(e) => handleInputChange('aadharNo', e.target.value)}
                  placeholder="12-digit Aadhar No"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
                {formErrors.aadharNo && <p className="text-xs text-red-600 mt-1">{formErrors.aadharNo}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  PAN Number
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={formData.pan}
                  onChange={(e) => handleInputChange('pan', e.target.value)}
                  placeholder="e.g. ABCDE1234F"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono uppercase focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
                {formErrors.pan && <p className="text-xs text-red-600 mt-1">{formErrors.pan}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  GST Number <span className="text-xs text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={formData.gst}
                  onChange={(e) => handleInputChange('gst', e.target.value)}
                  placeholder="e.g. 22AAAAA0000A1Z5"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono uppercase focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
                {formErrors.gst && <p className="text-xs text-red-600 mt-1">{formErrors.gst}</p>}
              </div>
            </div>
          </div>

          {/* Section 3: Daily Pay Rate, Site-Wise Rates & TDS */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider font-heading flex items-center gap-1.5">
              <IndianRupee size={14} className="text-blue-600" />
              <span>3. Pay / Salary Per Day, Site-Wise Rates & TDS %</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  {formData.contractorType === 'company'
                    ? 'Default Daily Rate per Manpower (₹)'
                    : 'Default Per-Day Salary / Wage (₹)'}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="1"
                  value={formData.dailyRate}
                  onChange={(e) => handleInputChange('dailyRate', e.target.value)}
                  placeholder="e.g. 1500"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1 font-body">
                  Fallback rate when logging attendance at sites without a custom site rate.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Default TDS Deduction (%)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="0.1"
                  value={formData.tdsPercent}
                  onChange={(e) => handleInputChange('tdsPercent', e.target.value)}
                  placeholder="e.g. 1 or 2 (0 if none)"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1 font-body">
                  Auto-applied & editable whenever recording payments in Operations → Sub-Contractor.
                </p>
              </div>
            </div>

            {/* Site-Specific Rate Overrides */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-800 font-body">
                  Site-Wise Daily Rate Overrides (Optional)
                </span>
                <span className="text-[11px] text-slate-500">
                  e.g. Site A ₹1,500/day, Site B ₹1,600/day
                </span>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-12 sm:col-span-6">
                  <input
                    type="text"
                    list="subcontractor-mgmt-site-list"
                    value={siteRateDraft.siteName}
                    onChange={(e) => setSiteRateDraft((p) => ({ ...p, siteName: e.target.value }))}
                    placeholder="Select or type Site name"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                  />
                  <datalist id="subcontractor-mgmt-site-list">
                    {orgSiteOptions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                <div className="col-span-8 sm:col-span-4">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="1"
                    value={siteRateDraft.dailyRate}
                    onChange={(e) => setSiteRateDraft((p) => ({ ...p, dailyRate: e.target.value }))}
                    placeholder="₹ Rate/day (e.g. 1600)"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddSiteRate}
                    className="h-9 w-full rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold font-heading flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus size={14} />
                    Add
                  </button>
                </div>
              </div>

              {Array.isArray(formData.siteRates) && formData.siteRates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {formData.siteRates.map((sr) => (
                    <span
                      key={sr.siteName}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-900"
                    >
                      <span>{sr.siteName}:</span>
                      <strong className="font-mono">{formatINR(sr.dailyRate)}/day</strong>
                      <button
                        type="button"
                        onClick={() => handleRemoveSiteRate(sr.siteName)}
                        className="text-blue-600 hover:text-red-600 ml-0.5 cursor-pointer"
                        aria-label={`Remove site rate ${sr.siteName}`}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Section 4: GPay & Bank Account Details */}
          <div className="border-t border-slate-200 pt-4">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 font-heading flex items-center gap-1.5">
              <CreditCard size={14} className="text-emerald-600" />
              <span>4. GPay & Bank Account Details</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  GPay No / Primary UPI
                </label>
                <input
                  type="text"
                  value={formData.gpayNo}
                  onChange={(e) => handleInputChange('gpayNo', e.target.value)}
                  placeholder="e.g. 9876543210 or name@okaxis"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Alternative GPay No
                </label>
                <input
                  type="text"
                  value={formData.altGpayNo}
                  onChange={(e) => handleInputChange('altGpayNo', e.target.value)}
                  placeholder="Secondary GPay / PhonePe number"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Account Number
                </label>
                <input
                  type="text"
                  value={formData.accountNumber}
                  onChange={(e) => handleInputChange('accountNumber', e.target.value)}
                  placeholder="Bank Account Number"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  IFSC Code
                </label>
                <input
                  type="text"
                  maxLength={11}
                  value={formData.ifsc}
                  onChange={(e) => handleInputChange('ifsc', e.target.value)}
                  placeholder="e.g. HDFC0001234"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono uppercase focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 outline-none"
                />
                {formErrors.ifsc && <p className="text-xs text-red-600 mt-1">{formErrors.ifsc}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Bank Name
                </label>
                <input
                  type="text"
                  value={formData.bankName}
                  onChange={(e) => handleInputChange('bankName', e.target.value)}
                  placeholder="e.g. HDFC Bank, SBI, ICICI"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Account Holder Name
                </label>
                <input
                  type="text"
                  value={formData.holderName}
                  onChange={(e) => handleInputChange('holderName', e.target.value)}
                  placeholder="Name as per bank passbook"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 placeholder:text-slate-400 text-slate-800 font-body outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 4: Status & Effective Date */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider font-heading flex items-center gap-1.5">
              <Calendar size={14} className="text-amber-600" />
              <span>5. Status & Additional Info</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Status
                </label>
                <select
                  value={formData.status}
                  onChange={(e) => handleInputChange('status', e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Status Effective Date {isStatusTransition && <span className="text-red-500">*</span>}
                </label>
                <input
                  type="date"
                  value={formData.statusEffectiveDate || ''}
                  onChange={(e) => handleInputChange('statusEffectiveDate', e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-mono focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 outline-none"
                />
                {formErrors.statusEffectiveDate && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.statusEffectiveDate}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-800 mb-1.5 font-body">
                  Blood Group
                </label>
                <select
                  value={formData.bloodGroup}
                  onChange={(e) => handleInputChange('bloodGroup', e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm focus-visible:ring-1 focus-visible:ring-blue-600 text-slate-800 font-body outline-none cursor-pointer"
                >
                  <option value="">Select Blood Group...</option>
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>{bg}</option>
                  ))}
                </select>
              </div>
            </div>

            {isStatusTransition && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                <p className="font-bold uppercase tracking-wider text-amber-800 text-[11px]">
                  Status Transition: {originalStatus} → {formData.status}
                </p>
                <p className="mt-0.5 text-amber-800">
                  Please confirm the effective date above. Inactive sub-contractors will be hidden from new Attendance and Payment dropdowns while retaining historical records.
                </p>
              </div>
            )}
          </div>

          {/* Modal Footer Buttons */}
          <div className="sticky bottom-0 z-10 bg-white border-t border-slate-200 -mx-4 px-4 py-3 sm:static sm:mx-0 sm:px-0 sm:py-0 sm:pt-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-2.5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsModalOpen(false)}
              className="h-10 sm:h-9 px-4 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-sm font-medium transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="h-10 sm:h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-bold font-heading shadow-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Spinner size="sm" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>{editingContractor ? 'Save Changes' : 'Create Sub-Contractor'}</span>
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      {deleteConfirmTarget && (
        <Modal
          isOpen={true}
          onClose={() => setDeleteConfirmTarget(null)}
          title="Delete Sub-Contractor"
          size="lg"
        >
          <div className="p-5 sm:p-6 space-y-4 bg-white">
            <div className="flex items-center gap-3 p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs font-body">
              <AlertCircle size={20} className="text-amber-600 shrink-0" />
              <span>
                Are you sure you want to delete <strong>{deleteConfirmTarget.name}</strong>?
                Historical logs, bills, and payments for this contractor will remain intact.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                className="h-9 px-4 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-sm font-medium transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="h-9 px-6 bg-red-600 hover:bg-red-700 text-white rounded-md text-sm font-bold font-heading shadow-sm transition-colors cursor-pointer active:scale-[0.98]"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* DETAILS VIEW MODAL */}
      {selectedDetailsContractor && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedDetailsContractor(null)}
          title={`${selectedDetailsContractor.salutation ? `${selectedDetailsContractor.salutation}. ` : ''}${selectedDetailsContractor.name}`}
          size="2xl"
        >
          <div className="p-5 sm:p-6 space-y-4 bg-white font-body text-xs text-slate-700">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-white rounded-xl border border-slate-200">
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Type</span>
                <span className="font-semibold text-slate-900 capitalize">
                  {selectedDetailsContractor.contractorType || 'individual'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Status</span>
                <span className="font-semibold text-slate-900">
                  {selectedDetailsContractor.status || 'Active'}
                  {selectedDetailsContractor.statusEffectiveDate ? ` (Eff: ${selectedDetailsContractor.statusEffectiveDate})` : ''}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Phone</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selectedDetailsContractor.mobile || 'N/A'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Specialization</span>
                <span className="font-semibold text-slate-900">
                  {selectedDetailsContractor.specialization || 'General'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Default Daily Rate</span>
                <span className="font-mono font-semibold text-emerald-700">
                  {Number(selectedDetailsContractor.dailyRate) > 0 ? `${formatINR(selectedDetailsContractor.dailyRate)}/day` : 'Not set'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Default TDS %</span>
                <span className="font-mono font-semibold text-slate-900">
                  {Number(selectedDetailsContractor.tdsPercent || 0)}%
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Address</span>
                <span className="text-slate-800">{selectedDetailsContractor.address || 'N/A'}</span>
              </div>
            </div>

            {Array.isArray(selectedDetailsContractor.siteRates) && selectedDetailsContractor.siteRates.length > 0 && (
              <div className="p-4 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-500 uppercase font-semibold block mb-2">
                  Site-Wise Daily Rate Overrides ({selectedDetailsContractor.siteRates.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {selectedDetailsContractor.siteRates.map((sr) => (
                    <span key={sr.siteName} className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-900">
                      {sr.siteName}: <strong className="font-mono">{formatINR(sr.dailyRate)}/day</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {selectedDetailsContractor.contractorType === 'company' && Array.isArray(selectedDetailsContractor.workers) && selectedDetailsContractor.workers.length > 0 && (
              <div className="p-4 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-500 uppercase font-semibold block mb-2">
                  Firm Workers ({selectedDetailsContractor.workers.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {selectedDetailsContractor.workers.map((w) => (
                    <span key={w.id || w.name} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800">
                      {w.name}
                      {w.trade ? ` · ${w.trade}` : ''}
                      {w.mobile ? ` · ${w.mobile}` : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-white rounded-xl border border-slate-200">
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Aadhar Card No</span>
                <span className="font-mono font-semibold text-slate-900">{selectedDetailsContractor.aadharNo || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">PAN</span>
                <span className="font-mono font-semibold text-slate-900">{selectedDetailsContractor.pan || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">GST</span>
                <span className="font-mono font-semibold text-slate-900">{selectedDetailsContractor.gst || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">GPay No / UPI</span>
                <span className="font-mono font-semibold text-blue-700">{selectedDetailsContractor.gpayNo || selectedDetailsContractor.upi || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Alternative GPay No</span>
                <span className="font-mono font-semibold text-slate-900">{selectedDetailsContractor.altGpayNo || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold block">Bank & A/c</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selectedDetailsContractor.bankAccount?.accountNumber
                    ? `${selectedDetailsContractor.bankAccount.accountNumber}${selectedDetailsContractor.bankAccount.ifsc ? ` (${selectedDetailsContractor.bankAccount.ifsc})` : ''}`
                    : 'N/A'}
                </span>
              </div>
            </div>

            {Array.isArray(selectedDetailsContractor.statusHistory) && selectedDetailsContractor.statusHistory.length > 0 && (
              <div className="p-4 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-500 uppercase font-semibold block mb-2">Status History</span>
                <div className="space-y-1">
                  {selectedDetailsContractor.statusHistory.map((h, i) => (
                    <div key={i} className="flex items-center justify-between text-[11px] border-b border-slate-100 pb-1 last:border-b-0">
                      <span className="font-semibold text-slate-800">{h.status}</span>
                      <span className="font-mono text-slate-600">Effective: {h.effectiveDate || '—'}</span>
                      <span className="text-slate-500">{h.changedBy || 'Admin'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedDetailsContractor(null)}
                className="h-9 px-6 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-sm font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
