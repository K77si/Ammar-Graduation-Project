'use client'

import { useEffect, useMemo, useState, useRef } from 'react'
import {
  Activity, AlertTriangle, ArrowDownLeft, ArrowRightLeft, Bot, Check, ChevronDown, CircleHelp, Download, FileKey2, FileSpreadsheet, Gauge, LayoutDashboard, LogOut, MapPin, Menu, Moon, MoreHorizontal, RotateCcw, Search, Settings2, Sun, Ticket, Trash2, Users, X, UserPlus, Info, Edit3, Lock, Send, Save, Bell, Lightbulb, Shield, Sliders, BarChart3, PieChart, RefreshCw, MessageSquare
} from 'lucide-react'
import { ImportUsersModal } from '@/components/import-users-modal'
import { AdminOwnerGate } from '@/components/admin-owner-gate'
import { NoticeList, noticeBellCount } from '@/components/notice-menu'
import { SanadMark } from '@/components/sanad-mark'
import { TicketFiles } from '@/components/ticket-files'
import { TicketHistory, TicketTools } from '@/components/ticket-tools'
import { PriorityBadge, StatusBadge, StatusLegend, statusTone } from '@/components/status-badge'
import { TicketConversation } from '@/components/ticket-conversation'
import { AiAssistant } from '@/components/ai-assistant'
import { AccountLog } from '@/components/account-log'
import { TicketSearch } from '@/components/ticket-search'
import { KnowledgeEditor } from '@/components/knowledge-editor'
import { PerformancePanel, ticketsOpenedInRange, type AnalyticsRange } from '@/components/performance-panel'
import { ADMIN_PERMISSIONS, grantedPermissions, hasAdminPermission, permissionSummary } from '@/lib/admin-access'
import { ticketStatusPresentation, COMPANY_DOMAIN, EMPLOYEE_NUMBER_HINT, TECH_DEPARTMENT, asRating, departmentLabel, employeeNumberError, formatTicketNo, formatTicketWhen, greetingStyle, isTechnicianRole, normalizeDigits, passwordError, roleLabel, savedDepartments, storedDepartment, ticketNoStyle, ticketNumberMatches } from '@/lib/display'
import { placeLabel, recurringPlaces } from '@/lib/place-patterns'
import { useGreeting } from '@/lib/use-greeting'
import { loadTicketThread, readTicketMeta, sendTicketReply, subscribeTicketChanges, visibleProblem, type ThreadMessage } from '@/lib/ticket-thread'
import { loadTicketEvents } from '@/lib/ticket-events'
import { rememberNotices } from '@/lib/seen-notices'
import { lateTicketReminderMessage, lateTicketReminderNoticeId } from '@/lib/late-ticket-reminder'
import { buildUsersWorkbook } from '@/lib/user-export'
import { adminCloseTicket, closeStale, downloadText, isActive, isDelayed, monthKey, sortTickets, staffTicketAction, ticketAction, ticketsToCsv } from '@/lib/workflow'
import { browserSupabase } from '@/lib/supabase-browser'
import { useTheme } from '@/lib/theme'
import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'
import { Ltr } from '@/lib/bidi'

const supabase = browserSupabase()

function exportDay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date.getTime()
}

interface UserProfile {
  id: string
  full_name: string
  email: string
  username: string
  department: string
  role: string
  is_approved: boolean
  employee_number?: string
  temp_password?: string
  must_change_password?: boolean
  admin_permissions?: string[] | null
  is_owner?: boolean
  availability?: string | null
  created_at?: string
  deleted_at?: string | null
}

function adminNoticeLabel(kind: 'approval' | 'report' | 'urgent' | 'outage' | 'done' | 'delayed') {
  if (kind === 'approval') return 'اعتماد'
  if (kind === 'report') return 'تقرير'
  if (kind === 'outage') return 'تعطل'
  if (kind === 'done') return 'منجز'
  if (kind === 'delayed') return 'متأخر'
  return 'عاجل'
}

function existingDepartmentHead(list: UserProfile[], department: string, exceptId = '') {
  return list.find((person) => !person.deleted_at && person.role === 'department_head' && person.id !== exceptId && departmentLabel(person.department) === departmentLabel(department))
}

function headTakenMessage(person: UserProfile, department: string) {
  return `قسم ${departmentLabel(department)} له رئيس بالفعل: ${person.full_name}. القسم الواحد له رئيس واحد.`
}

interface TicketData {
  id: string
  title: string
  department: string
  status: string
  ai_resolved: boolean
  created_at?: string
  ticket_number?: number | null
  user_id?: string
  assigned_to?: string | null
  assigneeName?: string
  rating?: number
  priority?: string | null
  priority_reason?: string | null
  site_place?: string | null
  device_number?: string | null
  fault_type?: string | null
  resolution?: string | null
  rating_reason?: string | null
  is_private?: boolean | null
  is_outage?: boolean | null
  affected_department?: string | null
  cancel_reason?: string | null
  reopen_reason?: string | null
  resolved_at?: string | null
  closed_at?: string | null
}

function unreadNoticeIds(userId: string, ids: string[]) {
  if (!userId || typeof window === 'undefined') return [] as string[]
  const raw = localStorage.getItem(`sanad-seen:${userId}`)
  if (!raw) return ids
  try {
    const parsed = JSON.parse(raw)
    const seen = new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [])
    return ids.filter((id) => !seen.has(id))
  } catch {
    return ids
  }
}

function sameDay(value?: string | null) {
  if (!value) return false
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return false
  const now = new Date()
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
}

const NEW_USER_DAYS = 7
const NEW_USER_MS = NEW_USER_DAYS * 24 * 60 * 60 * 1000

function isRecentUser(createdAt?: string | null) {
  if (!createdAt) return false
  const created = new Date(createdAt).getTime()
  if (Number.isNaN(created)) return false
  const age = Date.now() - created
  return age >= 0 && age <= NEW_USER_MS
}

export default function Page() {
  const { dark, toggle } = useTheme()
  const [menu, setMenu] = useState(false)
  const [activeTab, setActiveTab] = useState('نظرة عامة')
  const [department, setDepartment] = useState('الكل')
  const [query, setQuery] = useState('')
  const [ticketQuery, setTicketQuery] = useState('')
  const [ticketNoQuery, setTicketNoQuery] = useState('')
  const [ticketStatus, setTicketStatus] = useState<'الكل' | 'مفتوحة' | 'متأخرة' | 'قيد المعالجة' | 'بانتظار الموظف' | 'المنجزة والمغلقة' | 'ملغاة'>('الكل')
  const [exportFrom, setExportFrom] = useState('')
  const [exportTo, setExportTo] = useState('')
  const [ticketActionMsg, setTicketActionMsg] = useState('')
  const [ticketActionBusy, setTicketActionBusy] = useState(false)
  const [settingsMsg, setSettingsMsg] = useState('')
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [pendingDelete, setPendingDelete] = useState<UserProfile | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([])
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [moveIds, setMoveIds] = useState<string[]>([])
  const [moveDepartment, setMoveDepartment] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)
  const showToast = (text: string, tone: 'ok' | 'error' = 'ok') => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ text, tone })
    toastTimer.current = setTimeout(() => setToast(null), 6000)
  }
  const [approvedOnly, setApprovedOnly] = useState(false)

  const [users, setUsers] = useState<UserProfile[]>([])
  const [tickets, setTickets] = useState<TicketData[]>([])
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; actor_name: string; action: string; target_name: string | null; detail: string | null; source?: string | null; created_at: string }>>([])
  const [loading, setLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [exportingUsers, setExportingUsers] = useState(false)
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null)
  const [currentEmail, setCurrentEmail] = useState('')

  const [showAddModal, setShowAddModal] = useState(false)
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const [showAlerts, setShowAlerts] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const alertsMenuRef = useRef<HTMLDivElement>(null)
  useDismissOnOutside(showProfileMenu, profileMenuRef, () => setShowProfileMenu(false))
  useDismissOnOutside(showAlerts, alertsMenuRef, () => setShowAlerts(false))
  useEffect(() => {
    if (!activeDropdown) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !target.closest('[data-user-menu]')) setActiveDropdown(null)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [activeDropdown])
  const [adminNotices, setAdminNotices] = useState<Array<{ id: string; kind: 'approval' | 'report' | 'urgent' | 'outage' | 'done' | 'delayed'; message: string; detail: string; ticketNo?: string; ticketId?: string }>>([])
  const [adminUnread, setAdminUnread] = useState(false)
  const adminAcked = useRef(new Set<string>())
  const [statusEvents, setStatusEvents] = useState<Array<{ ticket_id: string; from_status: string | null; to_status: string | null; created_at: string }>>([])
  const [analyticsRange, setAnalyticsRange] = useState<AnalyticsRange>('30')
  const [analyticsNow, setAnalyticsNow] = useState<number | null>(null)
  const [showEditModal, setShowEditModal] = useState(false)

  // التعديل
  const [editUserId, setEditUserId] = useState('')
  const [editFullName, setEditFullName] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editEmployeeNumber, setEditEmployeeNumber] = useState('')
  const [editPassword, setEditPassword] = useState('')
  const [editRole, setEditRole] = useState('user')
  const [editDepartment, setEditDepartment] = useState('')
  const [editing, setEditing] = useState(false)
  const [editError, setEditError] = useState('')

  // الإضافة
  const [newFullName, setNewFullName] = useState('')
  const [newUsername, setNewUsername] = useState('')
  const [newEmployeeNumber, setNewEmployeeNumber] = useState('')
  const [newDepartment, setNewDepartment] = useState('')
  const [newRole, setNewRole] = useState('user')
  const [newPassword, setNewPassword] = useState('')
  const [adding, setAdding] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [modalError, setModalError] = useState('')
  const [grantTarget, setGrantTarget] = useState<'add' | 'edit' | null>(null)
  const [ownerUsername, setOwnerUsername] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [ownerVerified, setOwnerVerified] = useState(false)
  const [ownerError, setOwnerError] = useState('')
  const [ownerChecking, setOwnerChecking] = useState(false)
  const [pickedPermissions, setPickedPermissions] = useState<string[]>([])
  const [editOriginalRole, setEditOriginalRole] = useState('user')
  const [myPermissions, setMyPermissions] = useState<string[] | null>([])
  const [accessReady, setAccessReady] = useState(false)
  const allowed = (key: string) => accessReady && hasAdminPermission(myPermissions, key)

  // الإعدادات
  const [settingTab, setSettingTab] = useState('عام')
  const [departmentList, setDepartmentList] = useState<string[]>([])
  const departmentsSaving = useRef(false)
  const [newDepartmentName, setNewDepartmentName] = useState('')
  const [editingDepartment, setEditingDepartment] = useState('')
  const [editDepartmentName, setEditDepartmentName] = useState('')
  const [renamingDepartment, setRenamingDepartment] = useState(false)
  const [deleteDepartmentName, setDeleteDepartmentName] = useState('')
  const [ticketEvents, setTicketEvents] = useState<Array<{ id: string; actor_name: string; from_status: string | null; to_status: string | null; note?: string | null; source?: string | null; created_at: string }>>([])
  const [ticketNotes, setTicketNotes] = useState<Array<{ id: string; author_name: string; body: string; created_at: string }>>([])
  const [sysSettings, setSysSettings] = useState({
    ai_enabled: true,
    email_alerts: true,
    auto_assign: true,
    strict_auth: false,
    force_password_change: true
  })
  const [savingSettings, setSavingSettings] = useState(false)
  const [adminId, setAdminId] = useState('')
  const [adminName, setAdminName] = useState('مدير النظام')
  const [adminNumber, setAdminNumber] = useState('')
  const greeting = useGreeting()
  const [selectedTicket, setSelectedTicket] = useState<TicketData | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelectedTicket(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const openTicketId = useRef('')
  const [ticketThread, setTicketThread] = useState<ThreadMessage[]>([])
  const [ticketReply, setTicketReply] = useState('')
  const [ticketReplyError, setTicketReplyError] = useState('')


  useEffect(() => {
    openTicketId.current = selectedTicket?.id || ''
  }, [selectedTicket])

  const resetGrant = () => {
    setGrantTarget(null)
    setOwnerUsername('')
    setOwnerPassword('')
    setOwnerVerified(false)
    setOwnerError('')
    setPickedPermissions([])
  }

  const SESSION_ENDED = 'انتهت جلسة المدير. سجّل الخروج ثم ادخل مرة أخرى، وبعدها أعد التحقق.'
  const LOGIN_REQUIRED = 'يلزم تسجيل الدخول.'

  const tokenExpiry = (session: { expires_at?: number } | null) => {
    if (!session?.expires_at) return 0
    const seconds = session.expires_at > 10_000_000_000 ? Math.floor(session.expires_at / 1000) : session.expires_at
    return seconds * 1000
  }

  const freshAccessToken = async () => {
    const current = await supabase.auth.getSession()
    const session = current.data.session
    const expiry = tokenExpiry(session)
    if (session?.access_token && expiry > Date.now() + 60_000) return session.access_token
    const refreshed = await supabase.auth.refreshSession()
    if (refreshed.data.session?.access_token) return refreshed.data.session.access_token
    if (session?.access_token && expiry > Date.now()) return session.access_token
    return ''
  }

  const authFetch = async (url: string, method: string, body: string) => {
    const send = (token: string) => fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body
    })
    let response = await send(await freshAccessToken())
    if (response.status !== 401) return response
    const preview = await response.clone().json().catch(() => ({} as { error?: string }))
    if (preview.error !== LOGIN_REQUIRED) return response
    const refreshed = await supabase.auth.refreshSession()
    const token = refreshed.data.session?.access_token || ''
    if (!token) return response
    return send(token)
  }

  const markSessionEnded = () => {
    setOwnerVerified(false)
    setOwnerError(SESSION_ENDED)
    setEditError('')
    setModalError('')
  }

  const verifyOwnerAccount = async () => {
    setOwnerChecking(true)
    setOwnerError('')
    const response = await authFetch('/api/auth/owner', 'POST', JSON.stringify({ username: ownerUsername.trim(), password: ownerPassword }))
    const result = await response.json().catch(() => ({} as { error?: string }))
    setOwnerChecking(false)
    if (!response.ok) {
      setOwnerVerified(false)
      setOwnerError(result.error === LOGIN_REQUIRED ? SESSION_ENDED : (result.error || 'البريد أو اسم المستخدم أو كلمة المرور غير صحيحة.'))
      return
    }
    setOwnerError('')
    setEditError('')
    setModalError('')
    setOwnerVerified(true)
  }

  const togglePermission = (key: string) => {
    setPickedPermissions((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])
  }

  const fetchAllData = async (silent = false) => {
    if (!silent) {
      setLoading(true)
      setIsRefreshing(true)
    }

    void closeStale(supabase)
    const loadedUsers = await supabase.from('profiles').select('id, full_name, email, username, department, role, is_approved, employee_number, must_change_password, admin_permissions, availability, is_owner, created_at, deleted_at').order('full_name', { ascending: true })
    const usersData = loadedUsers.error
      ? (await supabase.from('profiles').select('id, full_name, email, username, department, role, is_approved, employee_number, must_change_password, admin_permissions, is_owner, created_at').order('full_name', { ascending: true })).data
      : loadedUsers.data
    if (usersData) setUsers(usersData as UserProfile[])

    const { data: ticketsData } = await supabase.from('tickets').select('*')
    if (ticketsData) {
      setTickets(sortTickets((ticketsData as TicketData[]).map((ticket) => {
        const meta = readTicketMeta(ticket.title)
        const storedAssignee = (ticket as TicketData & { assigned_technician?: string | null }).assigned_technician
        return { ...ticket, title: visibleProblem(meta.problem), assigned_to: storedAssignee || ticket.assigned_to || meta.assigneeId, assigneeName: meta.assigneeName }
      })))
    }

    const { data: eventRows } = await supabase.from('ticket_events').select('ticket_id, from_status, to_status, created_at').in('to_status', ['قيد المعالجة', 'مفتوحة'])
    if (eventRows) setStatusEvents(eventRows)
    const { data: settingsData } = await supabase.from('system_settings').select('*').eq('id', 'main_settings').maybeSingle()
    const auditRich = await supabase.from('admin_audit').select('id, actor_name, action, target_name, detail, source, created_at').order('created_at', { ascending: false }).limit(30)
    const auditPlain = auditRich.error
      ? await supabase.from('admin_audit').select('id, actor_name, action, target_name, detail, created_at').order('created_at', { ascending: false }).limit(30)
      : auditRich
    if (auditPlain.data) setAuditLogs(auditPlain.data)
    if (settingsData) {
      setSysSettings({
        ai_enabled: settingsData.ai_enabled ?? true,
        email_alerts: settingsData.email_alerts ?? true,
        auto_assign: settingsData.auto_assign ?? true,
        strict_auth: settingsData.strict_auth ?? false,
        force_password_change: settingsData.force_password_change !== false
      })
      if (!departmentsSaving.current) {
        const saved = savedDepartments(settingsData.departments)
        setDepartmentList(saved)
        setNewDepartment((current) => current || saved.find((item) => item !== TECH_DEPARTMENT) || saved[0] || '')
      }
    }
    if (!silent) {
      setLoading(false)
      setIsRefreshing(false)
    }
  }

  useEffect(() => {
    async function verifyAdminAccess() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        window.location.href = '/login'
        return
      }
      setCurrentEmail(session.user.email || '')
      setAdminId(session.user.id)
      const loadedProfile = await supabase.from('profiles').select('role, full_name, employee_number, admin_permissions, must_change_password, is_owner, deleted_at').eq('id', session.user.id).single()
      const profile = loadedProfile.error
        ? (await supabase.from('profiles').select('role, full_name, employee_number, admin_permissions, must_change_password, is_owner').eq('id', session.user.id).single()).data
        : loadedProfile.data
      if (profile && 'deleted_at' in profile && profile.deleted_at) {
        await supabase.auth.signOut()
        window.location.href = '/login'
        return
      }
      if (profile?.must_change_password) {
        window.location.href = '/login'
        return
      }
      if (profile?.full_name) setAdminName(profile.full_name)
      if (profile?.employee_number) setAdminNumber(profile.employee_number)
      if (profile) {
        const permissions = grantedPermissions(profile.admin_permissions, profile.is_owner === true)
        setMyPermissions(permissions)
        const tabs: Array<[string, string]> = [
          ['نظرة عامة', 'overview'],
          ['البلاغات', 'tickets'],
          ['المستخدمون', 'users'],
          ['الاعتمادات', 'approvals'],
          ['التحليلات', 'analytics'],
          ['الإعدادات', 'settings']
        ]
        const first = tabs.find(([, key]) => hasAdminPermission(permissions, key))
        if (first) setActiveTab(first[0])
      }
      if (!profile) {
        await supabase.auth.signOut()
        window.location.href = '/login'
        return
      }
      if (profile.role !== 'admin') {
        window.location.href = profile.role === 'technician' || profile.role === 'manager' ? '/technician' : '/employee'
        return
      }
      setAccessReady(true)
      fetchAllData()
    }
    verifyAdminAccess()
    return subscribeTicketChanges(supabase, () => {
      fetchAllData(true)
      if (openTicketId.current) {
        loadTicketThread(supabase, openTicketId.current).then((thread) => setTicketThread(thread.messages))
      }
    })
  }, [])

  const saveSettings = async () => {
    setSavingSettings(true)
    const { error } = await supabase.from('system_settings').upsert({
      id: 'main_settings',
      departments: departmentList,
      ai_enabled: sysSettings.ai_enabled,
      email_alerts: sysSettings.email_alerts,
      auto_assign: sysSettings.auto_assign,
      strict_auth: sysSettings.strict_auth,
      force_password_change: sysSettings.force_password_change
    })
    setSavingSettings(false)
    setSettingsMsg(error ? 'تعذّر حفظ الإعدادات: ' + error.message : 'تم حفظ الإعدادات.')
  }

  const persistDepartments = async (next: string[], okMessage: string) => {
    departmentsSaving.current = true
    setDepartmentList(next)
    const { error } = await supabase.from('system_settings').upsert({ id: 'main_settings', departments: next })
    departmentsSaving.current = false
    if (error) {
      setSettingsMsg('تعذّر حفظ الأقسام: ' + error.message)
      return
    }
    setDepartmentList(next)
    setSettingsMsg(okMessage)
  }

  const removeDepartment = (name: string) => {
    if (name === TECH_DEPARTMENT) return
    const members = users.filter((person) => departmentLabel(person.department) === name).length
    if (members > 0) {
      setSettingsMsg(`لا يمكن حذف قسم ${name} لارتباطه بحسابات (العدد: ${members}). انقل أصحابها إلى قسم آخر أولاً.`)
      return
    }
    if (editingDepartment === name) {
      setEditingDepartment('')
      setEditDepartmentName('')
    }
    void persistDepartments(departmentList.filter((department) => department !== name), `حُذف قسم ${name}، ولن يظهر في قائمة الأقسام.`)
  }

  const renameDepartment = async () => {
    const from = editingDepartment
    const to = editDepartmentName.trim()
    if (!from || renamingDepartment) return
    if (!to) {
      setSettingsMsg('اكتب اسم القسم.')
      return
    }
    if (departmentLabel(to) === from) {
      setEditingDepartment('')
      setEditDepartmentName('')
      return
    }
    if (to === TECH_DEPARTMENT || departmentList.some((department) => departmentLabel(department) === departmentLabel(to))) {
      setSettingsMsg(to === TECH_DEPARTMENT ? 'هذا الاسم محجوز لقسم الدعم التقني.' : `قسم ${to} موجود مسبقاً.`)
      return
    }
    setRenamingDepartment(true)
    const response = await authFetch('/api/departments', 'PATCH', JSON.stringify({ from, to }))
    const result = await response.json().catch(() => ({ error: 'تعذر تعديل اسم القسم.' }))
    setRenamingDepartment(false)
    if (!response.ok) {
      setSettingsMsg(result.error || 'تعذر تعديل اسم القسم.')
      return
    }
    const nextName = departmentLabel(to)
    setDepartmentList((current) => current.map((department) => department === from ? nextName : department))
    setUsers((current) => current.map((person) => departmentLabel(person.department) === from ? { ...person, department: nextName } : person))
    setTickets((current) => current.map((ticket) => ({
      ...ticket,
      department: departmentLabel(ticket.department) === from ? nextName : ticket.department,
      affected_department: departmentLabel(ticket.affected_department) === from ? nextName : ticket.affected_department
    })))
    setEditingDepartment('')
    setEditDepartmentName('')
    setSettingsMsg(`أصبح اسم القسم ${nextName}.`)
  }

  const addDepartment = () => {
    const name = newDepartmentName.trim()
    setNewDepartmentName('')
    if (!name) return
    if (departmentList.some((department) => departmentLabel(department) === departmentLabel(name))) {
      setSettingsMsg(`قسم ${name} موجود مسبقاً.`)
      return
    }
    void persistDepartments([...departmentList, name], `أُضيف قسم ${name}، ويظهر الآن في قائمة القسم عند إضافة مستخدم أو تعديله.`)
  }

  const totalTickets = tickets.length
  const openTicketsCount = tickets.filter(t => t.status === 'مفتوحة').length
  const progressTicketsCount = tickets.filter(t => t.status === 'قيد المعالجة').length
  const delayedCount = tickets.filter((ticket) => isDelayed(ticket)).length
  const urgentOverview = sortTickets(tickets.filter((ticket) => (ticket.priority === 'عاجل' || ticket.is_outage) && isActive(ticket.status)))
  useEffect(() => {
    if (!accessReady || !adminId) return
    if (sysSettings.email_alerts === false) {
      setAdminNotices([])
      setAdminUnread(false)
      return
    }
    const items: Array<{ id: string; kind: 'approval' | 'report' | 'urgent' | 'outage' | 'done' | 'delayed'; message: string; detail: string; ticketNo?: string; ticketId?: string }> = []
    if (hasAdminPermission(myPermissions, 'approvals')) {
      users.forEach((person) => {
        if (person.is_approved !== false) return
        const name = person.full_name || 'مستخدم'
        items.push({ id: `approve-${person.id}`, kind: 'approval', message: `حساب ${name} بانتظار الاعتماد.`, detail: `حساب ${name} بانتظار الاعتماد.` })
      })
    }
    auditLogs.filter((row) => row.action === 'تقرير قسم').slice(0, 5).forEach((row) => {
      const detail = `${row.actor_name}: ${row.detail || row.target_name || 'تقرير قسم'}`
      items.push({ id: `report-${row.id}`, kind: 'report', message: detail, detail })
    })
    if (hasAdminPermission(myPermissions, 'tickets')) {
      tickets.forEach((ticket) => {
        const no = formatTicketNo(ticket.ticket_number)
        if (!ticket.assigned_to && isActive(ticket.status) && (ticket.priority === 'عاجل' || ticket.is_outage)) {
          const kind = ticket.is_outage ? 'outage' as const : 'urgent' as const
          const detail = ticket.is_outage ? 'تعطل قسم بلا فني.' : 'عاجل وبلا فني.'
          items.push({
            id: `${ticket.id}-unassigned`,
            kind,
            message: ticket.is_outage ? `بلاغ تعطل قسم ${no} بلا فني.` : `بلاغ عاجل ${no} بلا فني.`,
            detail,
            ticketNo: no,
            ticketId: ticket.id
          })
        }
        if (ticket.status === 'منجزة' && sameDay(ticket.resolved_at)) {
          items.push({
            id: `${ticket.id}-done-today`,
            kind: 'done',
            message: `أُنجز البلاغ ${no} اليوم.`,
            detail: 'أُنجز اليوم.',
            ticketNo: no,
            ticketId: ticket.id
          })
        }
        if (isDelayed(ticket)) {
          items.push({
            id: lateTicketReminderNoticeId(ticket.id),
            kind: 'delayed',
            message: lateTicketReminderMessage(ticket.ticket_number),
            detail: 'بلا فني منذ أكثر من يوم.',
            ticketNo: no,
            ticketId: ticket.id
          })
        }
      })
    }
    const unread = new Set(unreadNoticeIds(adminId, items.map((item) => item.id)))
    const ordered = [...items.filter((item) => unread.has(item.id)), ...items.filter((item) => !unread.has(item.id))]
    setAdminNotices(ordered.slice(0, 8))
    setAdminUnread([...unread].some((id) => !adminAcked.current.has(id)))
  }, [accessReady, adminId, users, tickets, auditLogs, sysSettings.email_alerts, myPermissions])
  useEffect(() => { setAnalyticsNow(Date.now()) }, [])
  const analyticsTickets = useMemo(() => analyticsNow === null || analyticsRange === 'all' ? tickets : ticketsOpenedInRange(tickets, analyticsRange, analyticsNow), [tickets, analyticsRange, analyticsNow])
  const deptStats = useMemo(() => {
    const counts: Record<string, number> = {}
    analyticsTickets.forEach((ticket) => {
      const requester = users.find((person) => person.id === ticket.user_id)
      const dept = departmentLabel(ticket.affected_department || requester?.department)
      counts[dept] = (counts[dept] || 0) + 1
    })
    return Object.keys(counts).map(key => ({
      label: key,
      count: counts[key]
    })).sort((a, b) => b.count - a.count)
  }, [analyticsTickets, users])

  const handleAddUser = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setModalError('')
    const cleanUsername = newUsername.trim().toLowerCase().replace(/[^a-z0-9._]/g, '')
    if (!cleanUsername) { setModalError('الرجاء إدخال اسم مستخدم صحيح.'); return }
    const weakPassword = passwordError(newPassword, sysSettings.strict_auth)
    if (weakPassword) { setModalError(weakPassword); return }
    const departmentResult = storedDepartment(newRole, isTechnicianRole(newRole) ? TECH_DEPARTMENT : newDepartment)
    if (!('error' in departmentResult) && newRole === 'department_head') {
      const taken = existingDepartmentHead(users, departmentResult.department)
      if (taken) { setModalError(headTakenMessage(taken, departmentResult.department)); setAdding(false); return }
    }
    if ('error' in departmentResult) { setModalError(departmentResult.error); return }
    const generatedEmail = cleanUsername + COMPANY_DOMAIN
    const employeeNumber = normalizeDigits(newEmployeeNumber).replace(/\D/g, '')
    const numberError = employeeNumberError(employeeNumber)
    if (numberError) { setModalError(numberError); return }
    const [{ data: sameEmail }, { data: sameNumber }] = await Promise.all([
      supabase.from('profiles').select('id').ilike('email', generatedEmail).maybeSingle(),
      supabase.from('profiles').select('id').eq('employee_number', employeeNumber).maybeSingle()
    ])
    if (sameEmail) { setModalError('هذا البريد مستخدم لحساب آخر.'); return }
    if (sameNumber) { setModalError('رقم الموظف مستخدم لحساب آخر.'); return }
    if (newRole === 'admin' && !ownerVerified) { setGrantTarget('add'); return }
    if (newRole === 'admin' && pickedPermissions.length === 0) {
      setModalError('اختر صلاحية واحدة على الأقل.')
      setGrantTarget('add')
      return
    }

    setAdding(true)
    const response = await authFetch('/api/users', 'POST', JSON.stringify({
      fullName: newFullName.trim(),
      email: generatedEmail,
      username: cleanUsername,
      employeeNumber,
      department: departmentResult.department,
      role: newRole,
      password: newPassword,
      ownerUsername: ownerUsername.trim(),
      ownerPassword,
      permissions: pickedPermissions
    }))
    const result = await response.json().catch(() => ({ error: 'تعذر إنشاء الحساب.' }))
    if (!response.ok) {
      if (result.error === LOGIN_REQUIRED) {
        if (newRole === 'admin') markSessionEnded()
        else setModalError(SESSION_ENDED)
      } else setModalError(result.error || 'تعذر إنشاء حساب الدخول.')
    }
    else {
      setShowAddModal(false)
      resetGrant()
      setNewFullName('')
      setNewUsername('')
      setNewEmployeeNumber('')
      setNewPassword('')
      setNewRole('user')
      fetchAllData()
      const waiting = result.approved === false ? ' الحساب بانتظار الاعتماد.' : ' يمكن لصاحبه الدخول الآن.'
      const created = result.employeeNumber ? `تم إنشاء الحساب. رقم الموظف: ${result.employeeNumber}.${waiting}` : `تم إنشاء الحساب.${waiting}`
      showToast(result.auditWarning ? `${created} ${result.auditWarning}` : created)
    }
    setAdding(false)
  }

  const openEditModal = (person: UserProfile) => {
    const nextRole = person.role === 'manager' ? 'technician' : person.role
    setEditUserId(person.id); setEditFullName(person.full_name); setEditEmail(person.email); setEditEmployeeNumber(person.employee_number || '');
    setEditPassword(''); setEditDepartment(isTechnicianRole(nextRole) ? TECH_DEPARTMENT : (departmentLabel(person.department) === 'غير محدد' ? (departmentList.find((item) => item !== TECH_DEPARTMENT) || departmentList[0] || '') : departmentLabel(person.department))); setEditRole(nextRole); setEditOriginalRole(nextRole); setEditError('');
    resetGrant()
    setShowEditModal(true); setActiveDropdown(null)
  }

  const handleUpdateUser = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setEditError('')
    const promoting = editRole === 'admin' && editOriginalRole !== 'admin'
    if (promoting && !ownerVerified) { setGrantTarget('edit'); return }
    if (promoting && pickedPermissions.length === 0) {
      setEditError('اختر صلاحية واحدة على الأقل.')
      setGrantTarget('edit')
      return
    }
    const departmentResult = storedDepartment(editRole, isTechnicianRole(editRole) ? TECH_DEPARTMENT : editDepartment)
    if ('error' in departmentResult) { setEditError(departmentResult.error); return }
    if (editRole === 'department_head') {
      const taken = existingDepartmentHead(users, departmentResult.department, editUserId)
      if (taken) { setEditError(headTakenMessage(taken, departmentResult.department)); return }
    }
    const employeeNumber = normalizeDigits(editEmployeeNumber).replace(/\D/g, '')
    const numberError = employeeNumberError(employeeNumber)
    if (numberError) { setEditError(numberError); return }
    const { data: sameNumber } = await supabase.from('profiles').select('id').eq('employee_number', employeeNumber).neq('id', editUserId).maybeSingle()
    if (sameNumber) { setEditError('رقم الموظف مستخدم لحساب آخر.'); return }
    setEditing(true)
    const nextPassword = editPassword.trim()
    const passwordChanged = nextPassword.length > 0
    if (passwordChanged) {
      const weakPassword = passwordError(nextPassword, sysSettings.strict_auth)
      if (weakPassword) { setEditError(weakPassword); setEditing(false); return }
    }
    if (promoting || passwordChanged) {
      const response = await authFetch('/api/users', 'PATCH', JSON.stringify({
        userId: editUserId,
        password: passwordChanged ? nextPassword : undefined,
        fullName: editFullName.trim(),
        department: departmentResult.department,
        role: promoting ? 'admin' : undefined,
        permissions: pickedPermissions,
        ownerUsername: ownerUsername.trim(),
        ownerPassword
      }))
      const result = await response.json().catch(() => ({ error: 'تعذر تحديث الحساب.' }))
      if (!response.ok) {
        setEditing(false)
        if (result.error === LOGIN_REQUIRED) {
          if (promoting) markSessionEnded()
          else setEditError(SESSION_ENDED)
        } else setEditError(result.error || 'تعذر تحديث الحساب.')
        return
      }
      if (promoting) {
        setUsers((current) => current.map((person) => person.id === editUserId ? { ...person, role: 'admin', full_name: editFullName.trim(), department: departmentResult.department, employee_number: employeeNumber, admin_permissions: [...pickedPermissions] } : person))
      }
    }
    const profilePatch = promoting
      ? { employee_number: employeeNumber }
      : { full_name: editFullName.trim(), department: departmentResult.department, role: editRole, employee_number: employeeNumber }
    const { error: profileError } = await supabase.from('profiles').update(profilePatch).eq('id', editUserId)
    if (profileError) {
      const message = profileError.message.includes('employee_number') ? 'رقم الموظف مستخدم لحساب آخر.' : profileError.message
      if (promoting) fetchAllData(true)
      setEditError(message); setEditing(false); return
    }
    resetGrant()
    setShowEditModal(false); fetchAllData(); setEditing(false)
    showToast(passwordChanged ? 'تم تحديث البيانات وكلمة الدخول.' : 'تم تحديث البيانات.')
  }

  const toggleApproval = async (id: string, currentStatus: boolean) => {
    if (!allowed('approvals')) return
    const { error } = await supabase.from('profiles').update({ is_approved: !currentStatus }).eq('id', id)
    if (error) { showToast('تعذّر تغيير حالة الاعتماد: ' + error.message, 'error'); return }
    showToast(currentStatus ? 'تم إيقاف الحساب، ولن يتمكن صاحبه من الدخول.' : 'تم اعتماد الحساب، ويمكن لصاحبه الدخول الآن.')
    fetchAllData()
  }

  const viewingTrash = department === 'المحذوفات' && activeTab === 'المستخدمون'

  const deleteUser = async (id: string, permanent = false) => {
    setDeleting(true)
    const response = await authFetch('/api/users', 'DELETE', JSON.stringify({ userId: id, permanent }))
    const result = await response.json().catch(() => ({ error: 'تعذر حذف المستخدم.' }))
    setDeleting(false)
    setPendingDelete(null)
    if (!response.ok) { showToast(result.error === LOGIN_REQUIRED ? SESSION_ENDED : (result.error || 'تعذّر حذف المستخدم.'), 'error'); return }
    showToast(result.auditWarning ? `${permanent ? 'تم حذف الحساب نهائياً.' : 'نُقل الحساب إلى المحذوفات ولن يتمكن من الدخول.'} ${result.auditWarning}` : (permanent ? 'تم حذف الحساب نهائياً.' : 'نُقل الحساب إلى المحذوفات ولن يتمكن من الدخول.'))
    setSelectedUserIds((current) => current.filter((item) => item !== id))
    fetchAllData(); setActiveDropdown(null)
  }

  const toggleUser = (id: string) => {
    setSelectedUserIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  const toggleVisibleUsers = () => {
    setSelectedUserIds((current) => allVisibleSelected ? current.filter((id) => !visibleIds.includes(id)) : [...new Set([...current, ...visibleIds])])
  }

  const openMove = (ids: string[]) => {
    const next = ids.filter((id) => users.some((person) => person.id === id && !person.is_owner))
    if (!next.length) { showToast('لا يمكن نقل حساب المالك.', 'error'); return }
    setMoveIds(next)
    setMoveDepartment('')
    setBulkDeleteOpen(false)
    setActiveDropdown(null)
  }

  const deleteSelected = async () => {
    const targets = selectedPeople.filter((person) => person.id !== adminId)
    const skippedSelf = selectedPeople.some((person) => person.id === adminId)
    if (!targets.length) {
      setBulkDeleteOpen(false)
      showToast(skippedSelf ? 'لا يمكن حذف حسابك الحالي.' : 'اختر حسابات للحذف.', 'error')
      return
    }
    setBulkBusy(true)
    const failedIds: string[] = []
    const failedNames: string[] = []
    let warning = ''
    for (const person of targets) {
      const response = await authFetch('/api/users', 'DELETE', JSON.stringify({ userId: person.id, permanent: viewingTrash }))
      const result = await response.json().catch(() => ({ error: 'تعذر حذف المستخدم.' }))
      if (!response.ok) { failedIds.push(person.id); failedNames.push(person.full_name || 'مستخدم') }
      else if (!warning && result.auditWarning) warning = String(result.auditWarning)
    }
    setBulkBusy(false)
    setBulkDeleteOpen(false)
    setSelectedUserIds(failedIds)
    fetchAllData()
    const removed = targets.length - failedIds.length
    if (!removed) { showToast(failedNames.length ? `تعذّر حذف: ${failedNames.slice(0, 3).join('، ')}` : 'تعذّر الحذف.', 'error'); return }
    const extra = [failedNames.length ? `تعذّر حذف ${failedNames.length}.` : '', skippedSelf ? 'بقي حسابك الحالي.' : '', warning].filter(Boolean).join(' ')
    const done = viewingTrash ? `تم حذف ${removed} حساب نهائياً.` : `نُقل ${removed} حساب إلى المحذوفات، ولن يتمكن أصحابها من الدخول.`
    showToast(extra ? `${done} ${extra}` : done)
  }

  const moveSelected = async () => {
    if (!moveDepartment) { showToast('اختر القسم أولاً.', 'error'); return }
    setBulkBusy(true)
    const failed: string[] = []
    let moved = 0
    for (const person of movePeople) {
      const response = await authFetch('/api/users', 'PATCH', JSON.stringify({ userId: person.id, moveDepartment }))
      const result = await response.json().catch(() => ({ error: 'تعذر نقل المستخدم.' }))
      if (!response.ok) failed.push(`${person.full_name || 'مستخدم'}${result.error ? `: ${result.error}` : ''}`)
      else moved += 1
    }
    setBulkBusy(false)
    setMoveIds([])
    setMoveDepartment('')
    setSelectedUserIds([])
    fetchAllData()
    const destination = departmentLabel(moveDepartment)
    if (!moved) { showToast(failed[0] || 'تعذّر النقل.', 'error'); return }
    showToast(failed.length ? `تم نقل ${moved} حساب إلى ${destination}. تعذّر نقل: ${failed.slice(0, 2).join('، ')}` : `تم نقل ${moved} حساب إلى ${destination}.`)
  }

  const restoreUser = async (id: string) => {
    const response = await authFetch('/api/users', 'PATCH', JSON.stringify({ userId: id, restore: true }))
    const result = await response.json().catch(() => ({ error: 'تعذر استعادة الحساب.' }))
    setActiveDropdown(null)
    if (!response.ok) { showToast(result.error || 'تعذّرت الاستعادة.', 'error'); return }
    showToast('تمت استعادة الحساب، ويمكن لصاحبه تسجيل الدخول.')
    fetchAllData()
  }

  const restoreSelected = async () => {
    const targets = selectedPeople.filter((person) => person.deleted_at)
    if (!targets.length) { showToast('اختر حسابات من المحذوفات.', 'error'); return }
    setBulkBusy(true)
    const failed: string[] = []
    let restored = 0
    for (const person of targets) {
      const response = await authFetch('/api/users', 'PATCH', JSON.stringify({ userId: person.id, restore: true }))
      if (!response.ok) failed.push(person.full_name || 'مستخدم')
      else restored += 1
    }
    setBulkBusy(false)
    setSelectedUserIds([])
    fetchAllData()
    if (!restored) { showToast(failed[0] ? `تعذّرت استعادة: ${failed.slice(0, 3).join('، ')}` : 'تعذّرت الاستعادة.', 'error'); return }
    showToast(failed.length ? `تمت استعادة ${restored} حساب. تعذّرت استعادة ${failed.length}.` : `تمت استعادة ${restored} حساب، ويمكن لأصحابها الدخول.`)
  }

  const openAdminTicket = async (ticket: TicketData) => {
    if (selectedTicket?.id !== ticket.id) {
      setTicketEvents([])
      setTicketNotes([])
      setTicketThread([])
      setTicketReply('')
    }
    setSelectedTicket(ticket)
    setTicketActionMsg('')
    setTicketReplyError('')
    const [history, notes, thread] = await Promise.all([
      loadTicketEvents(supabase, ticket.id),
      supabase.from('ticket_notes').select('id, author_name, body, created_at').eq('ticket_id', ticket.id).order('created_at', { ascending: true }),
      loadTicketThread(supabase, ticket.id)
    ])
    setTicketEvents(history)
    setTicketNotes(notes.data || [])
    setTicketThread(thread.messages)
    if (thread.error) setTicketReplyError(thread.error)
  }

  const handleAdminReply = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTicket || !ticketReply.trim()) return
    const text = ticketReply.trim()
    setTicketReply('')
    setTicketReplyError('')
    const result = await sendTicketReply(supabase, selectedTicket.id, adminName, text)
    if (result.error) {
      setTicketReplyError(result.error)
      return
    }
    const thread = await loadTicketThread(supabase, selectedTicket.id)
    setTicketThread(thread.messages)
    if (thread.error) setTicketReplyError(thread.error)
  }

  const exportUsers = async () => {
    if (exportingUsers) return
    setExportingUsers(true)
    try {
      const buffer = await buildUsersWorkbook(users.filter((person) => !person.deleted_at).map((person) => ({
        fullName: person.full_name,
        email: person.email,
        employeeNumber: person.employee_number || '',
        department: person.department,
        role: person.role,
        approved: person.is_approved !== false
      })))
      const stamp = new Date().toISOString().slice(0, 10)
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sanad-users-${stamp}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
    } finally {
      setExportingUsers(false)
    }
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  const dynamicDepartments = useMemo(() => {
    const deptsSet = new Set<string>(departmentList.map((item) => departmentLabel(item)))
    users.forEach((person) => {
      const deptName = departmentLabel(person.department)
      if (deptName !== 'غير محدد') deptsSet.add(deptName)
    })
    return ['الكل', ...Array.from(deptsSet)]
  }, [users, departmentList])

  const availableDepartmentsForAdd = useMemo(() => departmentList.map((item) => departmentLabel(item)).filter((item) => item !== TECH_DEPARTMENT), [departmentList])
  const editDepartmentOptions = useMemo(() => {
    const list = departmentList.map((item) => departmentLabel(item))
    return editDepartment && !list.includes(editDepartment) ? [...list, editDepartment] : list
  }, [departmentList, editDepartment])

  const filtered = useMemo(() => {
    return users.filter((person) => {
      const inTrash = Boolean(person.deleted_at)
      if (activeTab === 'المستخدمون' && department === 'المحذوفات') {
        if (!inTrash) return false
      } else if (inTrash) return false
      const userDept = departmentLabel(person.department)
      const matchDept = department === 'الكل' || department === 'المحذوفات' || userDept === department
      if (activeTab === 'الاعتمادات' && person.is_approved !== false) return false
      if (approvedOnly && activeTab === 'المستخدمون' && !person.is_approved) return false
      const searchQuery = query.toLowerCase().trim()
      const roleName = roleLabel(person.role)
      const matchSearch = !searchQuery || normalizeDigits([person.full_name, person.email, person.username, person.employee_number, person.department, roleName].filter(Boolean).join(' ')).toLowerCase().includes(normalizeDigits(searchQuery))
      return matchDept && matchSearch
    })
    }, [users, department, query, activeTab, approvedOnly])

  const selectableUsers = filtered.filter((person) => !person.is_owner)
  const selectedPeople = selectableUsers.filter((person) => selectedUserIds.includes(person.id))
  const movePeople = users.filter((person) => moveIds.includes(person.id) && !person.is_owner)
  const moveChoices = [...new Set(departmentList.map((item) => departmentLabel(item)).filter((item) => item && item !== 'غير محدد'))]
  const visibleIds = selectableUsers.map((person) => person.id)
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedUserIds.includes(id))

  const filteredTickets = useMemo(() => {
    const term = normalizeDigits(ticketQuery).trim().toLowerCase()
    const plainTerm = term.replace(/#/g, '')
    return tickets.filter((ticket) => {
      if (ticketStatus === 'مفتوحة' && ticket.status !== 'مفتوحة') return false
      if (ticketStatus === 'متأخرة' && !isDelayed(ticket)) return false
      if (ticketStatus === 'قيد المعالجة' && ticket.status !== 'قيد المعالجة') return false
      if (ticketStatus === 'بانتظار الموظف' && ticket.status !== 'بانتظار الموظف') return false
      if (ticketStatus === 'ملغاة' && ticket.status !== 'ملغاة') return false
      if (ticketStatus === 'المنجزة والمغلقة' && ticket.status !== 'منجزة' && ticket.status !== 'مغلقة') return false
      if (!ticketNumberMatches(ticket.ticket_number, ticketNoQuery)) return false
      if (plainTerm && /^\d+$/.test(plainTerm)) return ticketNumberMatches(ticket.ticket_number, plainTerm)
      if (!term) return true
      const requester = users.find((person) => person.id === ticket.user_id)
      const worker = users.find((person) => person.id === ticket.assigned_to)
      const text = normalizeDigits([ticket.title, ticket.status, ticket.fault_type, ticket.priority, ticket.site_place, placeLabel(ticket.site_place), ticket.affected_department, requester?.full_name, requester?.employee_number, requester?.department, ticket.assigneeName, worker?.full_name, worker?.employee_number].filter(Boolean).join(' ')).toLowerCase()
      return text.includes(term) || (plainTerm !== term && text.includes(plainTerm))
    })
  }, [tickets, users, ticketQuery, ticketNoQuery, ticketStatus])

  const [monthClock, setMonthClock] = useState<number | null>(null)
  useEffect(() => { setMonthClock(Date.now()) }, [])
  const placeRepeats = useMemo(() => {
    if (monthClock === null) return []
    const rows = tickets.map((ticket) => {
      const requester = users.find((person) => person.id === ticket.user_id)
      return { ...ticket, department: ticket.affected_department || requester?.department || '' }
    })
    return recurringPlaces(rows, monthClock).slice(0, 5)
  }, [tickets, users, monthClock])

  const approvedCount = users.filter((u) => u.is_approved).length
  const pendingCount = users.filter((u) => u.is_approved === false).length

  if (!accessReady) return <main className="app-shell" style={{ minHeight: '100vh' }} aria-busy="true" />

  return (
    <main dir="rtl" className="app-shell">
      {menu && <button aria-label="إغلاق القائمة" className="mobile-scrim" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div>
          <div className="brand">
            <div className="brand-mark"><SanadMark size={34} /></div>
            <div><strong>سند</strong><small>منصة الدعم الفني</small></div>
            <button className="icon-btn mobile-close" aria-label="إغلاق القائمة" onClick={() => setMenu(false)}><X /></button>
          </div>
          <div className="workspace">
            <div><span className="workspace-dot" /><span>بوابة مدير النظام</span></div>
          </div>
          <nav className="nav">
            <p>لوحة التحكم</p>
            {allowed('overview') && <Nav icon={<LayoutDashboard />} label="نظرة عامة" active={activeTab === 'نظرة عامة'} onClick={() => {setActiveTab('نظرة عامة'); setMenu(false)}} />}
            <Nav icon={<Bot />} label="اسأل سند" active={activeTab === 'اسأل سند'} onClick={() => { setActiveTab('اسأل سند'); setMenu(false) }} />
            {allowed('tickets') && <Nav icon={<Ticket />} label="البلاغات" active={activeTab === 'البلاغات'} onClick={() => { setTicketStatus('الكل'); setActiveTab('البلاغات'); setMenu(false) }} />}
            {allowed('users') && <Nav icon={<Users />} label="المستخدمون" badge={users.length.toString()} active={activeTab === 'المستخدمون'} onClick={() => { setApprovedOnly(false); setActiveTab('المستخدمون'); setMenu(false) }} />}
            {allowed('approvals') && <Nav icon={<FileKey2 />} label="الاعتمادات" badge={pendingCount.toString()} active={activeTab === 'الاعتمادات'} onClick={() => {setActiveTab('الاعتمادات'); setMenu(false)}} />}
            {(allowed('analytics') || allowed('settings')) && <p className="nav-label">الإدارة</p>}
            {allowed('analytics') && <Nav icon={<Gauge />} label="التحليلات" active={activeTab === 'التحليلات'} onClick={() => {setActiveTab('التحليلات'); setMenu(false)}} />}
            {allowed('settings') && <Nav icon={<Settings2 />} label="الإعدادات" active={activeTab === 'الإعدادات'} onClick={() => {setActiveTab('الإعدادات'); setMenu(false)}} />}
          </nav>
        </div>

        {/* زر تسجيل الخروج السفلي السريع */}
        <div style={{ padding: '16px', borderTop: `1px solid ${'var(--border)'}` }}>
          <button onClick={handleLogout} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: 'none', borderRadius: '10px', padding: '12px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', transition: '0.2s' }}>
            <LogOut size={16} />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="فتح القائمة" onClick={() => setMenu(true)}><Menu /></button>
          <div className="breadcrumbs"><span>لوحة الإدارة</span> <b>/</b> <strong>{activeTab}</strong></div>
          <div className="top-actions" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {(allowed('tickets') || allowed('approvals')) && (
              <div ref={alertsMenuRef} style={{ position: 'relative' }}>
                <button className="icon-btn" aria-label={noticeBellCount(adminNotices) ? `التنبيهات، ${noticeBellCount(adminNotices)} بلاغ` : 'التنبيهات'} title="التنبيهات" aria-expanded={showAlerts} onClick={() => { const next = !showAlerts; if (next) { adminNotices.forEach((item) => adminAcked.current.add(item.id)); rememberNotices(adminId, adminNotices.map((item) => item.id)); setAdminUnread(false) } setShowAlerts(next); setShowProfileMenu(false) }}>
                  <Bell />
                  {noticeBellCount(adminNotices) > 0 && <span className="bell-count">{noticeBellCount(adminNotices)}</span>}
                </button>
                {showAlerts && (
                  <NoticeList
                    title="تنبيهات الإدارة"
                    count={noticeBellCount(adminNotices)}
                    empty={sysSettings.email_alerts === false ? 'تنبيهات البوابة متوقفة من إعدادات النظام.' : 'لا توجد تنبيهات جديدة.'}
                    items={sysSettings.email_alerts === false ? [] : adminNotices.map((notice) => ({ id: notice.id, kind: notice.kind, label: adminNoticeLabel(notice.kind), detail: notice.detail, ticketNo: notice.ticketNo }))}
                    onPick={(id) => {
                      const notice = adminNotices.find((item) => item.id === id)
                      setShowAlerts(false)
                      if (notice?.ticketId) {
                        const ticket = tickets.find((item) => item.id === notice.ticketId)
                        if (ticket && allowed('tickets')) openAdminTicket(ticket)
                      } else if (notice?.kind === 'approval' && allowed('approvals')) {
                        setActiveTab('الاعتمادات')
                      }
                    }}
                  />
                )}
              </div>
            )}
            <button className="icon-btn" aria-label="المساعدة" onClick={() => setShowHelpModal(true)} title="معلومات النظام"><CircleHelp /></button>
            <button className="theme-toggle" aria-label="تبديل المظهر" onClick={toggle}>{dark ? <Sun /> : <Moon />}</button>
            <div ref={profileMenuRef} style={{ position: 'relative' }}>
              <div className="top-avatar" onClick={() => { setShowProfileMenu(!showProfileMenu); setShowAlerts(false) }} style={{ cursor: 'pointer', userSelect: 'none' }} title="إعدادات الحساب">{adminName.slice(0, 2)}</div>
              {showProfileMenu && (
                <div style={{ position: 'absolute', left: 0, top: '45px', background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.15)', width: '220px', zIndex: 100, padding: '12px' }}>
                  <div style={{ paddingBottom: '10px', borderBottom: `1px solid ${'var(--border)'}`, marginBottom: '8px' }}>
                    <strong style={{ display: 'block', fontSize: '13px', color: 'var(--text)' }}>{adminName}</strong>
                    {adminNumber && <small style={{ display: 'block', fontSize: '12px', color: '#94a3b8' }}>رقم الموظف: <Ltr as="b" style={{ color: '#7c3aed', fontWeight: 800 }}>{adminNumber}</Ltr></small>}
                    <Ltr as="small" style={{ display: 'block', color: '#94a3b8', fontSize: '11px', wordBreak: 'break-all' }}>{currentEmail}</Ltr>
                  </div>
                  {allowed('settings') && <button onClick={() => { setShowProfileMenu(false); setActiveTab('الإعدادات'); }} style={{ width: '100%', textAlign: 'right', background: 'transparent', border: 'none', color: 'var(--text)', padding: '8px', fontSize: '13px', cursor: 'pointer', borderRadius: '6px' }}><Settings2 size={14} style={{ display: 'inline', marginLeft: 6 }} /> إعدادات النظام</button>}
                  <button onClick={handleLogout} style={{ width: '100%', textAlign: 'right', background: 'transparent', border: 'none', color: '#ef4444', padding: '8px', fontSize: '13px', cursor: 'pointer', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}><LogOut size={14} /> تسجيل الخروج</button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="page-wrap">
          <div className="page-heading">
            <div>
              <p className="day-greeting" style={greetingStyle}>{greeting}، {adminName}</p>
              <div className="eyebrow">بوابة مدير النظام</div>
              <h1>
                {activeTab === 'اسأل سند' ? 'اسأل سند' :
                 activeTab === 'التحليلات' ? 'تحليلات البلاغات' :
                 activeTab === 'الإعدادات' ? 'إعدادات النظام' :
                 activeTab === 'البلاغات' ? 'البلاغات' :
                 activeTab === 'المستخدمون' ? 'المستخدمون' :
                 activeTab === 'الاعتمادات' ? 'الاعتمادات' : 'نظرة عامة'}
              </h1>
              <p>{activeTab === 'اسأل سند' ? 'الحسابات والبلاغات، حسب صلاحيتك.' : activeTab === 'التحليلات' ? 'سرعة الاستلام والحل، وأداء الفنيين، وعدد البلاغات.' : activeTab === 'الإعدادات' ? 'إعدادات النظام، والحلول السريعة، والردود الجاهزة، والأمان.' : 'متابعة البلاغات والحسابات.'}</p>
            </div>
            {(activeTab === 'نظرة عامة' || activeTab === 'المستخدمون' || activeTab === 'الاعتمادات') && (
              <div className="page-heading-actions">
                {activeTab === 'المستخدمون' && allowed('users') && <button className="primary-btn" onClick={() => { resetGrant(); setModalError(''); setShowAddModal(true) }}><UserPlus size={16} /> إضافة مستخدم</button>}
                {activeTab === 'المستخدمون' && allowed('users') && <button className="primary-btn" onClick={() => setShowImportModal(true)}><FileSpreadsheet size={16} /> استيراد من إكسل</button>}
                {activeTab === 'المستخدمون' && allowed('users') && <button className="primary-btn" onClick={() => void exportUsers()} disabled={exportingUsers || users.length === 0} style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', boxShadow: 'none' }}><Download size={16} /> {exportingUsers ? 'جاري التصدير...' : 'تصدير إلى إكسل'}</button>}
                <button className="primary-btn" onClick={() => fetchAllData()} disabled={isRefreshing} style={{ background: '#8b5cf6', color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} /> {isRefreshing ? 'جاري التحديث...' : 'تحديث البيانات'}
                </button>
              </div>
            )}
            {activeTab === 'الإعدادات' && allowed('settings') && settingTab !== 'الحلول' && settingTab !== 'الردود' && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                <button className="primary-btn" onClick={saveSettings} disabled={savingSettings}>{savingSettings ? 'جاري الحفظ...' : <><Save size={16} /> حفظ التغييرات</>}</button>
                {settingsMsg && <small style={{ color: settingsMsg.startsWith('تعذر') || settingsMsg.startsWith('لا ') ? '#ef4444' : '#10b981', fontSize: '12px' }}>{settingsMsg}</small>}
              </div>
            )}
          </div>

          {/* ----- (نظرة عامة) ----- */}
          {activeTab === 'اسأل سند' && (
            <div className="ask-sanad">
              <AiAssistant supabase={supabase} mode="admin" permissions={myPermissions} onTicketsChanged={() => { void fetchAllData(true) }} />
            </div>
          )}

          {activeTab === 'نظرة عامة' && allowed('overview') && (
            <>
              <div className="stats-grid">
                <Stat icon={<Ticket />} label="البلاغات المفتوحة" value={openTicketsCount.toString()} sub="بانتظار فني" onClick={() => { setTicketStatus('مفتوحة'); setActiveTab('البلاغات'); setMenu(false) }} />
                <Stat icon={<Activity />} label="قيد المعالجة" value={progressTicketsCount.toString()} sub="فني يعمل عليها" onClick={() => { setTicketStatus('قيد المعالجة'); setActiveTab('البلاغات'); setMenu(false) }} />
                <Stat icon={<Users />} label="المستخدمون المعتمدون" value={approvedCount.toString()} sub="يمكنهم الدخول" onClick={() => { setApprovedOnly(true); setActiveTab('المستخدمون'); setMenu(false) }} />
                <Stat icon={<Check />} label="إجمالي البلاغات" value={totalTickets.toString()} sub="كل البلاغات المسجلة" onClick={() => { setTicketStatus('الكل'); setActiveTab('البلاغات'); setMenu(false) }} />
              </div>
              {allowed('tickets') && placeRepeats.length > 0 && (
                <section className="panel users-panel" aria-label="أماكن يتكرر فيها العطل">
                  <PanelHeader icon={<MapPin />} title="أماكن يتكرر فيها العطل" action="" />
                  <div className="place-repeat-list">
                    {placeRepeats.map((item) => (
                      <button key={item.key} type="button" className="place-repeat-row" onClick={() => { setTicketStatus('الكل'); setTicketNoQuery(''); setTicketQuery(item.place); setActiveTab('البلاغات'); setMenu(false) }}>
                        <span className="place-repeat-where">
                          {item.building ? <b><small>المبنى</small>{item.building}</b> : null}
                          {item.floor ? <b><small>الدور</small>{item.floor}</b> : null}
                          {!item.building && !item.floor ? <b>{item.place}</b> : null}
                          <b><small>القسم</small>{item.department}</b>
                          <b><small>العطل</small>{item.fault}</b>
                        </span>
                        <strong>{item.detail}</strong>
                        <span className="place-repeat-open">عرض البلاغات</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {delayedCount === 0 && pendingCount === 0 && urgentOverview.length === 0 ? (
                <p className="admin-overview-quiet">لا شيء يحتاج تدخلك الآن.</p>
              ) : (
                <>
                  {allowed('tickets') && urgentOverview.length > 0 && (
                    <section className="panel users-panel">
                      <PanelHeader icon={<AlertTriangle />} title="بلاغات عاجلة غير منتهية" action="" />
                      <div className="table-scroll">
                        <table className="tech-queue">
                          <thead>
                            <tr>
                              <th>رقم البلاغ</th>
                              <th>المشكلة</th>
                              <th>القسم</th>
                              <th>الحالة</th>
                            </tr>
                          </thead>
                          <tbody>
                            {urgentOverview.map((ticket) => {
                              const requester = users.find((person) => person.id === ticket.user_id)
                              const dept = departmentLabel(ticket.affected_department || ticket.department || requester?.department)
                              return (
                                <tr key={ticket.id} onClick={() => { void openAdminTicket(ticket) }} style={{ cursor: 'pointer' }}>
                                  <td><span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(ticket.ticket_number)}</span></td>
                                  <td className="tech-queue-problem-cell">
                                    <p className="tech-queue-problem" dir="rtl">{ticket.title}</p>
                                    {ticket.is_outage && <span className="tech-queue-tag tech-queue-tag--outage">تعطل قسم</span>}
                                  </td>
                                  <td>{dept}</td>
                                  <td className="tech-queue-pill-cell"><StatusBadge status={ticket.status} reopenReason={ticket.reopen_reason} /></td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                  {(pendingCount > 0 || (allowed('tickets') && delayedCount > 0)) && (
                    <div className="dashboard-grid">
                      {pendingCount > 0 && (
                        <section className="panel copilot">
                          <PanelHeader icon={<FileKey2 />} title="حسابات بانتظار الاعتماد" action="" />
                          <div className="suggestion">
                            <div className="suggestion-icon"><AlertTriangle /></div>
                            <div><b>قبل أن يدخل الحساب</b><p>{`عدد الحسابات التي لا تستطيع الدخول قبل الاعتماد: ${pendingCount}.`}</p>{allowed('approvals') && <button className="text-btn" onClick={() => setActiveTab('الاعتمادات')}>مراجعة الطلبات المعلقة <ArrowDownLeft /></button>}</div>
                          </div>
                        </section>
                      )}
                      {allowed('tickets') && delayedCount > 0 && (
                        <section className="panel copilot">
                          <PanelHeader icon={<AlertTriangle />} title="بلاغات متأخرة" action="" />
                          <div className="suggestion">
                            <div className="suggestion-icon" style={{ color: '#ef4444' }}><AlertTriangle /></div>
                            <div><b>مفتوحة منذ أكثر من يوم دون فني</b><p>{`عدد البلاغات: ${delayedCount}. عيّن لها فنيين.`}</p><button className="text-btn" onClick={() => { setTicketStatus('متأخرة'); setActiveTab('البلاغات') }}>عرض المتأخرة <ArrowDownLeft /></button></div>
                          </div>
                        </section>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* ----- (التحليلات) ----- */}
          {activeTab === 'التحليلات' && allowed('analytics') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <PerformancePanel showRaterNotes onRangeChange={setAnalyticsRange} tickets={tickets.map((ticket) => ({ ...ticket, rater_name: ticket.user_id ? users.find((person) => person.id === ticket.user_id)?.full_name : '' }))} events={statusEvents} technicians={users.filter((person) => isTechnicianRole(person.role)).map((person) => ({ id: person.id, full_name: person.full_name }))} />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '20px' }}>
                <section className="panel">
                  <PanelHeader icon={<PieChart />} title="البلاغات حسب قسم صاحبها" action="" />
                  <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {deptStats.length > 0 ? deptStats.map((stat, i) => (
                      <ProgressBar key={i} label={stat.label} count={stat.count} total={analyticsTickets.length} color={i % 2 === 0 ? '#8b5cf6' : '#10b981'} />
                    )) : (
                      <div className="empty-state">لا توجد بلاغات في هذه الفترة.</div>
                    )}
                  </div>
                </section>
                
                <section className="panel">
                  <PanelHeader icon={<BarChart3 />} title="البلاغات حسب الحالة" action="" />
                  <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <ProgressBar label="مفتوحة" count={analyticsTickets.filter(t => t.status === 'مفتوحة').length} total={analyticsTickets.length} color={statusTone('مفتوحة').color} />
                    <ProgressBar label="قيد المعالجة" count={analyticsTickets.filter(t => t.status === 'قيد المعالجة').length} total={analyticsTickets.length} color={statusTone('قيد المعالجة').color} />
                    <ProgressBar label="بانتظار الموظف" count={analyticsTickets.filter(t => t.status === 'بانتظار الموظف').length} total={analyticsTickets.length} color={statusTone('بانتظار الموظف').color} />
                    <ProgressBar label="منجزة" count={analyticsTickets.filter(t => t.status === 'منجزة').length} total={analyticsTickets.length} color={statusTone('منجزة').color} />
                    <ProgressBar label="مغلقة" count={analyticsTickets.filter(t => t.status === 'مغلقة').length} total={analyticsTickets.length} color={statusTone('مغلقة').color} />
                    <ProgressBar label="ملغاة" count={analyticsTickets.filter(t => t.status === 'ملغاة').length} total={analyticsTickets.length} color={statusTone('ملغاة').color} />
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* ----- (الإعدادات) ----- */}
          {activeTab === 'الإعدادات' && allowed('settings') && (
            <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-start' }}>
              <div style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', width: '250px', overflow: 'hidden' }}>
                <button onClick={() => setSettingTab('عام')} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '16px', background: settingTab === 'عام' ? ('var(--field)') : 'transparent', border: 'none', borderRight: settingTab === 'عام' ? '3px solid #8b5cf6' : '3px solid transparent', color: settingTab === 'عام' ? ('var(--text)') : '#94a3b8', cursor: 'pointer', textAlign: 'right', fontWeight: settingTab === 'عام' ? 'bold' : 'normal' }}><Sliders size={18} /> إعدادات النظام</button>
                <button onClick={() => setSettingTab('المساعد')} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '16px', background: settingTab === 'المساعد' ? ('var(--field)') : 'transparent', border: 'none', borderRight: settingTab === 'المساعد' ? '3px solid #8b5cf6' : '3px solid transparent', color: settingTab === 'المساعد' ? ('var(--text)') : '#94a3b8', cursor: 'pointer', textAlign: 'right', fontWeight: settingTab === 'المساعد' ? 'bold' : 'normal' }}><Bot size={18} /> المساعد الذكي</button>
                <button onClick={() => setSettingTab('الحلول')} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '16px', background: settingTab === 'الحلول' ? ('var(--field)') : 'transparent', border: 'none', borderRight: settingTab === 'الحلول' ? '3px solid #8b5cf6' : '3px solid transparent', color: settingTab === 'الحلول' ? ('var(--text)') : '#94a3b8', cursor: 'pointer', textAlign: 'right', fontWeight: settingTab === 'الحلول' ? 'bold' : 'normal' }}><Lightbulb size={18} /> الحلول السريعة</button>
                <button onClick={() => setSettingTab('الردود')} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '16px', background: settingTab === 'الردود' ? ('var(--field)') : 'transparent', border: 'none', borderRight: settingTab === 'الردود' ? '3px solid #8b5cf6' : '3px solid transparent', color: settingTab === 'الردود' ? ('var(--text)') : '#94a3b8', cursor: 'pointer', textAlign: 'right', fontWeight: settingTab === 'الردود' ? 'bold' : 'normal' }}><MessageSquare size={18} /> الردود الجاهزة</button>
                <button onClick={() => setSettingTab('إشعارات')} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '16px', background: settingTab === 'إشعارات' ? ('var(--field)') : 'transparent', border: 'none', borderRight: settingTab === 'إشعارات' ? '3px solid #8b5cf6' : '3px solid transparent', color: settingTab === 'إشعارات' ? ('var(--text)') : '#94a3b8', cursor: 'pointer', textAlign: 'right', fontWeight: settingTab === 'إشعارات' ? 'bold' : 'normal' }}><Bell size={18} /> الإشعارات والتنبيهات</button>
                <button onClick={() => setSettingTab('أمان')} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '16px', background: settingTab === 'أمان' ? ('var(--field)') : 'transparent', border: 'none', borderRight: settingTab === 'أمان' ? '3px solid #8b5cf6' : '3px solid transparent', color: settingTab === 'أمان' ? ('var(--text)') : '#94a3b8', cursor: 'pointer', textAlign: 'right', fontWeight: settingTab === 'أمان' ? 'bold' : 'normal' }}><Shield size={18} /> الأمان والصلاحيات</button>
              </div>

              <div style={{ flex: 1, background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', padding: '2rem' }}>
                <h2 style={{ fontSize: '18px', fontWeight: 'bold', marginBottom: '1.5rem', borderBottom: `1px solid ${'var(--border)'}`, paddingBottom: '1rem', color: 'var(--text)' }}>
                  {settingTab === 'عام' ? 'إعدادات النظام العامة' : settingTab === 'المساعد' ? 'المساعد الذكي' : settingTab === 'الحلول' ? 'الحلول السريعة' : settingTab === 'الردود' ? 'الردود الجاهزة' : settingTab === 'إشعارات' ? 'إعدادات التنبيهات' : 'الأمان والوصول'}
                </h2>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  {settingTab === 'عام' && (
                    <>
                      <ToggleOption label="اقترح نوع الحل من نص البلاغ" desc="يقترح نوع الحل من وصف المشكلة، ويمكن للموظف تغييره." checked={sysSettings.auto_assign} onChange={() => setSysSettings({...sysSettings, auto_assign: !sysSettings.auto_assign})} dark={dark} />
                      <div>
                        <div style={{ fontSize: '13px', marginBottom: '6px' }}>الأقسام</div>
                                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                          {departmentList.map((item) => (
                            editingDepartment === item ? (
                              <form key={item} onSubmit={(event) => { event.preventDefault(); void renameDepartment() }} style={{ display: 'flex', gap: '6px', alignItems: 'center', border: '1px solid #c4b5fd', borderRadius: '8px', padding: '4px' }}>
                                <input aria-label={`اسم قسم ${item}`} value={editDepartmentName} onChange={(event) => setEditDepartmentName(event.target.value)} autoFocus style={{ background: 'var(--field)', border: '1px solid var(--field-border)', borderRadius: '6px', padding: '6px 8px', color: 'var(--text)', minWidth: '140px' }} />
                                <button type="submit" disabled={renamingDepartment} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}>{renamingDepartment ? '...' : 'حفظ'}</button>
                                <button type="button" onClick={() => { setEditingDepartment(''); setEditDepartmentName('') }} style={{ background: 'transparent', color: 'inherit', border: '1px solid var(--border)', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}>إلغاء</button>
                              </form>
                            ) : (
                              <span key={item} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: '1px solid #c4b5fd', borderRadius: '8px', padding: '6px 10px' }}>
                                {item}
                                {item !== TECH_DEPARTMENT && <button type="button" onClick={() => { setEditingDepartment(item); setEditDepartmentName(item) }} style={{ background: 'transparent', color: '#7c3aed', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 700 }}>تعديل</button>}
                                {item !== TECH_DEPARTMENT && <button type="button" aria-label={`حذف ${item}`} title="حذف القسم" onClick={() => setDeleteDepartmentName(item)} style={{ background: 'transparent', color: 'inherit', border: 'none', padding: 0, cursor: 'pointer' }}>×</button>}
                              </span>
                            )
                          ))}
                        </div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input aria-label="اسم القسم الجديد" value={newDepartmentName} onChange={(event) => setNewDepartmentName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addDepartment() } }} placeholder="قسم جديد" style={{ flex: 1, background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)' }} />
                          <button type="button" onClick={addDepartment} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '0 12px', cursor: 'pointer' }}>إضافة</button>
                        </div>
                        <small style={{ color: '#94a3b8' }}>يُحفظ القسم مباشرة ويظهر في قائمة القسم. تعديل الاسم يشمل حسابات القسم وبلاغاته. لا يُحذف قسم فيه حسابات، والحذف يطلب تأكيداً.</small>
                      </div>
                    </>
                  )}

                  {settingTab === 'المساعد' && (
                    <ToggleOption label="تشغيل المساعد الذكي" desc="يقترح حلولاً ويشرح قبل فتح البلاغ. إيقافه لا يوقف أسئلة الأرقام والإجراءات المعروفة." checked={sysSettings.ai_enabled} onChange={() => setSysSettings({...sysSettings, ai_enabled: !sysSettings.ai_enabled})} dark={dark} />
                  )}

                  {settingTab === 'الحلول' && (
                    <>
                      <p style={{ margin: 0, fontSize: '13px', color: '#94a3b8', lineHeight: 1.7 }}>تظهر للموظف عند كتابة بلاغ يشبهها، ويعتمد عليها المساعد الذكي. تُحفظ مباشرة.</p>
                      <KnowledgeEditor supabase={supabase} kind="faq" />
                    </>
                  )}

                  {settingTab === 'الردود' && (
                    <>
                      <p style={{ margin: 0, fontSize: '13px', color: '#94a3b8', lineHeight: 1.7 }}>يختارها الفني عند الرد على البلاغ. تُحفظ مباشرة.</p>
                      <KnowledgeEditor supabase={supabase} kind="templates" />
                    </>
                  )}

                  {settingTab === 'إشعارات' && (
                    <>
                      <ToggleOption label="تنبيهات داخل البوابة" desc="تنبيهات الحالة والردود في الجرس، بدون بريد." checked={sysSettings.email_alerts} onChange={() => setSysSettings({...sysSettings, email_alerts: !sysSettings.email_alerts})} dark={dark} />
                    </>
                  )}

                  {settingTab === 'أمان' && (
                    <>
                      <ToggleOption label="إجبار تغيير كلمة المرور عند أول تسجيل دخول" desc="عند أول دخول للمستخدم الجديد." checked={sysSettings.force_password_change} onChange={() => setSysSettings({...sysSettings, force_password_change: !sysSettings.force_password_change})} dark={dark} />
                      <ToggleOption label="كلمة مرور أقوى" desc="8 أحرف على الأقل، فيها حرف ورقم." checked={sysSettings.strict_auth} onChange={() => setSysSettings({...sysSettings, strict_auth: !sysSettings.strict_auth})} dark={dark} />
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ----- (المستخدمون والاعتمادات) ----- */}
          {((activeTab === 'المستخدمون' && allowed('users')) || (activeTab === 'الاعتمادات' && allowed('approvals'))) && (<>
            <section className="panel users-panel">
              <div className="users-header">
                <div>
                  <PanelHeader icon={<Users />} title={activeTab === 'الاعتمادات' ? 'طلبات الاعتماد' : 'إدارة المستخدمين'} action="" />
                  <p>{activeTab === 'الاعتمادات' ? 'الحسابات التي تنتظر موافقة المدير.' : viewingTrash ? 'حسابات في السلة. أصحابها لا يستطيعون تسجيل الدخول، ويمكن استعادتهم.' : approvedOnly ? 'الحسابات المعتمدة التي تستطيع الدخول.' : 'قائمة المستخدمين المسجلين وصلاحياتهم.'}</p>
                </div>
                <div className="table-actions">
                  <div className="search-box">
                    <Search />
                    <input aria-label="بحث في المستخدمين" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="بحث: الاسم، رقم الموظف، البريد، القسم..." />
                  </div>
                </div>
              </div>
              <div className="tabs">
                {activeTab === 'المستخدمون' && <button type="button" onClick={() => { setDepartment('المحذوفات'); setSelectedUserIds([]) }} className={department === 'المحذوفات' ? 'tab-active' : ''}>المحذوفات ({users.filter((person) => person.deleted_at).length})</button>}
                {dynamicDepartments.map((item) => (
                  <button key={item} onClick={() => { setDepartment(item); setSelectedUserIds([]) }} className={department === item ? 'tab-active' : ''}>{item}</button>
                ))}
              </div>
              {activeTab === 'المستخدمون' && selectedPeople.length > 0 && (
                <div className="user-bulk">
                  <b>المحدد: {selectedPeople.length}</b>
                  <div className="user-bulk-actions">
                    {viewingTrash && allowed('delete_users') && <button type="button" className="user-bulk-move" onClick={() => void restoreSelected()} disabled={bulkBusy}><RotateCcw size={15} /> استعادة المحدد</button>}
                    {viewingTrash && allowed('delete_users') && <button type="button" className="user-bulk-delete" onClick={() => setBulkDeleteOpen(true)}><Trash2 size={15} /> حذف نهائي</button>}
                    {!viewingTrash && allowed('users') && <button type="button" className="user-bulk-move" onClick={() => openMove(selectedPeople.map((person) => person.id))}><ArrowRightLeft size={15} /> نقل إلى قسم</button>}
                    {!viewingTrash && allowed('delete_users') && <button type="button" className="user-bulk-delete" onClick={() => setBulkDeleteOpen(true)}><Trash2 size={15} /> نقل إلى السلة</button>}
                  </div>
                </div>
              )}
              <div className="table-scroll">
                {loading ? (
                  <div className="skeleton-list" aria-label="جاري التحميل">{[0, 1, 2, 3].map((item) => <div key={item} className="skeleton-row" />)}</div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        {activeTab === 'المستخدمون' && (
                          <th className="user-select-col">
                            <input className="user-select" type="checkbox" aria-label="تحديد الحسابات الظاهرة" checked={allVisibleSelected} onChange={toggleVisibleUsers} disabled={!visibleIds.length} />
                          </th>
                        )}
                        <th>المستخدم</th>
                        <th>القسم</th>
                        <th>الدور</th>
                        <th>الحالة</th>
                        <th>الموافقة</th>
                        <th>الإجراء</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((person) => {
                        const isAct = person.is_approved
                        const roleName = roleLabel(person.role)
                        return (
                          <tr key={person.id} style={{ position: 'relative' }}>
                            {activeTab === 'المستخدمون' && (
                              <td className="user-select-col">
                                <input className="user-select" type="checkbox" aria-label={`تحديد ${person.full_name}`} checked={selectedUserIds.includes(person.id)} disabled={person.is_owner} title={person.is_owner ? 'لا يمكن تحديد حساب المالك' : 'تحديد الحساب'} onChange={() => toggleUser(person.id)} />
                              </td>
                            )}
                            <td>
                              <div className="person">
                                <div className="avatar violet">{person.full_name ? person.full_name.slice(0, 2) : 'م'}</div>
                                <div>
                                  <span className="person-name-line">
                                    <b>{person.full_name}</b>
                                    {isRecentUser(person.created_at) && <span className="user-new-badge">جديد</span>}
                                  </span>
                                  <small style={{ display: 'block', color: 'var(--text-muted)', fontWeight: 600 }}>رقم الموظف: <Ltr as="b" style={{ color: '#7c3aed', fontWeight: 800 }}>{person.employee_number || '—'}</Ltr></small>
                                  <Ltr as="small" style={{ color: 'var(--text-muted)' }}>{person.email}</Ltr>
                                </div>
                              </div>
                            </td>
                            <td>{departmentLabel(person.department)}</td>
                            <td>{roleName}{person.role === 'admin' && <small style={{ display: 'block', color: '#64748b', fontSize: '11px', lineHeight: 1.5 }}>{permissionSummary(person.is_owner ? null : (person.admin_permissions ?? []))}</small>}</td>
                            <td>{viewingTrash ? <span className="status pending"><i />في السلة</span> : <span className={`status ${isAct ? 'active' : 'pending'}`}><i />{isAct ? 'معتمد' : 'بانتظار الاعتماد'}</span>}</td>
                            <td>{viewingTrash ? <small style={{ color: 'var(--text-muted)' }}>{person.deleted_at ? formatTicketWhen(person.deleted_at) : '—'}</small> : <button aria-label="تبديل" className={`switch ${isAct ? 'on' : ''}`} onClick={() => toggleApproval(person.id, isAct)} disabled={!allowed('approvals')} style={{ opacity: allowed('approvals') ? 1 : 0.4 }}><span /></button>}</td>
                            <td data-user-menu style={{ position: 'relative' }}>
                              <button className="more-btn" onClick={() => setActiveDropdown(activeDropdown === person.id ? null : person.id)}><MoreHorizontal /></button>
                              {activeDropdown === person.id && (
                                <div style={{ position: 'absolute', left: '20px', top: '40px', background: 'var(--surface)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', zIndex: 50, padding: '4px', minWidth: '150px', display: 'flex', flexDirection: 'column', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
                                  {viewingTrash && allowed('delete_users') && <button onClick={() => void restoreUser(person.id)} style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 12px', background: 'transparent', border: 'none', color: 'var(--text)', cursor: 'pointer', fontSize: '13px', textAlign: 'right' }}>
                                    <RotateCcw size={14} /> استعادة الحساب
                                  </button>}
                                  {viewingTrash && allowed('delete_users') && <button onClick={() => { setPendingDelete(person); setActiveDropdown(null) }} style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 12px', background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '13px', textAlign: 'right' }}>
                                    <Trash2 size={14} /> حذف نهائي
                                  </button>}
                                  {!viewingTrash && allowed('users') && <button onClick={() => openEditModal(person)} style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 12px', background: 'transparent', border: 'none', color: 'var(--text)', cursor: 'pointer', fontSize: '13px', textAlign: 'right' }}>
                                    <Edit3 size={14} /> تعديل البيانات
                                  </button>}
                                  {!viewingTrash && allowed('users') && <button onClick={() => openMove([person.id])} style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 12px', background: 'transparent', border: 'none', color: 'var(--text)', cursor: 'pointer', fontSize: '13px', textAlign: 'right' }}>
                                    <ArrowRightLeft size={14} /> نقل إلى قسم
                                  </button>}
                                  {!viewingTrash && allowed('delete_users') && <button onClick={() => { setPendingDelete(person); setActiveDropdown(null) }} style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 12px', background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '13px', textAlign: 'right' }}>
                                    <Trash2 size={14} /> نقل إلى السلة
                                  </button>}
                                </div>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          </>)}

          {activeTab === 'البلاغات' && allowed('tickets') && (
            <section className="panel users-panel">
              <div className="users-header">
                <div>
                  <PanelHeader icon={<Ticket />} title="البلاغات" action="" />
                  <p>{ticketStatus === 'الكل' ? 'كل بلاغات الموظفين.' : `البلاغات المعروضة: ${ticketStatus}.`}</p>
                </div>
                <TicketSearch number={ticketNoQuery} onNumber={setTicketNoQuery} text={ticketQuery} onText={setTicketQuery} textLabel="بحث في البلاغات" textPlaceholder="ابحث في البلاغات..." />
              </div>
              <div className="tabs">
                {(['الكل', 'مفتوحة', 'متأخرة', 'قيد المعالجة', 'بانتظار الموظف', 'المنجزة والمغلقة', 'ملغاة'] as const).map((item) => (
                  <button key={item} type="button" onClick={() => setTicketStatus(item)} className={ticketStatus === item ? 'tab-active' : ''}>{item}{item === 'متأخرة' && delayedCount > 0 ? ` (${delayedCount})` : ''}</button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', flexWrap: 'wrap', margin: '0 0 12px', fontSize: '13px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--text-muted)', fontWeight: 700 }}>
                  من
                  <input aria-label="بداية فترة التصدير" type="date" value={exportFrom} max={exportTo || undefined} onChange={(event) => setExportFrom(event.target.value)} style={{ background: 'var(--field)', color: 'inherit', border: '1px solid var(--field-border)', borderRadius: '8px', padding: '6px 8px' }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--text-muted)', fontWeight: 700 }}>
                  إلى
                  <input aria-label="نهاية فترة التصدير" type="date" value={exportTo} min={exportFrom || undefined} onChange={(event) => setExportTo(event.target.value)} style={{ background: 'var(--field)', color: 'inherit', border: '1px solid var(--field-border)', borderRadius: '8px', padding: '6px 8px' }} />
                </label>
                <button type="button" className="secondary-btn" onClick={() => {
                  const start = exportDay(exportFrom)
                  const end = exportDay(exportTo)
                  let rows = tickets
                  let label = monthKey(new Date().toISOString())
                  if (exportFrom || exportTo) {
                    if (start === null || end === null) { setTicketActionMsg('اختر تاريخ البداية وتاريخ النهاية.'); return }
                    const from = Math.min(start, end)
                    const to = Math.max(start, end) + 86400000 - 1
                    rows = tickets.filter((ticket) => {
                      const opened = new Date(ticket.created_at || '').getTime()
                      return !Number.isNaN(opened) && opened >= from && opened <= to
                    })
                    label = `${exportFrom}-${exportTo}`
                  } else {
                    rows = tickets.filter((ticket) => monthKey(ticket.created_at) === label)
                  }
                  if (rows.length === 0) { setTicketActionMsg(`لا توجد بلاغات في ${label}.`); return }
                  setTicketActionMsg(`تم تصدير بلاغات ${label}، وعددها ${rows.length}.`)
                  downloadText(`sanad-tickets-${label}.csv`, ticketsToCsv(rows.map((ticket) => {
                    const requester = users.find((person) => person.id === ticket.user_id)
                    return {
                      ...ticket,
                      requester: requester?.full_name || '',
                      requesterNumber: requester?.employee_number || '',
                      technician: users.find((person) => person.id === ticket.assigned_to)?.full_name || '',
                      created_at: formatTicketWhen(ticket.created_at)
                    }
                  })))
                }}>تصدير CSV</button>
                {!exportFrom && !exportTo && <small style={{ color: '#94a3b8' }}>إذا لم تختر التاريخين فسيُصدَّر الشهر الحالي.</small>}
                {ticketActionMsg && !selectedTicket && <small style={{ color: '#64748b' }}>{ticketActionMsg}</small>}
              </div>
              {loading ? (
                <div className="skeleton-list" aria-label="جاري التحميل">{[0, 1, 2, 3].map((item) => <div key={item} className="skeleton-row" />)}</div>
              ) : filteredTickets.length === 0 ? (
                <div className="empty-state">{ticketQuery.trim() || ticketNoQuery.trim() ? 'لا توجد بلاغات مطابقة للبحث.' : 'لا توجد بلاغات مسجلة حالياً.'}</div>
              ) : (
                <div className="tech-queue-wrap">
                  <table className="tech-queue">
                    <colgroup>
                      <col className="tech-queue-col-no" />
                      <col className="tech-queue-col-problem" />
                      <col className="tech-queue-col-requester" />
                      <col className="tech-queue-col-status" />
                      <col className="tech-queue-col-priority" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>رقم البلاغ</th>
                        <th>المشكلة</th>
                        <th>مقدّم البلاغ</th>
                        <th>الحالة</th>
                        <th>الأهمية</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTickets.map((ticket) => {
                        const requester = users.find((person) => person.id === ticket.user_id)
                        const late = isDelayed(ticket)
                        const dept = departmentLabel(ticket.affected_department || requester?.department)
                        const deptLabel = dept && dept !== 'غير محدد' ? dept : ''
                        return (
                          <tr key={ticket.id} className={late ? 'tech-queue-row--late' : undefined} onClick={() => openAdminTicket(ticket)}>
                            <td className="tech-queue-no-cell"><span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(ticket.ticket_number)}</span></td>
                            <td className="tech-queue-problem-cell">
                              <p className="tech-queue-problem" dir="rtl">{ticket.title}</p>
                              {(ticket.is_outage || ticket.is_private || late) && (
                                <span className="tech-queue-tags">
                                  {ticket.is_outage && <span className="tech-queue-tag tech-queue-tag--outage">بلاغ قسم</span>}
                                  {ticket.is_private && <span className="tech-queue-tag">خاص</span>}
                                  {late && <span className="tech-queue-tag tech-queue-tag--late">متأخر</span>}
                                </span>
                              )}
                            </td>
                            <td className="tech-queue-requester-cell">
                              <div className="tech-queue-requester">
                                <span className="tech-queue-requester-line">
                                  <b>{requester?.full_name || 'غير معروف'}</b>
                                  {deptLabel ? <span className="tech-queue-requester-dept">{deptLabel}</span> : null}
                                </span>
                                {requester?.employee_number ? <Ltr as="span" className="tech-queue-requester-no">{requester.employee_number}</Ltr> : null}
                              </div>
                            </td>
                            <td className="tech-queue-pill-cell"><StatusBadge status={ticket.status} reopenReason={ticket.reopen_reason} /></td>
                            <td className="tech-queue-pill-cell"><PriorityBadge priority={ticket.priority} /></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      </section>

      {selectedTicket && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedTicket(null) }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '640px', maxHeight: '85vh', overflowY: 'auto', color: 'var(--text)' }}>
            <div className="modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div>
                <span className="ticket-no" style={{ ...ticketNoStyle, marginBottom: '4px' }}>{formatTicketNo(selectedTicket.ticket_number)}</span>
                <h3 style={{ margin: '4px 0 0', fontSize: '18px' }}>{selectedTicket.title}</h3>
              </div>
              <button onClick={() => setSelectedTicket(null)} aria-label="إغلاق" title="إغلاق" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '1rem', fontSize: '13px', alignItems: 'center' }}>
              <StatusBadge status={selectedTicket.status} reopenReason={selectedTicket.reopen_reason} />
              <span style={{ background: 'var(--field)', padding: '6px 12px', borderRadius: '8px' }}><b>مقدّم البلاغ:</b> {users.find((person) => person.id === selectedTicket.user_id)?.full_name || 'غير معروف'}{users.find((person) => person.id === selectedTicket.user_id)?.employee_number ? <> · رقم الموظف: <Ltr as="b">{users.find((person) => person.id === selectedTicket.user_id)?.employee_number}</Ltr></> : null}</span>
              <span style={{ background: 'var(--field)', padding: '6px 12px', borderRadius: '8px' }}><b>الفني:</b> {selectedTicket.assigneeName || users.find((person) => person.id === selectedTicket.assigned_to)?.full_name || 'بانتظار فني'}</span>
              {asRating(selectedTicket.rating) !== null && <span style={{ background: 'var(--field)', padding: '6px 12px', borderRadius: '8px' }}><b>التقييم:</b> {asRating(selectedTicket.rating)}/5</span>}
            </div>
            {ticketActionMsg && <p style={{ fontSize: '13px', margin: '0 0 10px', color: ticketActionMsg.startsWith('تم') ? '#10b981' : '#ef4444' }}>{ticketActionMsg}</p>}
            <TicketTools
              ticket={{ ...selectedTicket, created_at: selectedTicket.created_at || '' }}
              problemText={selectedTicket.title}
              actor="admin"
              userId=""
              technicians={users.filter((person) => isTechnicianRole(person.role)).map((person) => ({
                id: person.id,
                name: person.full_name,
                availability: person.availability,
                openCount: tickets.filter((item) => item.assigned_to === person.id && isActive(item.status)).length
              }))}
              events={ticketEvents}
              notes={ticketNotes}
              busy={ticketActionBusy}
              onOutageChanged={async () => { if (selectedTicket) await openAdminTicket(selectedTicket) }}
              onRun={async (action, payload) => {
                setTicketActionBusy(true)
                const result = action === 'admin_close'
                  ? await adminCloseTicket(supabase, selectedTicket.id, selectedTicket, {
                      closeReason: payload?.close_reason,
                      draftResolution: payload?.resolution,
                    })
                  : action === 'status'
                    ? await staffTicketAction(supabase, selectedTicket.id, adminName, action, payload)
                    : await ticketAction(supabase, selectedTicket.id, action, payload)
                setTicketActionBusy(false)
                if (result.error) { setTicketActionMsg(result.error); return }
                await fetchAllData(true)
                const fresh = await supabase.from('tickets').select('*').eq('id', selectedTicket.id).maybeSingle()
                if (fresh.data) {
                  const meta = readTicketMeta(fresh.data.title)
                  await openAdminTicket({ ...(fresh.data as TicketData), title: visibleProblem(meta.problem), assigned_to: fresh.data.assigned_technician || null })
                }
                setTicketActionMsg(
                  action === 'assign'
                    ? 'تم تعيين الفني.'
                    : action === 'note'
                      ? 'تم حفظ الملاحظة.'
                      : action === 'admin_close'
                        ? 'تم إغلاق البلاغ.'
                        : action === 'reopen'
                          ? 'تم فتح البلاغ، وعاد إلى قائمة الانتظار.'
                          : 'تم حفظ الإجراء.'
                )
              }}
            />
            <h4 style={{ fontSize: '14px', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '6px' }}><MessageSquare size={16} /> المحادثة</h4>
            <TicketConversation requester={users.find((person) => person.id === selectedTicket.user_id)?.full_name || 'غير معروف'} problem={selectedTicket.title} messages={ticketThread} />
            {ticketReplyError && <p style={{ color: '#ef4444', fontSize: '12px' }}>{ticketReplyError}</p>}
            {selectedTicket.status === 'مغلقة' || selectedTicket.status === 'ملغاة' ? (
              <p style={{ fontSize: '12px', color: '#94a3b8', margin: 0 }}>البلاغ {ticketStatusPresentation(selectedTicket.status, selectedTicket.reopen_reason)}، ولا يمكن إضافة ردود عليه.</p>
            ) : (
              <form onSubmit={handleAdminReply} style={{ display: 'flex', gap: '8px' }}>
                <input aria-label="الرد" value={ticketReply} onChange={(event) => setTicketReply(event.target.value)} placeholder="اكتب رداً يظهر للموظف والفني..." style={{ flex: 1, background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '10px', padding: '10px 12px', color: 'var(--text)', outline: 'none' }} />
                <button type="submit" className="primary-btn" style={{ padding: '0 14px' }}><Send size={16} style={{ transform: 'rotate(180deg)' }} /></button>
              </form>
            )}
            <TicketHistory events={ticketEvents} />
            <div style={{ marginTop: '1rem' }}><TicketFiles ticketId={selectedTicket.id} canUpload={selectedTicket.status !== 'ملغاة'} /></div>
          </div>
        </div>
      )}

      {/* النوافذ المنبثقة */}
      {showHelpModal && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHelpModal(false) }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="help-sheet" style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', padding: '1.5rem', width: '100%', maxWidth: '560px', boxShadow: '0 25px 50px rgba(0,0,0,0.5)', color: 'var(--text)' }}>
            <div className="modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}><Info size={20} color="#8b5cf6" /> حول النظام</h3>
              <button onClick={() => setShowHelpModal(false)} aria-label="إغلاق" title="إغلاق" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            <p style={{ color: 'var(--text)', fontSize: '14px', fontWeight: 700, lineHeight: '1.6', margin: '0 0 1rem' }}>إدارة البلاغات والمستخدمين في سند.</p>
            <div style={{ marginBottom: '1.5rem' }}><StatusLegend /></div>
            <button onClick={() => setShowHelpModal(false)} style={{ width: '100%', background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px', fontWeight: '600', cursor: 'pointer' }}>إغلاق</button>
          </div>
        </div>
      )}

      {deleteDepartmentName && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteDepartmentName('') }} style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px' }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '1.5rem', width: '100%', maxWidth: '420px', color: 'var(--text)' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 'bold', margin: '0 0 8px' }}>حذف القسم</h3>
            {users.filter((person) => departmentLabel(person.department) === deleteDepartmentName).length > 0 ? (
              <>
                <p style={{ margin: '0 0 16px', lineHeight: 1.7 }}>لا يمكن حذف قسم {deleteDepartmentName}. مرتبط بـ {users.filter((person) => departmentLabel(person.department) === deleteDepartmentName).length} حساب. انقل أصحابها إلى قسم آخر أولاً.</p>
                <button type="button" onClick={() => setDeleteDepartmentName('')} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 16px', fontWeight: 700, cursor: 'pointer' }}>حسناً</button>
              </>
            ) : (
              <>
                <p style={{ margin: '0 0 16px', lineHeight: 1.7 }}>سيتم حذف قسم {deleteDepartmentName}، ولن يظهر في قائمة الأقسام. هل تريد الحذف؟</p>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setDeleteDepartmentName('')} style={{ background: 'transparent', color: 'inherit', border: '1px solid var(--border)', borderRadius: '8px', padding: '10px 16px', cursor: 'pointer' }}>لا</button>
                  <button type="button" onClick={() => { const name = deleteDepartmentName; setDeleteDepartmentName(''); removeDepartment(name) }} style={{ background: '#ef4444', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 16px', fontWeight: 700, cursor: 'pointer' }}>نعم</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showImportModal && allowed('users') && (
        <ImportUsersModal
          departments={departmentList}
          authFetch={authFetch}
          onClose={() => setShowImportModal(false)}
          onDone={(message, tone) => { showToast(message, tone); fetchAllData() }}
        />
      )}

      {showAddModal && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !adding) { resetGrant(); setShowAddModal(false) } }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px' }}>
          <div style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: grantTarget === 'add' ? '520px' : '450px', maxHeight: '90vh', overflow: 'auto', color: 'var(--text)' }}>
            {grantTarget === 'add' ? (
              <AdminOwnerGate
                dark={dark}
                title="تحقق لإضافة مدير نظام"
                username={ownerUsername}
                password={ownerPassword}
                verified={ownerVerified}
                checking={ownerChecking}
                saving={adding}
                error={ownerVerified ? modalError : ownerError}
                permissions={pickedPermissions}
                submitLabel={adding ? 'جاري الحفظ...' : 'إنشاء مدير النظام'}
                onUsername={(value) => { setOwnerUsername(value); setOwnerVerified(false) }}
                onPassword={(value) => { setOwnerPassword(value); setOwnerVerified(false) }}
                onVerify={verifyOwnerAccount}
                onToggle={togglePermission}
                onAll={() => setPickedPermissions(ADMIN_PERMISSIONS.map((item) => item.key))}
                onSubmit={() => handleAddUser()}
                onBack={() => { setGrantTarget(null); setModalError('') }}
                onClose={() => { resetGrant(); setShowAddModal(false) }}
              />
            ) : (
            <>
            <div className="modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 'bold' }}>إضافة مستخدم جديد</h3>
              <button onClick={() => { resetGrant(); setShowAddModal(false) }} aria-label="إغلاق" title="إغلاق" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            {modalError && <div style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '10px', borderRadius: '8px', fontSize: '13px', marginBottom: '1rem', textAlign: 'center' }}>{modalError}</div>}
            <form onSubmit={handleAddUser} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label htmlFor="add-name" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>الاسم الكامل</label>
                <input id="add-name" type="text" required value={newFullName} onChange={(e) => setNewFullName(e.target.value)} style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }} />
              </div>
              <div>
                <label htmlFor="add-username" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>البريد</label>
                <div dir="ltr" style={{ display: 'flex', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', overflow: 'hidden' }}>
                  <input id="add-username" type="text" required value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="name" style={{ flex: 1, background: 'transparent', border: 'none', padding: '10px', color: 'var(--text)', outline: 'none', direction: 'ltr', textAlign: 'left' }} dir="ltr" />
                  <span style={{ padding: '0 12px', color: '#8b5cf6', fontSize: '13px', display: 'flex', alignItems: 'center', background: 'rgba(139, 92, 246, 0.1)', direction: 'ltr' }}>{COMPANY_DOMAIN}</span>
                </div>
                <small style={{ color: '#94a3b8', fontSize: '11px', marginTop: '4px', display: 'block' }}>البريد لا يتكرر. يظهر بالشكل: الاسم ثم {COMPANY_DOMAIN}</small>
              </div>
              <div>
                <label htmlFor="add-number" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>رقم الموظف</label>
                <input id="add-number" inputMode="numeric" required value={newEmployeeNumber} onChange={(e) => setNewEmployeeNumber(e.target.value)} placeholder="4452" style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none', direction: 'ltr', textAlign: 'left' }} dir="ltr" />
                <small style={{ color: '#94a3b8', fontSize: '11px', marginTop: '4px', display: 'block' }}>{EMPLOYEE_NUMBER_HINT}</small>
              </div>
              <div>
                <label htmlFor="add-password" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>كلمة المرور الأولية (مؤقتة)</label>
                <input id="add-password" type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="أدخل كلمة مرور أولية" style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }} dir="ltr" />
                <small style={{ color: '#94a3b8', fontSize: '11px', marginTop: '4px', display: 'block' }}>يغيّرها المستخدم عند أول دخول.</small>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>القسم والدور (الصلاحية)</label>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <select aria-label="القسم" value={isTechnicianRole(newRole) ? TECH_DEPARTMENT : newDepartment} disabled={isTechnicianRole(newRole)} onChange={(e) => setNewDepartment(e.target.value)} style={{ flex: 1, background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }}>
                    {(isTechnicianRole(newRole) ? [TECH_DEPARTMENT] : availableDepartmentsForAdd).map(dept => <option key={dept} value={dept}>{dept}</option>)}
                  </select>
                  <select aria-label="الدور" value={newRole} onChange={(e) => { const role = e.target.value; setNewRole(role); if (isTechnicianRole(role)) setNewDepartment(TECH_DEPARTMENT) }} style={{ flex: 1, background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }}>
                    <option value="user">موظف</option>
                    <option value="department_head">رئيس قسم</option>
                    <option value="technician">فني دعم</option>
                    <option value="admin">مدير نظام</option>
                  </select>
                </div>
                <small style={{ color: newRole === 'department_head' && existingDepartmentHead(users, isTechnicianRole(newRole) ? TECH_DEPARTMENT : newDepartment) ? '#ef4444' : '#94a3b8', fontSize: '11px', marginTop: '6px', display: 'block' }}>{newRole === 'admin' ? 'يتطلب تحقق عمار ثم اختيار الصلاحيات.' : isTechnicianRole(newRole) ? 'الفني يتبع قسم الدعم التقني.' : (existingDepartmentHead(users, newDepartment) ? headTakenMessage(existingDepartmentHead(users, newDepartment) as UserProfile, newDepartment) : 'رئيس القسم يتابع بلاغات قسمه. القسم الواحد له رئيس واحد.')}</small>
              </div>
              <div className="modal-foot"><button type="submit" disabled={adding} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '12px', fontWeight: 700, cursor: 'pointer' }}>{newRole === 'admin' ? 'متابعة للتحقق' : (adding ? 'جاري الحفظ...' : 'حفظ وإضافة الحساب')}</button></div>
            </form>
            </>
            )}
          </div>
        </div>
      )}

      {showEditModal && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !editing) { resetGrant(); setShowEditModal(false) } }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px' }}>
          <div style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: grantTarget === 'edit' ? '520px' : '450px', maxHeight: '90vh', overflow: 'auto', color: 'var(--text)' }}>
            {grantTarget === 'edit' ? (
              <AdminOwnerGate
                dark={dark}
                title="تحقق لتعديل صلاحية مدير نظام"
                username={ownerUsername}
                password={ownerPassword}
                verified={ownerVerified}
                checking={ownerChecking}
                saving={editing}
                error={ownerVerified ? editError : ownerError}
                permissions={pickedPermissions}
                submitLabel={editing ? 'جاري الحفظ...' : 'حفظ مدير النظام'}
                onUsername={(value) => { setOwnerUsername(value); setOwnerVerified(false) }}
                onPassword={(value) => { setOwnerPassword(value); setOwnerVerified(false) }}
                onVerify={verifyOwnerAccount}
                onToggle={togglePermission}
                onAll={() => setPickedPermissions(ADMIN_PERMISSIONS.map((item) => item.key))}
                onSubmit={() => handleUpdateUser()}
                onBack={() => { setGrantTarget(null); setEditError('') }}
                onClose={() => { resetGrant(); setShowEditModal(false) }}
              />
            ) : (
            <>
            <div className="modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 'bold' }}>تعديل بيانات المستخدم</h3>
              <button onClick={() => { resetGrant(); setShowEditModal(false) }} aria-label="إغلاق" title="إغلاق" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            {editError && <div style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '10px', borderRadius: '8px', fontSize: '13px', marginBottom: '1rem', textAlign: 'center' }}>{editError}</div>}
            <form onSubmit={handleUpdateUser} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label htmlFor="edit-name" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>الاسم الكامل</label>
                <input id="edit-name" type="text" required value={editFullName} onChange={(e) => setEditFullName(e.target.value)} style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }} />
              </div>
              <div>
                <label htmlFor="edit-email" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>البريد</label>
                <input id="edit-email" type="text" value={editEmail} readOnly dir="ltr" style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: '#64748b', outline: 'none', direction: 'ltr', textAlign: 'left' }} />
              </div>
              <div>
                <label htmlFor="edit-number" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>رقم الموظف</label>
                <input id="edit-number" inputMode="numeric" required value={editEmployeeNumber} onChange={(e) => setEditEmployeeNumber(e.target.value)} placeholder="4452" dir="ltr" style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none', direction: 'ltr', textAlign: 'left' }} />
                <small style={{ color: '#94a3b8', fontSize: '11px', marginTop: '4px', display: 'block' }}>{EMPLOYEE_NUMBER_HINT}</small>
              </div>
              {allowed('reset_password') && <div>
                <label htmlFor="edit-password" style={{ display: 'block', fontSize: '13px', marginBottom: '6px', color: '#8b5cf6' }}><Lock size={14} style={{ display: 'inline', marginLeft: '6px' }} /> إعادة تعيين كلمة المرور</label>
                <input id="edit-password" type="password" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} placeholder="اتركها فارغة للإبقاء على كلمة الدخول الحالية" style={{ width: '100%', background: 'var(--field)', border: '1px solid var(--field-border)', borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }} dir="ltr" />
              </div>}
              <div>
                <label htmlFor="edit-department" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>القسم</label>
                <select id="edit-department" value={isTechnicianRole(editRole) ? TECH_DEPARTMENT : editDepartment} disabled={isTechnicianRole(editRole)} onChange={(e) => setEditDepartment(e.target.value)} style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }}>
                  {(isTechnicianRole(editRole) ? [TECH_DEPARTMENT] : editDepartmentOptions).map((dept) => <option key={dept} value={dept}>{dept}</option>)}
                </select>
                {isTechnicianRole(editRole) && <small style={{ color: '#94a3b8', fontSize: '11px', marginTop: '6px', display: 'block' }}>فني الدعم يتبع قسم الدعم التقني فقط.</small>}
              </div>
              <div>
                <label htmlFor="edit-role" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>الصلاحية (الدور)</label>
                <select id="edit-role" value={editRole} onChange={(e) => { const role = e.target.value; setEditRole(role); if (isTechnicianRole(role)) setEditDepartment(TECH_DEPARTMENT) }} style={{ width: '100%', background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none' }}>
                  <option value="user">موظف</option>
                  <option value="department_head">رئيس قسم</option>
                  <option value="technician">فني دعم</option>
                  <option value="admin">مدير نظام</option>
                </select>
                {editRole === 'department_head' && existingDepartmentHead(users, isTechnicianRole(editRole) ? TECH_DEPARTMENT : editDepartment, editUserId) && (
                  <small style={{ color: '#ef4444', fontSize: '11px', marginTop: '6px', display: 'block' }}>{headTakenMessage(existingDepartmentHead(users, isTechnicianRole(editRole) ? TECH_DEPARTMENT : editDepartment, editUserId) as UserProfile, editDepartment)}</small>
                )}
              </div>
              {editRole === 'admin' && editOriginalRole !== 'admin' && <small style={{ color: '#94a3b8', fontSize: '11px', display: 'block' }}>يتطلب تحقق عمار ثم اختيار الصلاحيات.</small>}
              <div className="modal-foot"><button type="submit" disabled={editing} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '12px', fontWeight: 700, cursor: 'pointer' }}>{editRole === 'admin' && editOriginalRole !== 'admin' ? 'متابعة للتحقق' : (editing ? 'جاري الحفظ...' : 'تحديث البيانات')}</button></div>
            </form>
            {editUserId && <div style={{ marginTop: '1rem' }}><AccountLog supabase={supabase} userId={editUserId} /></div>}
            </>
            )}
          </div>
        </div>
      )}
      {bulkDeleteOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !bulkBusy) setBulkDeleteOpen(false) }} style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '1.5rem', width: '100%', maxWidth: '440px', color: 'var(--text)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '17px', display: 'flex', alignItems: 'center', gap: '8px' }}><Trash2 size={18} color="#ef4444" /> {viewingTrash ? 'حذف نهائي' : 'نقل إلى السلة'}</h3>
            <p style={{ margin: '0 0 12px', fontSize: '14px', lineHeight: 1.8, color: '#64748b' }}>{viewingTrash ? `سيتم حذف ${selectedPeople.filter((person) => person.id !== adminId).length} حساب نهائياً من السلة. لا يمكن التراجع.` : `سيتم نقل ${selectedPeople.filter((person) => person.id !== adminId).length} حساب إلى المحذوفات، ولن يتمكن أصحابها من تسجيل الدخول. يمكن استعادتهم لاحقاً.`}</p>
            <ul style={{ margin: '0 0 1.25rem', padding: '0 1.1rem 0 0', fontSize: '13px', lineHeight: 1.7, maxHeight: '160px', overflow: 'auto' }}>
              {selectedPeople.filter((person) => person.id !== adminId).slice(0, 8).map((person) => <li key={person.id}>{person.full_name}</li>)}
              {selectedPeople.filter((person) => person.id !== adminId).length > 8 && <li>وغيرها {selectedPeople.filter((person) => person.id !== adminId).length - 8}</li>}
            </ul>
            {selectedPeople.some((person) => person.id === adminId) && <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#b45309' }}>حسابك الحالي لن يُحذف.</p>}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" disabled={bulkBusy} onClick={() => setBulkDeleteOpen(false)} style={{ background: 'transparent', color: 'inherit', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '9px 16px', cursor: 'pointer' }}>لا</button>
              <button type="button" disabled={bulkBusy || !selectedPeople.some((person) => person.id !== adminId)} onClick={() => void deleteSelected()} style={{ background: '#ef4444', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, cursor: 'pointer', opacity: bulkBusy ? 0.6 : 1 }}>{bulkBusy ? 'جاري الحذف...' : 'نعم'}</button>
            </div>
          </div>
        </div>
      )}
      {movePeople.length > 0 && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !bulkBusy) { setMoveIds([]); setMoveDepartment('') } }} style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '1.5rem', width: '100%', maxWidth: '440px', color: 'var(--text)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '17px', display: 'flex', alignItems: 'center', gap: '8px' }}><ArrowRightLeft size={18} color="#7c3aed" /> نقل إلى قسم</h3>
            <p style={{ margin: '0 0 12px', fontSize: '14px', lineHeight: 1.8, color: '#64748b' }}>{movePeople.length === 1 ? `نقل «${movePeople[0].full_name}» إلى قسم آخر.` : `نقل ${movePeople.length} حسابات إلى قسم واحد.`}</p>
            <label htmlFor="move-department" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>القسم الجديد</label>
            <select id="move-department" value={moveDepartment} onChange={(event) => setMoveDepartment(event.target.value)} style={{ width: '100%', background: 'var(--field)', border: '1px solid var(--field-border)', borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none', marginBottom: '12px' }}>
              <option value="">اختر القسم</option>
              {moveChoices.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            {moveDepartment && movePeople.some((person) => 'error' in storedDepartment(person.role, moveDepartment)) && (
              <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#b45309' }}>فني الدعم يبقى في قسم الدعم التقني، ولن يُنقل إلى قسم آخر.</p>
            )}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" disabled={bulkBusy} onClick={() => { setMoveIds([]); setMoveDepartment('') }} style={{ background: 'transparent', color: 'inherit', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '9px 16px', cursor: 'pointer' }}>لا</button>
              <button type="button" disabled={bulkBusy || !moveDepartment || movePeople.every((person) => 'error' in storedDepartment(person.role, moveDepartment))} onClick={() => void moveSelected()} style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, cursor: 'pointer', opacity: bulkBusy ? 0.6 : 1 }}>{bulkBusy ? 'جاري النقل...' : 'نعم'}</button>
            </div>
          </div>
        </div>
      )}
      {pendingDelete && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setPendingDelete(null) }} style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
          <div style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', padding: '1.5rem', width: '100%', maxWidth: '400px', color: 'var(--text)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '17px', display: 'flex', alignItems: 'center', gap: '8px' }}><Trash2 size={18} color="#ef4444" /> {viewingTrash ? 'حذف نهائي' : 'نقل إلى السلة'}</h3>
            <p style={{ margin: '0 0 1.25rem', fontSize: '14px', lineHeight: 1.8, color: '#64748b' }}>{viewingTrash ? `سيُحذف حساب «${pendingDelete.full_name}» نهائياً من السلة. لا يمكن التراجع.` : `سيُنقل حساب «${pendingDelete.full_name}» إلى المحذوفات، ولن يتمكن صاحبه من تسجيل الدخول. يمكنك استعادته من تبويب المحذوفات.`}</p>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" disabled={deleting} onClick={() => setPendingDelete(null)} style={{ background: 'transparent', color: 'inherit', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '9px 16px', cursor: 'pointer' }}>إلغاء</button>
              <button type="button" disabled={deleting} onClick={() => deleteUser(pendingDelete.id, viewingTrash)} style={{ background: '#ef4444', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, cursor: 'pointer', opacity: deleting ? 0.6 : 1 }}>{deleting ? 'جاري التنفيذ...' : (viewingTrash ? 'حذف نهائياً' : 'نقل إلى السلة')}</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div role="status" className={`toast ${toast.tone === 'error' ? 'toast-error' : 'toast-ok'}`} onClick={() => setToast(null)}>{toast.text}</div>}
    </main>
  )
}

function Nav({ icon, label, active, badge, onClick }: { icon: React.ReactNode; label: string; active: boolean; badge?: string; onClick: () => void }) {
  return <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}>{icon}<span>{label}</span>{badge && <em>{badge}</em>}</button>
}
function PanelHeader({ icon, title, action }: { icon: React.ReactNode; title: string; action?: string }) {
  return <div className="panel-header"><div className="panel-title"><span>{icon}</span><h2>{title}</h2></div>{action && <button className="panel-action">{action}<ChevronDown /></button>}</div>
}
function Stat({ icon, label, value, sub, onClick }: { icon: React.ReactNode; label: string; value: string; sub: string; onClick: () => void }) {
  return <button type="button" className="stat-card" onClick={onClick} aria-label={`${label}: ${value}. ${sub}`}><div className="stat-icon">{icon}</div><span className="stat-delta up">{sub}</span><small>{label}</small><strong>{value}</strong></button>
}

function ProgressBar({ label, count, total, color }: { label: string, count: number, total: number, color: string }) {
  const width = total > 0 ? Math.round((count / total) * 100) : 0
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}><span>{label}</span><b>العدد: {count}</b></div>
      <div style={{ width: '100%', height: '8px', background: 'rgba(139, 92, 246, 0.1)', borderRadius: '4px', overflow: 'hidden' }}>
        <div style={{ width: `${width}%`, height: '100%', background: color, borderRadius: '4px' }}></div>
      </div>
    </div>
  )
}
function ToggleOption({ label, desc, checked, onChange, dark }: { label: string, desc: string, checked: boolean, onChange: () => void, dark: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--field)', padding: '16px', borderRadius: '12px', border: `1px solid ${'var(--border)'}` }}>
      <div>
        <strong style={{ display: 'block', fontSize: '14px', marginBottom: '4px', color: 'var(--text)' }}>{label}</strong>
        <p style={{ color: '#94a3b8', fontSize: '12px', margin: 0 }}>{desc}</p>
      </div>
      <div onClick={onChange} style={{ width: '44px', height: '24px', background: checked ? '#8b5cf6' : '#475569', borderRadius: '12px', position: 'relative', cursor: 'pointer', transition: '0.3s' }}>
        <div style={{ width: '18px', height: '18px', background: '#fff', borderRadius: '50%', position: 'absolute', top: '3px', right: checked ? '3px' : '23px', transition: '0.3s' }}></div>
      </div>
    </div>
  )
}
