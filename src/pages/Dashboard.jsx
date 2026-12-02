import AccountantTab from '../components/tabs/AccountantTab'
import SiteReportTab from '../components/tabs/SiteReportTab'
import React, { useState, useEffect, useMemo, Component } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useEmployees } from '../hooks/useEmployees'
import { db } from '../lib/firebase'
import { doc, getDoc, collection, getDocs, onSnapshot } from 'firebase/firestore'
import {
  Car,
  Truck,
  Calendar,
  Briefcase,
  Folder,
  PencilLine,
  CheckCircle2,
  BarChart3,
  Wallet,
  Banknote,
  User,
  Settings,
  LogOut,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Menu,
  X,
  LayoutDashboard,
  Building2,
  Gift,
  Gavel,
  Users,
  Handshake,
  FileText,
  Mail,
  MoreHorizontal,
  History,
  MessageSquare,
  Lock,
  LifeBuoy
} from 'lucide-react'
import ActivityLogSidebar from '../components/ui/ActivityLogSidebar'
import OrganizationSwitcher from '../components/ui/OrganizationSwitcher'
import AttendanceTab from '../components/tabs/AttendanceTab'
import CorrectionTab from '../components/tabs/CorrectionTab'
import ApprovalsTab from '../components/tabs/ApprovalsTab'
import SettingsTab from '../components/tabs/SettingsTab'
import EmployeePortalTab from '../components/tabs/EmployeePortalTab'
import EmployeeVehiclePortal from '../components/tabs/EmployeeVehiclePortal'
import SalarySlipTab from '../components/tabs/SalarySlipTab'
import AdvanceExpenseTab from '../components/tabs/AdvanceExpenseTab'
import FineTab from '../components/tabs/FineTab'
import EngagementTab from '../components/tabs/EngagementTab'
import ShiftPlanningTab from '../components/tabs/ShiftPlanningTab'
import LeaveTab from '../components/tabs/LeaveTab'
import HRLettersTab from '../components/tabs/HRLettersTab'
import RecruitmentTab from '../components/tabs/RecruitmentTab'
import DocumentsTab from '../components/tabs/DocumentsTab'
import VehicleManagementTab from '../components/tabs/VehicleManagementTab'
import TasksTab from '../components/tabs/TasksTab'
import ChatTab from '../components/tabs/ChatTab'
import EmployeesTab from '../components/tabs/EmployeesTab'
import HomeTab from '../components/tabs/HomeTab'
import HelpTab from '../components/tabs/HelpTab'
import OperationsTab from '../components/tabs/OperationsTab'
import SubcontractorAttendanceReportTab from '../components/tabs/SubcontractorAttendanceReportTab'
import { useSidebar } from '../contexts/SidebarContext'

// ─── Simple Error Boundary ───────────────────────────────────────────────────
class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }
  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo)
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 text-center bg-red-50 border border-red-100 rounded-xl m-4">
          <div className="text-4xl mb-4">⚠️</div>
          <h2 className="text-xl font-bold text-red-800 mb-2 uppercase tracking-tight font-inter">Component Failure</h2>
          <p className="text-red-600 text-xs font-bold uppercase mb-4">{this.state.error?.message || 'Unexpected Rendering Error'}</p>
          {this.state.error?.stack && (
            <pre className="text-left bg-white p-4 rounded border border-red-200 text-red-900 text-xs font-mono overflow-auto max-h-60 mb-4 whitespace-pre-wrap">
              {this.state.error.stack}
            </pre>
          )}
          <button onClick={() => window.location.reload()} className="bg-red-600 text-white px-8 py-2 rounded-lg font-bold shadow-lg uppercase text-xs">Reload Application</button>
        </div>
      )
    }
    return this.props.children
  }
}

function getInitials(name) {
  return name?.split(' ').map(n => n[0]).join('').toUpperCase() || '??'
}

function getAvatarColor(id) {
  let hash = 0
  for (let i = 0; i < (id || '').length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash)
  const h = hash % 360
  return `hsl(${h}, 70%, 50%)`
}

// Hidden from sidebar + URL but kept in codebase (ChatTab import, allTabs entry,
// renderTabContent case all stay). Remove an id from this list to re-enable it.
const hiddenTabs = ['chat']

// ─── Org Setup Modal ────────
function OrgSetupModal({ user, onJoin, onCreate, onLogout }) {
  const [tabSearchParams] = useSearchParams()
  const [modalTab, setModalTab] = useState(() => tabSearchParams.get('setup') === 'company' ? 'create' : 'join')
  const [orgCode, setOrgCode] = useState('')
  const [orgName, setOrgName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [createdCode, setCreatedCode] = useState(null)

  useEffect(() => {
    if (tabSearchParams.get('setup') === 'company') setModalTab('create')
  }, [tabSearchParams])

  const handleJoin = async (e) => {
    e.preventDefault()
    if (!orgCode.trim()) { setError('Please enter code.'); return }
    setLoading(true); setError('')
    try { await onJoin(orgCode.trim().toLowerCase()) }
    catch (err) { setError(err.message); setLoading(false) }
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!orgName.trim()) { setError('Please enter name.'); return }
    setLoading(true); setError('')
    try { 
      const code = await onCreate(orgName.trim()); 
      setCreatedCode(code); 
      setLoading(false) 
    }
    catch (err) { 
      setError(err.message); 
      setLoading(false) 
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md font-inter">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-8 mx-4 border border-gray-100">
        <div className="flex flex-col items-center mb-6">
          <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center mb-4 shadow-xl">
            <span className="text-white text-3xl">🏢</span>
          </div>
          <h2 className="text-xl font-bold text-gray-800 uppercase tracking-tight font-inter">Organization Setup</h2>
          <p className="text-xs text-gray-400 font-bold uppercase tracking-widest text-center mt-2 font-inter">
            {user?.orgId ? 'Create New Division' : 'Join a Team or Create Your Own'}
          </p>
        </div>

        {!user?.orgId && (
          <div className="flex bg-gray-100 rounded-lg p-1 mb-6">
            <button onClick={() => { setModalTab('join'); setError('') }}
              className={`flex-1 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition font-inter ${modalTab === 'join' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-400'}`}>
              Join Team
            </button>
            <button onClick={() => { setModalTab('create'); setError('') }}
              className={`flex-1 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition font-inter ${modalTab === 'create' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-400'}`}>
              Create Org
            </button>
          </div>
        )}

        {error && <div className="bg-red-50 border border-red-100 text-red-600 px-4 py-2 rounded-lg text-xs font-bold mb-4 uppercase text-center font-inter">{error}</div>}

        {createdCode ? (
          <div className="space-y-4 font-inter text-center">
            <div className="bg-green-50 border border-green-100 rounded-xl p-5">
              <p className="text-xs text-green-700 font-bold uppercase tracking-widest mb-3">Organization Online! 🎉</p>
              <div className="bg-white border border-green-200 rounded-lg px-4 py-3 font-mono font-bold tracking-widest text-lg select-all shadow-inner">{createdCode}</div>
              <p className="text-xs text-gray-400 font-bold uppercase mt-3 tracking-tighter italic">Share this code with your employees</p>
            </div>
            <button onClick={() => window.location.reload()} className="w-full bg-indigo-600 text-white font-bold py-3 rounded-lg shadow-xl uppercase text-xs tracking-widest">Get Started</button>
          </div>
        ) : modalTab === 'join' ? (
          <form onSubmit={handleJoin} className="space-y-4 font-inter">
            <input value={orgCode} onChange={e => setOrgCode(e.target.value)} placeholder="ENTER ORG CODE" className="w-full border border-gray-200 rounded-lg h-[42px] px-4 py-3 focus:ring-2 focus:ring-indigo-500 outline-none text-xs font-bold tracking-widest bg-gray-50" />
            <button type="submit" disabled={loading} className="w-full h-[40px] bg-indigo-600 text-white font-bold rounded-lg shadow-xl transition disabled:opacity-50 uppercase text-xs tracking-widest">{loading ? 'Verifying...' : 'Join Organization'}</button>
          </form>
        ) : (
          <form onSubmit={handleCreate} className="space-y-4 font-inter">
            <input value={orgName} onChange={e => setOrgName(e.target.value)} placeholder="BUSINESS NAME" className="w-full border border-gray-200 rounded-lg h-[42px] px-4 py-3 focus:ring-2 focus:ring-indigo-500 outline-none text-xs font-bold uppercase tracking-widest bg-gray-50" />
            <button type="submit" disabled={loading} className="w-full h-[40px] bg-indigo-600 text-white font-bold rounded-lg shadow-xl transition disabled:opacity-50 uppercase text-xs tracking-widest">{loading ? 'Creating...' : 'Initialize Org'}</button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-gray-100 space-y-3">
          {!user?.orgId && (
            <button 
              onClick={onLogout} 
              className="w-full bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold py-3 rounded-lg transition uppercase text-xs tracking-widest flex items-center justify-center gap-2 border border-rose-200 shadow-sm"
            >
              <LogOut size={14} /> <span>Sign Out & Exit</span>
            </button>
          )}
          <button onClick={onLogout} className="w-full flex items-center justify-center gap-2 text-gray-400 hover:text-gray-600 transition-colors py-2 uppercase text-xs font-bold tracking-widest font-inter">
            <X size={14} /> <span>Back to login</span>
          </button>
        </div>
      </div>
    </div>
  )
}



// ─── Dashboard Component ───────────────────────────────────────────────────────
export default function Dashboard() {
  const navigate = useNavigate()
  const { user, logout, joinOrganisation, createOrganisation, loading: authLoading } = useAuth()
  const { isCollapsed, setIsCollapsed, toggleSidebar, isAutoCollapsed, setIsAutoCollapsed } = useSidebar()

  const canFetchEmployees = user && !!user.orgId
  const { employees, loading: empLoading } = useEmployees(canFetchEmployees ? user.orgId : null)

  const [activeTab, setActiveTab] = useState('attendance')
  const [operationsSubTab, setOperationsSubTab] = useState('dates')

  useEffect(() => {
    if (activeTab === 'salary-slip') {
      setIsCollapsed(prev => {
        if (!prev) {
          setIsAutoCollapsed(true)
          return true
        }
        return prev
      })
    } else {
      setIsAutoCollapsed(prevAuto => {
        if (prevAuto) {
          setIsCollapsed(false)
          return false
        }
        return prevAuto
      })
    }
  }, [activeTab, setIsCollapsed, setIsAutoCollapsed])
  const [portalSubTab, setPortalSubTab] = useState('dashboard')
  const [salarySubTab, setSalarySubTab] = useState('detailed')
  const [salaryActiveTab, setSalaryActiveTab] = useState('salary-summary')
  const [tasksSubTab, setTasksSubTab] = useState('team')
  const [settingsSubTab, setSettingsSubTab] = useState(null)
  const [attendanceSubTab, setAttendanceSubTab] = useState('attendance')
  const [advanceSubTab, setAdvanceSubTab] = useState('Add Advance')
  const [attendanceDirty, setAttendanceDirty] = useState(false)
  const [advanceExpenseDirty, setAdvanceExpenseDirty] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [showLog, setShowLog] = useState(false)
  // Linear sidebar (Desktop/sidemenu.txt): Core / Management / System sections with
  // HR + Reports accordions, collapsed by default, auto-opened on active child.
  const [expandedGroups, setExpandedGroups] = useState({ hr: false, reports: false })

  // Linear reference: Cmd/Ctrl + B toggles the sidebar rail
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSidebar])
  
  const [orgSettings, setOrgSettings] = useState({})
  const [logoError, setLogoError] = useState(false)
  const enableSubcontractor = orgSettings?.enableSubcontractor !== false
  const effectiveAttendanceSubTab = (!enableSubcontractor && attendanceSubTab === 'subcontractor-log')
    ? 'attendance'
    : attendanceSubTab

  const currentEmployee = useMemo(() => {
    if (!employees.length || !user?.uid) return null
    const normalizedUserEmail = user.email?.toLowerCase().trim()
    return employees.find(e => {
      const empEmail = (e.email || '').toLowerCase().trim()
      const personalEmail = (e.personalEmail || '').toLowerCase().trim()
      const workEmail = (e.workEmail || '').toLowerCase().trim()
      return e.id === user.employeeId || (normalizedUserEmail && [empEmail, personalEmail, workEmail].includes(normalizedUserEmail)) || e.id === user.uid
    }) || null
  }, [employees, user])

  useEffect(() => {
    if (user?.orgId) {
      const unsub = onSnapshot(doc(db, 'organisations', user.orgId), (snap) => {
        if (snap.exists()) {
          setOrgSettings(snap.data())
          setLogoError(false)
        }
      })
      return () => unsub()
    }
  }, [user?.orgId])

  const allTabs = useMemo(() => [
    { id: 'employees', label: 'Employees', icon: <Users size={18} strokeWidth={1.75} />, module: 'Employees' },
    { id: 'home', label: 'Dashboard', icon: <LayoutDashboard size={18} strokeWidth={1.75} />, module: 'EmployeePortal' },
    { id: 'attendance-list', label: 'Attendance', icon: <Calendar size={18} strokeWidth={1.75} />, module: 'Attendance' },
    { id: 'tasks', label: 'Tasks', icon: <CheckCircle2 size={18} strokeWidth={1.75} />, module: 'Tasks' },
    { id: 'salary-slip', label: 'Payroll', icon: <Wallet size={18} strokeWidth={1.75} />, module: 'SalarySlip' },
    { id: 'advance', label: 'Advance/Expense', icon: <Wallet size={18} strokeWidth={1.75} />, module: 'AdvanceExpense' },
    { id: 'approvals', label: 'Approvals', icon: <CheckCircle2 size={18} strokeWidth={1.75} />, badge: '!', module: 'Approvals' },
    { id: 'correction', label: 'Attendance Correction', icon: <PencilLine size={18} strokeWidth={1.75} />, module: 'Correction' },
    { id: 'leave', label: 'Leave', icon: <Mail size={18} strokeWidth={1.75} />, module: 'Leave' },
    { id: 'letters', label: 'HR Communications', icon: <FileText size={18} strokeWidth={1.75} />, module: 'HRLetters' },
    { id: 'vehicle', label: 'Vehicle', icon: <Truck size={18} strokeWidth={1.75} />, module: 'Vehicle' },
    { id: 'operations', label: 'Operations', icon: <Settings size={18} strokeWidth={1.75} />, module: 'Operations' },
    { id: 'shift-planning', label: 'Shift Planning', icon: <Calendar size={18} strokeWidth={1.75} />, module: 'Shifts', alternateModule: 'ShiftPlanning' },
    { id: 'documents', label: 'Documents', icon: <Folder size={18} strokeWidth={1.75} />, module: 'DocumentManagement' },
    { id: 'fines', label: 'Fines', icon: <Gavel size={18} strokeWidth={1.75} />, module: 'Fine' },
    { id: 'engage', label: 'Engage', icon: <Handshake size={18} strokeWidth={1.75} />, module: 'Engagement' },
    { id: 'chat', label: 'Team Chat', icon: <MessageSquare size={18} strokeWidth={1.75} />, module: 'Engagement' },
    { id: 'recruitment', label: 'Recruitment', icon: <Briefcase size={18} strokeWidth={1.75} />, module: 'Recruitment' },
    { id: 'reports', label: 'Reports', icon: <BarChart3 size={18} strokeWidth={1.75} />, module: 'Reports', children: ['attendance-reports', 'site-reports', 'subcontractor-reports'] },
    { id: 'accountant', label: 'Accountant', icon: <Banknote size={18} strokeWidth={1.75} />, module: 'Finance' },
    { id: 'portal', label: 'My Portal', icon: <User size={18} strokeWidth={1.75} />, module: 'EmployeePortal' },
    { id: 'attendance-reports', label: 'Attendance Reports', icon: null, module: 'Attendance' },
    { id: 'site-reports', label: 'Site Report', icon: null, module: 'Reports' },
    { id: 'subcontractor-reports', label: 'Sub-Contractor', icon: null, module: 'Reports' },
    { id: 'settings', label: 'Settings', icon: <Settings size={18} strokeWidth={1.75} />, module: 'Settings' },
    { id: 'help', label: 'Help', icon: <LifeBuoy size={18} strokeWidth={1.75} />, module: 'Settings' },
  ], [])

  // RBAC: Filter tabs based on user permissions
  const isAdmin = user?.role?.toLowerCase() === 'admin'
  const userPermissions = user?.permissions || {}
  
  const visibleTabs = useMemo(() => {
    const tabs = isAdmin ? allTabs : allTabs.filter(tab => {
      // The dashboard and self-service portal are available after sign-in; all
      // operational reports require their explicit RBAC module permission.
      if (tab.id === 'home' || tab.id === 'portal') return true
      
      // Check module permissions
      const modulePerms = [userPermissions[tab.module], tab.alternateModule && userPermissions[tab.alternateModule]].filter(Boolean)
      if (modulePerms.length === 0) return false
      
      // User needs at least 'view' permission for the module
      return modulePerms.some(permission => permission.view === true ||
             permission.create === true ||
             permission.edit === true ||
             permission.delete === true ||
             permission.approve === true)
    })
    return tabs.filter(tab => {
      if (hiddenTabs.includes(tab.id)) return false
      if (!enableSubcontractor && tab.id === 'subcontractor-reports') return false
      return true
    })
  }, [allTabs, isAdmin, userPermissions, enableSubcontractor])

  const visibleTabIds = useMemo(() => visibleTabs.map(t => t.id), [visibleTabs])

  const [tabSearchParams, setTabSearchParams] = useSearchParams()

  const navigateToTab = (tabId) => {
    if (attendanceDirty && tabId !== activeTab) {
      const ok = window.confirm('You have unsaved attendance changes. Leaving now will lose your entered data. Continue?')
      if (!ok) return false
    }
    if (advanceExpenseDirty && ['advance', 'expense'].includes(activeTab) && tabId !== activeTab) {
      const ok = window.confirm('You have unsaved Advance / Expense entries. Leaving now will keep the saved draft, but it has not been submitted. Continue?')
      if (!ok) return false
    }
    if (tabId === 'expense') {
      setActiveTab('advance')
      setAdvanceSubTab('Add Expense')
      setTabSearchParams({ tab: 'advance', sub: 'Add Expense' })
      return true
    }
    if (tabId === 'advance') {
      setActiveTab('advance')
      setAdvanceSubTab('Add Advance')
      setTabSearchParams({ tab: 'advance', sub: 'Add Advance' })
      return true
    }
    if (tabId === 'attendance' || tabId === 'attendance-list') {
      setActiveTab(tabId)
      setAttendanceSubTab('attendance')
      setTabSearchParams({ tab: tabId })
      return true
    }
    if (tabId === 'tasks') {
      setActiveTab('tasks')
      setTasksSubTab('team')
      setTabSearchParams({ tab: 'tasks', tasksTab: 'team' })
      return true
    }
    if (tabId !== activeTab) {
      setActiveTab(tabId)
      setTabSearchParams({ tab: tabId })
    }
    return true
  }

  useEffect(() => {
    const tabParam = tabSearchParams.get('tab')
    const subParam = tabSearchParams.get('sub')
    const setupParam = tabSearchParams.get('setup')
    const tasksTabParam = tabSearchParams.get('tasksTab')
    if (tabParam === 'expense') {
      setActiveTab('advance')
      setAdvanceSubTab('Add Expense')
    } else if (tabParam === 'advance') {
      setActiveTab('advance')
      if (subParam && ['Add Advance', 'Add Expense', 'Cash Summary', 'Reports'].includes(subParam)) {
        setAdvanceSubTab(subParam)
      }
    } else if (tabParam === 'tasks') {
      setActiveTab('tasks')
      if (tasksTabParam && ['team', 'personal', 'idea', 'reminders', 'announcements', 'checklist'].includes(tasksTabParam.toLowerCase())) {
        setTasksSubTab(tasksTabParam === 'announcements' ? 'reminders' : tasksTabParam.toLowerCase())
      } else {
        setTasksSubTab('team')
      }
    } else if (tabParam && visibleTabs.find(t => t.id === tabParam)) {
      setActiveTab(tabParam)
      if ((tabParam === 'attendance' || tabParam === 'attendance-list') && subParam && ['attendance', 'grid', 'monthly-summary', 'subcontractor-log', 'reports'].includes(subParam)) {
        setAttendanceSubTab(!enableSubcontractor && subParam === 'subcontractor-log' ? 'attendance' : subParam)
      } else if (tabParam === 'attendance' || tabParam === 'attendance-list') {
        setAttendanceSubTab('attendance')
      }
      if (tabParam === 'settings' && setupParam === 'company') {
        setSettingsSubTab('organization')
      }
    } else if (tabParam && !visibleTabs.find(t => t.id === tabParam)) {
      // User tried to access a tab they don't have permission for
      setActiveTab('home')
      setTabSearchParams({ tab: 'home' })
    }
  }, [tabSearchParams, visibleTabs, enableSubcontractor])

  // Linear nav sections (see Desktop/sidemenu.txt): Core / Management / System.
  // Management holds the HR + Reports accordions alongside Operations/Finance items.
  const coreTabs = ['home', 'attendance-list', 'advance', 'vehicle', 'tasks']
  const hrTabs = ['employees', 'leave', 'letters', 'recruitment', 'documents', 'correction', 'engage', 'fines']
  const manageTabs = ['operations', 'shift-planning', 'accountant', 'salary-slip', 'approvals']
  const systemTabs = ['settings', 'portal', 'help']

  const [hoveredTooltip, setHoveredTooltip] = useState(null)
  const [tooltipTop, setTooltipTop] = useState(0)

  const handleSidebarHover = (e, label) => {
    if (!isCollapsed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltipTop(rect.top + rect.height / 2 - 56);
    setHoveredTooltip(label);
  };

  const handleSidebarLeave = () => {
    setHoveredTooltip(null);
  };

  // Linear row: h-7, 13px/500, 14px icons, monochrome. Active = neutral fill.
  const renderMenuItem = (tab, isActive, onClick, small = false) => (
    <div key={tab.id} className="w-full">
      <button 
        onClick={onClick} 
        onMouseEnter={(e) => handleSidebarHover(e, tab.label)}
        onMouseLeave={handleSidebarLeave}
        className={`group flex items-center gap-2 rounded px-2 text-[13px] font-medium tracking-[0.01em] transition-colors ${small ? 'h-6' : 'h-7'} ${isCollapsed ? 'justify-center px-0 w-full' : 'w-full'} ${isActive ? 'bg-blue-50/80 text-blue-700 font-semibold' : 'text-neutral-600 hover:bg-black/[0.03] hover:text-neutral-900'}`}
      >
        <span className={`shrink-0 ${isActive ? 'text-blue-600' : 'text-neutral-400 group-hover:text-neutral-700'}`}>
          {tab.icon && React.cloneElement(tab.icon, { size: 14, strokeWidth: isActive ? 2 : 1.75 })}
        </span>
        {!isCollapsed && (
          <span className={`truncate flex-1 text-left ${small ? 'text-[12px]' : ''}`}>
            {tab.label}
          </span>
        )}
        {!isCollapsed && tab.badge && (
          <span className="ml-auto rounded-full border border-neutral-200 bg-neutral-50 px-1.5 py-0 font-mono text-[10px] font-medium text-neutral-500 shrink-0">{tab.badge}</span>
        )}
      </button>
    </div>
  )

  const menuGroups = {
    hr: {
      id: 'hr',
      label: 'HR',
      icon: <Users size={18} strokeWidth={1.75} />,
      children: ['employees', 'leave', 'letters', 'recruitment', 'documents', 'correction', 'engage', 'fines']
    },
    reports: {
      id: 'reports',
      label: 'Reports',
      icon: <BarChart3 size={18} strokeWidth={1.75} />,
      children: ['attendance-reports', 'site-reports']
    }
  }

  const getActiveGroup = () => {
    for (const group of Object.values(menuGroups)) {
      if (group.children.includes(activeTab)) {
        return group
      }
    }
    return null
  }

  const handleParentClick = (groupId) => {
    const group = menuGroups[groupId]
    if (!group) return
    const firstVisibleChild = group.children.find(id => visibleTabs.find(t => t.id === id))
    if (firstVisibleChild) {
      navigateToTab(firstVisibleChild)
    }
  }

  const toggleGroup = (groupId) => {
    setExpandedGroups(prev => ({ ...prev, [groupId]: !prev[groupId] }))
  }

  const renderMenu = () => {
    const byOrder = (order) => (a, b) => order.indexOf(a.id) - order.indexOf(b.id)

    const coreItems = visibleTabs.filter(t => coreTabs.includes(t.id)).sort(byOrder(coreTabs))
    const hrItems = visibleTabs.filter(t => hrTabs.includes(t.id)).sort(byOrder(hrTabs))
    const manageItems = visibleTabs.filter(t => manageTabs.includes(t.id)).sort(byOrder(manageTabs))
    const systemItems = visibleTabs.filter(t => systemTabs.includes(t.id)).sort(byOrder(systemTabs))
    const reportsChildren = visibleTabs.filter(t => ['attendance-reports', 'site-reports', 'subcontractor-reports'].includes(t.id))
    const hrParent = hrItems.length > 0 ? menuGroups.hr : null
    const reportsParentGroup = reportsChildren.length > 0 ? menuGroups.reports : null
    // Keep the active group open so the current child stays visible
    const hrOpen = expandedGroups.hr || hrItems.some(t => t.id === activeTab)
    const reportsOpen = expandedGroups.reports || reportsChildren.some(t => t.id === activeTab)

    const go = (tab) => {
      if (tab.id === 'vehicle' && isAdmin) {
        setOperationsSubTab('vehicles')
        if (navigateToTab('operations')) setIsMobileMenuOpen(false)
        return
      }
      if (navigateToTab(tab.id)) setIsMobileMenuOpen(false)
    }

    const sectionLabel = (label) => (
      !isCollapsed && (
        <div className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">{label}</div>
      )
    )

    // Linear collapsible group: h-7 header + chevron, indented 11px children with guide rail
    const accordionGroup = (parent, items, open, groupId) => (
      <div>
        {isCollapsed ? (
          renderMenuItem({ ...parent, badge: undefined }, items.some(t => t.id === activeTab), () => { handleParentClick(groupId); setIsMobileMenuOpen(false) })
        ) : (
          <>
            <button
              onClick={() => toggleGroup(groupId)}
              className="group flex h-7 w-full items-center justify-between rounded px-2 text-[13px] font-medium tracking-[0.01em] text-neutral-600 transition-colors hover:bg-black/[0.03] hover:text-neutral-900"
            >
              <span className="flex items-center gap-2 overflow-hidden">
                <span className="shrink-0 text-neutral-400 group-hover:text-neutral-700">
                  {React.cloneElement(parent.icon, { size: 14, strokeWidth: 1.75 })}
                </span>
                <span className="truncate">{parent.label}</span>
              </span>
              <ChevronDown size={12} className={`shrink-0 text-neutral-400 transition-transform duration-200 ${open ? '' : '-rotate-90'}`} />
            </button>
            <div className={`overflow-hidden transition-all duration-200 ease-out ${open ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'}`}>
              <div className="my-0.5 ml-3.5 space-y-0.5 border-l border-neutral-200 pl-4 pr-1">
                {items.map(tab => renderMenuItem(tab, activeTab === tab.id, () => go(tab), true))}
              </div>
            </div>
          </>
        )}
      </div>
    )

    return (
      <>
        {coreItems.length > 0 && (
          <div>
            {sectionLabel('Core')}
            <div className="space-y-0.5">
              {coreItems.map(tab => renderMenuItem(tab, activeTab === tab.id, () => go(tab)))}
            </div>
          </div>
        )}

        {(hrParent || manageItems.length > 0 || reportsParentGroup) && (
          <div className="border-t border-[#f0f0f2] pt-1">
            {sectionLabel('Management')}
            <div className="space-y-0.5">
              {hrParent && accordionGroup(hrParent, hrItems, hrOpen, 'hr')}
              {manageItems.map(tab => renderMenuItem(tab, activeTab === tab.id, () => go(tab)))}
              {reportsParentGroup && accordionGroup(reportsParentGroup, reportsChildren, reportsOpen, 'reports')}
            </div>
          </div>
        )}

        {systemItems.length > 0 && (
          <div className="border-t border-[#f0f0f2] pt-1">
            {sectionLabel('System')}
            <div className="space-y-0.5">
              {systemItems.map(tab => renderMenuItem(tab, activeTab === tab.id, () => go(tab)))}
            </div>
          </div>
        )}
      </>
    )
  }

  const renderTabContent = () => {
    // RBAC: Check if user has permission to view this tab
    if (!isAdmin && activeTab !== 'home' && activeTab !== 'portal') {
      const currentTab = visibleTabs.find(t => t.id === activeTab)
      if (!currentTab) {
        // User doesn't have permission for this tab
        return (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-md bg-white rounded-2xl shadow-lg shadow-gray-200/50 p-8 border border-gray-100">
              <div className="w-16 h-16 bg-gradient-to-br from-red-100 to-red-50 rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-sm">
                <Lock size={28} className="text-red-500" />
              </div>
              <h3 className="text-lg font-bold text-gray-900 mb-2">Access Denied</h3>
              <p className="text-sm text-gray-500 mb-6 leading-relaxed text-pretty">You don't have permission to access this module. Please contact your administrator.</p>
              <button 
                onClick={() => { navigateToTab('home') }}
                className="px-6 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-xl text-sm font-semibold hover:shadow-md hover:shadow-indigo-200 transition duration-200"
              >
                Go to Dashboard
              </button>
            </div>
          </div>
        )
      }
    }
    
    switch (activeTab) {
      case 'home': return <HomeTab onTabChange={(t) => { navigateToTab(t) }} />
      case 'attendance':
      case 'attendance-list': return <AttendanceTab defaultSubTab={effectiveAttendanceSubTab} onSubTabChange={setAttendanceSubTab} enableSubcontractor={enableSubcontractor} onDirtyChange={setAttendanceDirty} onConfigAllowance={() => { if (navigateToTab('settings')) setSettingsSubTab('allowance') }} onOpenHolidaySettings={() => { if (navigateToTab('settings')) setSettingsSubTab('holidays') }} onReviewEmployees={() => navigateToTab('employees')} />
      case 'attendance-reports': return <AttendanceTab defaultSubTab="reports" onDirtyChange={setAttendanceDirty} onConfigAllowance={() => { if (navigateToTab('settings')) setSettingsSubTab('allowance') }} onOpenHolidaySettings={() => { if (navigateToTab('settings')) setSettingsSubTab('holidays') }} onReviewEmployees={() => navigateToTab('employees')} />
      case 'site-reports': return <SiteReportTab />
      case 'subcontractor-reports': return <SubcontractorAttendanceReportTab />
      case 'correction': return <CorrectionTab />
      case 'leave': return <LeaveTab />
      case 'approvals': return <ApprovalsTab />
      case 'letters': return <HRLettersTab />
      case 'vehicle': return isAdmin ? <OperationsTab initialSubTab="vehicles" /> : <EmployeeVehiclePortal employeeId={currentEmployee?.id || null} />
      case 'operations': return <OperationsTab initialSubTab={operationsSubTab} />
      case 'shift-planning': return <ShiftPlanningTab />
      case 'employees': return <EmployeesTab />
      case 'recruitment': return <RecruitmentTab />
      case 'documents': return <DocumentsTab />
      case 'accountant': return <AccountantTab />
      case 'salary-slip': return <SalarySlipTab defaultSummarySubTab={salarySubTab} defaultActiveTab={salaryActiveTab} onActiveTabChange={setSalaryActiveTab} />
      case 'advance':
      case 'expense': return <AdvanceExpenseTab activeModule={advanceSubTab} onModuleChange={setAdvanceSubTab} onDirtyChange={setAdvanceExpenseDirty} defaultModule={activeTab === 'expense' ? 'Add Expense' : 'Add Advance'} />
      case 'fines': return <FineTab />
      case 'engage': return <EngagementTab />
      case 'chat': return <ChatTab />
      case 'tasks': return <TasksTab defaultSubTab={tasksSubTab} onSubTabChange={setTasksSubTab} />
      case 'portal': return <EmployeePortalTab portalSubTab={portalSubTab} />
      case 'settings': return <SettingsTab initialSubTab={settingsSubTab} />
      case 'help': return <HelpTab />
      default: return <EmployeePortalTab portalSubTab={portalSubTab} />
    }
  }

  if (authLoading || (user?.orgId && empLoading)) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 mb-6 flex items-center justify-center shadow-lg shadow-indigo-200 animate-pulse">
          <span className="text-white text-3xl font-bold">H</span>
        </div>
        <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-gray-600 font-semibold uppercase tracking-wider text-xs">Synchronizing Dashboard...</p>
      </div>
    )
  }

  if (user && !user.orgId) {
    return (
      <div className="min-h-screen bg-white">
        <OrgSetupModal user={user} onJoin={joinOrganisation} onCreate={createOrganisation} onLogout={logout} />
      </div>
    )
  }

  return (
    <div className="h-screen bg-white flex flex-col overflow-hidden">
      {showLog && <ActivityLogSidebar orgId={user?.orgId} onClose={() => setShowLog(false)} />}

      <header className="fixed top-0 left-0 right-0 z-[60] bg-white/80 backdrop-blur-md border-b border-gray-200/80 h-14 shrink-0 px-4 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => setIsMobileMenuOpen(true)} className="p-2 hover:bg-indigo-50 rounded-xl text-gray-500 hover:text-indigo-600 md:hidden transition duration-200"><Menu size={18} /></button>
          <div className="flex items-center gap-2.5">
            {orgSettings?.logoURL && !logoError ? (
              <img 
                src={orgSettings.logoURL} 
                alt="Logo" 
                className="w-8 h-8 rounded-xl object-cover shadow-sm ring-2 ring-gray-100"
                onError={() => setLogoError(true)} 
              />
            ) : (
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center shadow-sm"><Building2 size={16} className="text-white" /></div>
            )}
            <span className="text-sm font-bold text-gray-900 tracking-tight">{orgSettings?.name || user?.orgName || 'HRFlow'}</span>
          </div>

          {/* Quick Access Bar */}
          {(() => {
            const userPerms = user?.permissions || {}
            const isAdmin = user?.role?.toLowerCase() === 'admin'
            const quickActions = [
              { label: 'Add Attendance', tab: 'attendance-list', tooltip: 'New entry?', icon: <Calendar size={14} />, module: 'Attendance', right: 'create' },
              { label: 'Expense', tab: 'expense', tooltip: 'New request?', icon: <Wallet size={14} />, module: 'AdvanceExpense', right: 'create' },
              { label: 'Full Summary', tab: 'attendance-list', attendanceSubTab: 'grid', tooltip: 'View monthly breakdown?', icon: <BarChart3 size={14} />, module: 'Attendance', right: 'view' },
              { label: 'Daily Checklist', tab: 'tasks', tasksSubTab: 'checklist', tooltip: 'Track daily checklist?', icon: <CheckCircle2 size={14} />, module: 'Tasks', right: 'view' },
            ].filter(action => {
              if (isAdmin) return true
              if (action.tab === 'expense' && visibleTabIds.includes('advance')) return true
              if (visibleTabIds.includes(action.tab)) return true
              if (action.module === 'Employees') return userPerms['Employees']?.create === true || userPerms['Settings']?.create === true
              const modulePerms = userPerms[action.module] || {}
              return modulePerms[action.right] === true || modulePerms.view === true || modulePerms.read === true
            })
            if (quickActions.length === 0) return null
            return (
              <div className="hidden lg:flex items-center gap-2.5 ml-8 pl-8 border-l border-gray-200/80">
                {quickActions.map(item => {
                  const isActive = (item.tab === 'expense'
                    ? (activeTab === 'advance' && advanceSubTab === 'Add Expense')
                    : activeTab === item.tab) &&
                    (item.tab !== 'attendance-list' || !item.attendanceSubTab || attendanceSubTab === item.attendanceSubTab) &&
                    (item.tab !== 'salary-slip' || !item.salaryActiveTab || salaryActiveTab === item.salaryActiveTab) &&
                    (item.tab !== 'tasks' || !item.tasksSubTab || tasksSubTab === item.tasksSubTab)

                  return (
                    <div key={item.label} className="relative group">
                      <button 
                        onClick={() => { 
                          if (item.tab === 'tasks' && item.tasksSubTab) {
                            setActiveTab('tasks')
                            setTasksSubTab(item.tasksSubTab)
                            setTabSearchParams({ tab: 'tasks', tasksTab: item.tasksSubTab })
                            return
                          }
                          if (!navigateToTab(item.tab)) return
                          if (item.tab === 'attendance-list' && item.attendanceSubTab) setAttendanceSubTab(item.attendanceSubTab);
                          if (item.tab === 'salary-slip' && item.salaryActiveTab) setSalaryActiveTab(item.salaryActiveTab); 
                          if (item.tab === 'salary-slip' && item.salarySubTab) setSalarySubTab(item.salarySubTab); 
                        }} 
                        className={`px-3.5 h-8.5 rounded-lg text-[13px] font-semibold whitespace-nowrap hover:scale-105 active:scale-[0.98] transition duration-150 flex items-center gap-1.5 cursor-pointer ${
                          item.label === 'Daily Checklist'
                            ? isActive
                              ? 'bg-slate-100 text-slate-800 border border-slate-300 shadow-2xs'
                              : 'bg-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 border border-transparent shadow-none'
                            : isActive
                              ? 'bg-indigo-50 text-indigo-700 shadow-sm border border-indigo-100/50' 
                              : 'bg-white text-zinc-600 hover:bg-zinc-50 border border-zinc-200/60 shadow-sm'
                        }`}
                      >
                        <span className={item.label === 'Daily Checklist' ? (isActive ? 'text-slate-700' : 'text-slate-400') : (isActive ? 'text-indigo-600' : 'text-zinc-400')}>
                          {item.icon}
                        </span>
                        {item.label}
                      </button>
                      
                      <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 invisible group-hover:visible opacity-0 scale-95 origin-top group-hover:opacity-100 group-hover:scale-100 transition duration-150 bg-zinc-950 text-white text-[11px] font-semibold py-1.5 px-3 rounded-lg shadow-md whitespace-nowrap z-50 pointer-events-none flex flex-col items-center">
                        <span className="text-zinc-400 text-[9px] uppercase tracking-wider font-bold mb-0.5">{item.label}</span>
                        <span>{item.tooltip}</span>
                        {/* Arrow */}
                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 border-4 border-transparent border-b-zinc-950" />
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })()}
        </div>

        <div className="flex items-center gap-4">
          {/* Organization Switcher - Only show if user has organizations */}
          {user?.orgId && <OrganizationSwitcher />}
          <div className="h-6 w-px bg-gray-200 hidden sm:block"></div>
          
          <button 
            onClick={() => { if (navigateToTab('portal')) setPortalSubTab('profile') }} 
            title="Profile" 
            className="hidden sm:flex items-center gap-2.5 p-1.5 px-2.5 bg-slate-100/80 hover:bg-slate-100 border border-slate-200/60 rounded-xl transition-colors group cursor-pointer"
          >
            {(currentEmployee?.photoURL || user?.photoURL) ? (
              <img src={currentEmployee?.photoURL || user?.photoURL} alt="Profile" className="w-7 h-7 rounded-full object-cover shadow-2xs border border-white" />
            ) : (
              <div className="w-7 h-7 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-xs shadow-2xs">{getInitials(user?.name)}</div>
            )}
            <div className="flex flex-col items-start text-left min-w-0">
              <span className="text-xs font-medium text-slate-900 leading-tight group-hover:text-blue-600 transition-colors truncate max-w-[120px]">
                {user?.name?.split(' ').map((n, i) => i === 0 ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : n.toLowerCase()).join(' ')}
              </span>
              <span className="text-[11px] text-slate-500 truncate max-w-[120px]">{user?.email || user?.role || 'Staff'}</span>
            </div>
          </button>
          <div className="h-6 w-px bg-gray-200 hidden sm:block"></div>
          <button onClick={() => setShowLog(s => !s)} title="Activity Log" className={`p-2.5 rounded-md transition-colors ${showLog ? 'bg-indigo-100 text-indigo-600' : 'text-gray-500 hover:text-indigo-600 hover:bg-indigo-50'}`}><History size={16} /></button>
          <button onClick={logout} title="Logout" className="p-2.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"><LogOut size={16} /></button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden relative mt-14">
        {/* Global Sidebar Tooltip Layer */}
        {isCollapsed && hoveredTooltip && (
          <div 
            className="absolute left-[72px] z-[100] pointer-events-none"
            style={{ top: tooltipTop }}
          >
            <div className="bg-zinc-900 text-white text-[12px] font-medium px-2.5 py-1.5 rounded-lg shadow-xl whitespace-nowrap border border-zinc-800 -translate-y-1/2 ml-2 animate-in fade-in slide-in-from-left-2 duration-200">
              {hoveredTooltip}
            </div>
          </div>
        )}
        {isMobileMenuOpen && (
          <div 
            className="fixed inset-0 bg-black/50 z-50 md:hidden transition-opacity duration-300" 
            onClick={() => setIsMobileMenuOpen(false)} 
          />
        )}
        <aside 
          className={`bg-white border-r border-[#f0f0f2] flex flex-col shrink-0 fixed inset-y-0 left-0 z-50 md:relative md:h-full md:z-30 transition-all duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] select-none shadow-[1px_0_2px_rgba(0,0,0,0.01)] ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'} ${isCollapsed ? 'md:w-16' : 'md:w-56'} w-56`}
        >
          {/* Mobile-only close button header */}
          <div className="md:hidden p-4 flex items-center justify-end border-b border-[#f0f0f2] h-10 shrink-0 bg-white">
            <button 
              onClick={() => setIsMobileMenuOpen(false)} 
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          {/* Nav Items */}
          <nav className="flex-1 space-y-2.5 overflow-y-auto px-1.5 py-1.5 bg-white linear-sidenav-scroll">
            {renderMenu()}
          </nav>

          {/* Collapse sidebar button */}
          <div className="border-t border-[#f0f0f2] bg-white px-2 py-1.5 shrink-0 hidden md:block">
            <div className="flex items-center justify-end">
              <button
                onClick={() => toggleSidebar()}
                title="Toggle Sidebar (⌘B)"
                className="flex h-6 w-6 items-center justify-center rounded text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700 focus:outline-none"
              >
                {isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
              </button>
            </div>
          </div>
        </aside>
        <div className="flex-1 flex flex-col min-w-0 bg-white">
          <main className="flex-1 overflow-auto bg-white relative flex flex-col">
            <ErrorBoundary>
                {(() => {
                  const activeGroup = getActiveGroup()
                  if (activeGroup) {
                    return (
                      <div className="w-full border-b border-gray-200 bg-white/80 backdrop-blur-md shrink-0">
                        <div className="flex items-center gap-1 px-4 overflow-x-auto no-scrollbar">
                          {activeGroup.children.map(childId => {
                            const childTab = visibleTabs.find(t => t.id === childId)
                            if (!childTab) return null
                            const isActive = activeTab === childId
                            return (
                              <button
                                key={childId}
                                onClick={() => navigateToTab(childId)}
                                className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors duration-150 ${
                                  isActive
                                    ? 'border-blue-600 text-blue-700'
                                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                                }`}
                              >
                                {childTab.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  }
                  const activeTabData = visibleTabs.find(t => t.id === activeTab)
                  if (activeTabData && activeTab !== 'operations') {
                    if (activeTab === 'attendance' || activeTab === 'attendance-list') {
                      return (
                        <div className="w-full border-b border-gray-200 bg-white/80 backdrop-blur-md shrink-0">
                          <div className="flex items-center gap-1 px-4 max-w-[1300px] mx-auto overflow-x-auto no-scrollbar">
                            <button
                              onClick={() => setAttendanceSubTab('attendance')}
                              className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors duration-150 ${
                                attendanceSubTab === 'attendance'
                                  ? 'border-blue-600 text-blue-700'
                                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                              }`}
                            >
                              Attendance
                            </button>
                            <button
                              onClick={() => setAttendanceSubTab('grid')}
                              className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors duration-150 ${
                                attendanceSubTab === 'grid'
                                  ? 'border-blue-600 text-blue-700'
                                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                              }`}
                            >
                              Attendance Register
                            </button>
                            <button
                              onClick={() => setAttendanceSubTab('monthly-summary')}
                              className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors duration-150 ${
                                attendanceSubTab === 'monthly-summary'
                                  ? 'border-blue-600 text-blue-700'
                                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                              }`}
                            >
                              Monthly Summary
                            </button>
                            {enableSubcontractor && (
                              <button
                                onClick={() => setAttendanceSubTab('subcontractor-log')}
                                className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors duration-150 ${
                                  attendanceSubTab === 'subcontractor-log'
                                    ? 'border-blue-600 text-blue-700'
                                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                                }`}
                              >
                                Log Sub-Contractor
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    }
                    if (activeTab === 'advance' || activeTab === 'expense') {
                      const advanceModules = ['Add Advance', 'Add Expense', 'Cash Summary', 'Reports']
                      return (
                        <div className="w-full sticky top-0 z-30 border-b border-gray-200 bg-white/95 backdrop-blur-md shrink-0 shadow-sm">
                          <div className="flex items-center gap-1 px-4 max-w-[1300px] mx-auto overflow-x-auto no-scrollbar">
                            {advanceModules.map(mod => {
                              const isActive = advanceSubTab === mod
                              return (
                                <button
                                  key={mod}
                                  onClick={() => setAdvanceSubTab(mod)}
                                  className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors duration-150 ${
                                    isActive
                                      ? 'border-blue-600 text-blue-700'
                                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                                  }`}
                                >
                                  {mod}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    }
                    if (activeTab === 'tasks') {
                      return null
                    }
                    return (
                      <div className="w-full border-b border-gray-200 bg-white/80 backdrop-blur-md shrink-0">
                        <div className="flex items-center px-4 max-w-[1300px] mx-auto">
                          <span className="px-4 py-2.5 text-sm font-semibold text-gray-700 border-b-2 border-blue-600">
                            {activeTabData.label}
                          </span>
                        </div>
                      </div>
                    )
                  }
                  return null
                })()}
                <div className={`module-content-frame w-full flex-1 ${['salary-slip', 'tasks'].includes(activeTab) ? 'max-w-none p-0' : 'max-w-[1300px] mx-auto p-4'}`}>
                  {renderTabContent()}
                </div>
              </ErrorBoundary>
          </main>
        </div>
      </div>
    </div>
  )
}
