'use client'

import { useEffect, useMemo, useState, useRef } from 'react'
import { Ticket, PlusCircle, LogOut, Moon, Sun, Bell, X, MessageSquare, Star, Bot, Printer, Wifi, UserRound, Monitor, AppWindow, CircleDot } from 'lucide-react'
import { NoticeList, noticeBellCount } from '@/components/notice-menu'
import { SanadMark } from '@/components/sanad-mark'
import { TicketFiles } from '@/components/ticket-files'
import { TicketHistory, TicketTools } from '@/components/ticket-tools'
import { PriorityBadge, StatusBadge } from '@/components/status-badge'
import { TicketConversation } from '@/components/ticket-conversation'
import { AiAssistant } from '@/components/ai-assistant'
import { TicketSearch } from '@/components/ticket-search'
import { departmentLabel, formatTicketNo, greetingStyle, normalizeDigits, packSitePlace, ticketNoStyle, ticketNumberMatches, ticketStatusPresentation } from '@/lib/display'
import type { TicketNoteRow } from '@/lib/internal-note'
import { useGreeting } from '@/lib/use-greeting'
import { rememberNotices, unseenNotices } from '@/lib/seen-notices'
import { loadTicketThread, readTicketMeta, sendTicketReply, subscribeTicketChanges, visibleProblem } from '@/lib/ticket-thread'
import { loadTicketEvents } from '@/lib/ticket-events'
import { DesktopNotifyStatus, notifyDesktop, useNotifyPermission } from '@/lib/desktop-notify'
import { useTheme } from '@/lib/theme'
import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'
import { criticalOutageTicket, yesCountsByTicket } from '@/lib/outage-confirm'
import { FAULT_TYPES, ACTIVE_STATUSES, closeStale, isActive, quickTips, sortTickets, suggestFault, suggestPriority, ticketAction, withinDays } from '@/lib/workflow'
import { browserSupabase } from '@/lib/supabase-browser'
import { Ltr } from '@/lib/bidi'

const supabase = browserSupabase()

interface TicketItem {
  id: string
  title: string
  department: string
  status: string
  ai_resolved: boolean
  created_at: string
  ticket_number?: number | null
  user_id?: string
  rating?: number
  assigned_to?: string | null
  assigneeName?: string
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

type EmpNoticeKind = 'wait' | 'done' | 'reply' | 'opened' | 'outage' | 'open' | 'rating' | 'info'

interface NotificationItem {
  id: string
  message: string
  created_at: string
  read: boolean
  ticketId?: string
  kind: EmpNoticeKind
}

function ticketIdFromNoticeId(id: string) {
  const match = id.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/)
  return match?.[1]
}

function empNoticeKindLabel(kind: EmpNoticeKind) {
  if (kind === 'wait') return 'بانتظار ردك'
  if (kind === 'done') return 'إنجاز'
  if (kind === 'reply') return 'رد فني'
  if (kind === 'opened') return 'بلاغ جديد'
  if (kind === 'outage') return 'تعطل'
  if (kind === 'open') return 'متابعة'
  if (kind === 'rating') return 'تقييم'
  return 'تنبيه'
}

export default function EmployeePage() {
  const { dark, toggle } = useTheme()
  const [entered, setEntered] = useState(false)
  const [loading, setLoading] = useState(true)
  const [userEmail, setUserEmail] = useState('')
  const [userName, setUserName] = useState('موظف النظام')
  const [employeeNumber, setEmployeeNumber] = useState('')
  const [isHead, setIsHead] = useState(false)
  const [headDepartment, setHeadDepartment] = useState('')
  const [outageYes, setOutageYes] = useState<Map<string, number>>(new Map())
  const isHeadRef = useRef(false)
  const headDeptRef = useRef('')
  const ownerDepartments = useRef<Record<string, string>>({})
  const userNameRef = useRef('موظف النظام')
  const greeting = useGreeting()
  const [userId, setUserId] = useState('')
  const openTicketId = useRef('')
  const seenStatuses = useRef<Map<string, string> | null>(null)
  const { permission: notifyPermission, request: requestNotify } = useNotifyPermission()
  const [tickets, setTickets] = useState<TicketItem[]>([])
  const [ticketQuery, setTicketQuery] = useState('')
  const [ticketNoQuery, setTicketNoQuery] = useState('')
  const [listFilter, setListFilter] = useState<'الكل' | 'لم تُغلق' | 'مغلقة'>('الكل')
  const [headStatusFilter, setHeadStatusFilter] = useState<'الكل' | 'مفتوحة' | 'قيد المعالجة' | 'بانتظار الموظف' | 'عاجلة'>('الكل')
  const [portalView, setPortalView] = useState<'اسأل سند' | 'البلاغات' | 'بلاغات الموظفين'>('البلاغات')
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [noticeUnread, setNoticeUnread] = useState(false)
  const noticeAcked = useRef(new Set<string>())
  const seenReplyIds = useRef<Set<string> | null>(null)
  const [showNotifMenu, setShowNotifMenu] = useState(false)
  const notifMenuRef = useRef<HTMLDivElement>(null)
  useDismissOnOutside(showNotifMenu, notifMenuRef, () => setShowNotifMenu(false))
  
  // شريط الإشعارات المتحرك العلوي
  const [liveBanner, setLiveBanner] = useState<string | null>(null)
  useEffect(() => {
    if (!liveBanner) return
    const timer = window.setTimeout(() => setLiveBanner(null), 30000)
    return () => window.clearTimeout(timer)
  }, [liveBanner])

  // نافذة تفاصيل التذكرة والمراسلة
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelectedTicket(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [ticketReplies, setTicketReplies] = useState<{ sender: string; text: string; time: string }[]>([])
  const [replyText, setReplyText] = useState('')
  const [replyError, setReplyError] = useState('')
  const [ratingMsg, setRatingMsg] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  // إنشاء تذكرة جديدة
  const [showNewModal, setShowNewModal] = useState(false)
  const [ticketFiles, setTicketFiles] = useState<File[]>([])
  const [title, setTitle] = useState('')
  const [autoAssign, setAutoAssign] = useState(true)
  const [alertsOn, setAlertsOn] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [faqs, setFaqs] = useState<Array<{ id: string; title: string; body: string }>>([])
  const [outageMode, setOutageMode] = useState(false)
  const [priority, setPriority] = useState<'عادي' | 'عاجل'>('عادي')
  const [priorityReason, setPriorityReason] = useState('')
  const [faultType, setFaultType] = useState<(typeof FAULT_TYPES)[number]>('أخرى')
  const [faultTouched, setFaultTouched] = useState(false)
  const [sitePlace, setSitePlace] = useState('')
  const [siteBuilding, setSiteBuilding] = useState('')
  const [siteFloor, setSiteFloor] = useState('')
  const [deviceNumber, setDeviceNumber] = useState('')
  const [ratingReason, setRatingReason] = useState('')
  const [pickedRating, setPickedRating] = useState(0)
  const [hoverRating, setHoverRating] = useState(0)
  const [confirmRating, setConfirmRating] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [waitAsks, setWaitAsks] = useState<Record<string, string>>({})
  const [events, setEvents] = useState<Array<{ id: string; actor_name: string; from_status: string | null; to_status: string | null; note?: string | null; source?: string | null; created_at: string }>>([])
  const [ticketNotes, setTicketNotes] = useState<TicketNoteRow[]>([])
  const [actionMsg, setActionMsg] = useState('')
  const [actionBusy, setActionBusy] = useState(false)

  useEffect(() => {
    openTicketId.current = selectedTicket?.id || ''
  }, [selectedTicket])

  const fetchEmployeeData = async (uid: string, silent = false) => {
    if (!silent) setLoading(true)
    void closeStale(supabase)
    const head = isHeadRef.current
    const headDept = headDeptRef.current
    const ticketQueryBuilder = supabase.from('tickets').select('*').order('created_at', { ascending: false })
    const [{ data: ticketsData }, { data: profiles }, { data: staffNames }, { data: settings }, { data: faqRows }] = await Promise.all([
      ticketQueryBuilder,
      supabase.from('profiles').select('id, full_name, department'),
      supabase.rpc('staff_names'),
      supabase.from('system_settings').select('email_alerts, auto_assign').eq('id', 'main_settings').maybeSingle(),
      supabase.from('faq_items').select('id, title, body').order('sort_order', { ascending: true })
    ])
    const showAlerts = settings?.email_alerts !== false
    setAutoAssign(settings?.auto_assign !== false)
    setAlertsOn(showAlerts)
    if (faqRows) setFaqs(faqRows)
    if (profiles || staffNames) {
      const map: Record<string, string> = {}
      const deptMap: Record<string, string> = {}
      ;(profiles || []).forEach((person: { id: string; full_name?: string | null; department?: string | null }) => {
        map[person.id] = person.full_name || 'فني الدعم'
        if (person.department) deptMap[person.id] = person.department
      })
      ;(staffNames || []).forEach((person: { id: string; full_name?: string | null }) => {
        if (person.full_name) map[person.id] = person.full_name
      })
      setNames(map)
      ownerDepartments.current = deptMap
    }
    const myDept = departmentLabel(headDept)
    const scoped = ((ticketsData || []) as TicketItem[]).filter((ticket) => {
      if (ticket.user_id === uid) return true
      if (ticket.is_private) return false
      if (ticket.is_outage && departmentLabel(ticket.affected_department) === myDept) return true
      if (!head) return false
      const ownerDept = ownerDepartments.current[ticket.user_id || ''] || ''
      return departmentLabel(ticket.affected_department) === myDept || departmentLabel(ownerDept) === myDept
    }).map((ticket) => {
      const meta = readTicketMeta(ticket.title)
      const storedAssignee = (ticket as TicketItem & { assigned_technician?: string | null }).assigned_technician
      return { ...ticket, title: visibleProblem(meta.problem), assigned_to: storedAssignee || ticket.assigned_to || meta.assigneeId, assigneeName: meta.assigneeName }
    })
    const outageIds = scoped.filter((item) => item.is_outage).map((item) => item.id)
    let yesMap = new Map<string, number>()
    if (outageIds.length > 0) {
      const voteEvents = await supabase
        .from('ticket_events')
        .select('ticket_id, id, actor_name, note, created_at')
        .in('ticket_id', outageIds)
        .ilike('note', 'تأكيد تعطل ·%')
      yesMap = yesCountsByTicket((voteEvents.data || []) as Array<{ ticket_id: string; id: string; actor_name: string; note?: string | null; created_at: string }>)
    }
    setOutageYes(yesMap)
    setTickets(sortTickets(scoped, (ticket) => criticalOutageTicket(ticket, yesMap)))
    const waitingIds = scoped.filter((ticket) => ticket.status === 'بانتظار الموظف' && ticket.user_id === uid).map((ticket) => ticket.id)
    const asks: Record<string, string> = {}
    if (waitingIds.length > 0) {
      const rawById = new Map(((ticketsData || []) as Array<{ id: string; title?: string | null }>).map((row) => [row.id, row.title || '']))
      waitingIds.forEach((id) => {
        const last = [...readTicketMeta(rawById.get(id)).messages].reverse().find((message) => message.sender !== userNameRef.current && message.text.trim())
        if (last) asks[id] = last.text.trim()
      })
      const { data: replyRows } = await supabase.from('ticket_replies').select('ticket_id, sender_name, message, created_at').in('ticket_id', waitingIds).order('created_at', { ascending: false })
      const taken = new Set<string>()
      ;((replyRows || []) as Array<{ ticket_id: string; sender_name?: string | null; message?: string | null }>).forEach((row) => {
        if (taken.has(row.ticket_id)) return
        if ((row.sender_name || '') === userNameRef.current) return
        const text = (row.message || '').trim()
        if (!text) return
        taken.add(row.ticket_id)
        asks[row.ticket_id] = text
      })
    }
    setWaitAsks(asks)
    if (!silent) setLoading(false)
    const previous = seenStatuses.current
    if (previous && showAlerts) {
      scoped.forEach((ticket) => {
        const before = previous.get(ticket.id)
        const no = formatTicketNo(ticket.ticket_number)
        if (ticket.user_id === uid) {
          if (!before || before === ticket.status) return
          if (ticket.status === 'بانتظار الموظف') notifyDesktop(`الفني بانتظار ردك على البلاغ ${no}`, ticket.title, `${ticket.id}-waiting`)
          if (ticket.status === 'منجزة') notifyDesktop(`تم إنجاز بلاغك ${no}`, 'افتح البلاغ وأكّد الإغلاق إذا حُلّت المشكلة.', `${ticket.id}-done`)
          if (ticket.status === 'ملغاة') notifyDesktop(`أُلغي البلاغ ${no}`, ticket.title, `${ticket.id}-cancelled`)
          return
        }
        if (!head) return
        if (!before && ticket.is_outage && (ticket.status === 'مفتوحة' || ticket.status === 'قيد المعالجة')) {
          notifyDesktop(`تعطل في قسمك ${no}`, ticket.title, `${ticket.id}-outage`)
        } else if (!before && (ticket.status === 'مفتوحة' || ticket.status === 'قيد المعالجة')) {
          notifyDesktop(`بلاغ في قسمك ${no}`, ticket.title, `${ticket.id}-dept-open`)
        } else if (before && before !== ticket.status) {
          if (ticket.status === 'بانتظار الموظف') notifyDesktop(`البلاغ ${no} بانتظار رد موظف القسم`, ticket.title, `${ticket.id}-dept-wait`)
          if (ticket.status === 'منجزة') notifyDesktop(`أُنجز بلاغ القسم ${no}`, ticket.title, `${ticket.id}-dept-done`)
        }
      })
    }
    seenStatuses.current = new Map(scoped.map((ticket) => [ticket.id, ticket.status]))

    const notices: NotificationItem[] = []
    if (showAlerts) {
      scoped.forEach((ticket) => {
        const no = formatTicketNo(ticket.ticket_number)
        if (ticket.user_id === uid) {
          if (withinDays(ticket.created_at, 1)) {
            const kind = ticket.is_outage ? 'بلاغ تعطل القسم' : 'البلاغ'
            notices.push({
              id: `${ticket.id}-opened`,
              message: `تم تسجيل ${kind} ${no} وإحالته إلى الدعم التقني.`,
              created_at: ticket.created_at,
              read: false,
              ticketId: ticket.id,
              kind: 'opened'
            })
          }
          const message = ticket.status === 'بانتظار الموظف'
            ? `الفني بانتظار ردك على البلاغ ${no}.`
            : ticket.status === 'منجزة'
              ? `تم إنجاز بلاغك ${no}.`
              : ticket.status === 'ملغاة'
                ? `أُلغي البلاغ ${no}.`
                : ''
          if (!message) return
          notices.push({
            id: `${ticket.id}-${ticket.status}`,
            message,
            created_at: ticket.resolved_at || ticket.closed_at || ticket.created_at,
            read: false,
            ticketId: ticket.id,
            kind: ticket.status === 'بانتظار الموظف' ? 'wait' : ticket.status === 'منجزة' ? 'done' : 'info'
          })
          return
        }
        if (!head) return
        if (ticket.status === 'بانتظار الموظف') {
          notices.push({
            id: `${ticket.id}-dept-wait`,
            message: `البلاغ ${no} بانتظار رد موظف القسم.`,
            created_at: ticket.created_at,
            read: false,
            ticketId: ticket.id,
            kind: 'wait'
          })
        } else if (ticket.status === 'منجزة' && withinDays(ticket.resolved_at || ticket.closed_at, 1)) {
          notices.push({
            id: `${ticket.id}-dept-done`,
            message: `أُنجز بلاغ القسم ${no}.`,
            created_at: ticket.resolved_at || ticket.closed_at || ticket.created_at,
            read: false,
            ticketId: ticket.id,
            kind: 'done'
          })
        } else if (ticket.is_outage && (ticket.status === 'مفتوحة' || ticket.status === 'قيد المعالجة')) {
          notices.push({
            id: `${ticket.id}-dept-outage`,
            message: `تعطل في قسمك: البلاغ ${no}.`,
            created_at: ticket.created_at,
            read: false,
            ticketId: ticket.id,
            kind: 'outage'
          })
        } else if (ticket.status === 'مفتوحة' || ticket.status === 'قيد المعالجة') {
          notices.push({
            id: `${ticket.id}-dept-open`,
            message: ticket.status === 'مفتوحة' ? `بلاغ في قسمك ${no} بانتظار فني.` : `بلاغ قسمك ${no} قيد المعالجة.`,
            created_at: ticket.created_at,
            read: false,
            ticketId: ticket.id,
            kind: 'open'
          })
        }
      })
      const ownIds = scoped.filter((ticket) => ticket.user_id === uid).map((ticket) => ticket.id)
      if (ownIds.length > 0) {
        const { data: replies } = await supabase.from('ticket_replies').select('id, ticket_id, sender_name, created_at').in('ticket_id', ownIds).order('created_at', { ascending: false })
        const knownReplies = seenReplyIds.current
        const nextReplies = new Set<string>()
        ;(replies || []).forEach((reply) => {
          nextReplies.add(reply.id)
          if (reply.sender_name === userNameRef.current) return
          const ticket = scoped.find((item) => item.id === reply.ticket_id)
          if (knownReplies && !knownReplies.has(reply.id)) {
            notifyDesktop(`رد جديد على البلاغ ${formatTicketNo(ticket?.ticket_number)}`, `من ${reply.sender_name}.`, reply.id)
          }
          notices.push({
            id: reply.id,
            message: `رد جديد على البلاغ ${formatTicketNo(ticket?.ticket_number)} من ${reply.sender_name}.`,
            created_at: reply.created_at,
            read: false,
            ticketId: ticket?.id,
            kind: 'reply'
          })
        })
        seenReplyIds.current = nextReplies
      }
      const fresh = unseenNotices(uid, notices.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)).slice(0, 8))
      setNotifications(fresh)
      setNoticeUnread(fresh.some((item) => !noticeAcked.current.has(item.id)))
    } else {
      setNotifications([])
      setNoticeUnread(false)
    }

    if (!silent) setLoading(false)
  }

  useEffect(() => {
    if (!userId) return
    return subscribeTicketChanges(supabase, () => {
      fetchEmployeeData(userId, true)
      if (openTicketId.current) {
        loadTicketThread(supabase, openTicketId.current).then((thread) => setTicketReplies(thread.messages))
      }
    })
  }, [userId])

  useEffect(() => {
    async function initEmployee() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        window.location.href = '/login'
        return
      }
      setUserId(session.user.id)
      setUserEmail(session.user.email || '')
      
      const { data: profile } = await supabase.from('profiles').select('*').eq('id', session.user.id).single()
      if (!profile) {
        await supabase.auth.signOut()
        window.location.href = '/login'
        return
      }
      if (profile.deleted_at) {
        await supabase.auth.signOut()
        window.location.href = '/login'
        return
      }
      if (profile.must_change_password) { window.location.href = '/login'; return }
      if (profile.role === 'admin') { window.location.href = '/'; return }
      if (profile.role === 'technician' || profile.role === 'manager') { window.location.href = '/technician'; return }
      const fullName = profile.full_name || 'موظف النظام'
      userNameRef.current = fullName
      setUserName(fullName)
      setEmployeeNumber(profile.employee_number || '')
      const head = profile.role === 'department_head'
      isHeadRef.current = head
      headDeptRef.current = profile.department || ''
      setIsHead(head)
      setHeadDepartment(profile.department || '')
      setEntered(true)

      fetchEmployeeData(session.user.id)
    }
    initEmployee()
  }, [])

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorMsg('')

    const urgent = !outageMode && priority === 'عاجل'
    const missingLocation = outageMode
      ? (!siteBuilding.trim() || !siteFloor.trim())
      : (!siteBuilding.trim() || !siteFloor.trim() || !sitePlace.trim())
    if (title.trim().length < 5 || (urgent && priorityReason.trim().length < 3) || missingLocation) {
      setSubmitAttempted(true)
      setSubmitting(false)
      if (title.trim().length < 5) setErrorMsg('اكتب وصفاً للمشكلة لا يقل عن 5 أحرف.')
      else if (urgent && priorityReason.trim().length < 3) setErrorMsg('اذكر سبب توقف العمل في البلاغ العاجل.')
      else setErrorMsg(outageMode ? 'المبنى والدور حقول إلزامية.' : 'المبنى والدور والمكان حقول إلزامية.')
      return
    }
    if (!outageMode) {
      const dept = headDepartment || headDeptRef.current
      const merge = await supabase
        .from('tickets')
        .select('id, ticket_number')
        .eq('is_outage', true)
        .eq('affected_department', dept)
        .eq('fault_type', faultType)
        .in('status', [...ACTIVE_STATUSES])
        .limit(1)
        .maybeSingle()
      if (merge.data?.ticket_number) {
        setSubmitting(false)
        setErrorMsg(`يوجد تعطل قسم مفتوح لنفس العطل برقم ${formatTicketNo(merge.data.ticket_number)}. اضغط «عندي نفس العطل» عليه بدلاً من فتح بلاغ جديد.`)
        return
      }
    }
    const { data, error } = await supabase.from('tickets').insert([{
      title: title.trim(),
      status: 'مفتوحة',
      ai_resolved: false,
      user_id: userId,
      priority: outageMode ? 'عاجل' : priority,
      priority_reason: outageMode ? (priorityReason.trim() || 'القسم متعطل') : priorityReason.trim(),
      fault_type: faultType,
      site_place: packSitePlace(siteBuilding, siteFloor, sitePlace),
      device_number: deviceNumber.trim(),
      is_private: false,
      is_outage: outageMode
    }]).select()

    if (error) {
      setSubmitting(false)
      const raw = error.message || ''
      setErrorMsg(/[\u0600-\u06FF]/.test(raw) ? raw : 'تعذّر إرسال البلاغ. تأكد من الاتصال ثم أعد المحاولة.')
      return
    }
    let attachmentNote = ''
    if (data && data.length > 0 && ticketFiles.length > 0) {
      const session = await supabase.auth.getSession()
      const token = session.data.session?.access_token || ''
      for (const file of ticketFiles.slice(0, 3)) {
        const body = new FormData()
        body.append('ticketId', data[0].id)
        body.append('file', file)
        const uploaded = await fetch('/api/tickets/attachments', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body
        })
        if (!uploaded.ok) {
          const result = await uploaded.json().catch(() => ({}))
          attachmentNote = ` ${result.error || 'تعذّر رفع أحد المرفقات.'}`
        }
      }
    }
    setSubmitting(false)
    resetNewTicket()
    setShowNewModal(false)
    fetchEmployeeData(userId)
    if (data && data.length > 0) {
      const kind = outageMode ? 'بلاغ تعطل القسم' : 'البلاغ'
      setLiveBanner(`تم تسجيل ${kind} ${formatTicketNo(data[0].ticket_number)} وإحالته إلى الدعم التقني.${attachmentNote}`)
    }
  }

  const openTicket = async (ticket: TicketItem) => {
    setReplyError('')
    setRatingMsg('')
    setPickedRating(0)
    setHoverRating(0)
    setConfirmRating(false)
    setReplyText('')
    setActionMsg('')
    if (selectedTicket?.id !== ticket.id) {
      setSelectedTicket(ticket)
      setEvents([])
      setTicketReplies([])
    }
    const [{ data: fresh }, history, thread, notesResult] = await Promise.all([
      supabase.from('tickets').select('*').eq('id', ticket.id).maybeSingle(),
      loadTicketEvents(supabase, ticket.id),
      loadTicketThread(supabase, ticket.id),
      supabase.from('ticket_notes').select('id, author_name, body, created_at, audience').eq('ticket_id', ticket.id).order('created_at', { ascending: true })
    ])
    const source = (fresh as TicketItem) || ticket
    const meta = readTicketMeta(source.title)
    const storedAssignee = (source as TicketItem & { assigned_technician?: string | null }).assigned_technician
    setSelectedTicket({ ...source, title: visibleProblem(meta.problem), assigned_to: storedAssignee || source.assigned_to || meta.assigneeId, assigneeName: meta.assigneeName })
    setEvents(history)
    setTicketNotes((notesResult.data || []) as TicketNoteRow[])
    setTicketReplies(thread.messages)
    if (thread.error) setReplyError(thread.error)
  }

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!replyText.trim() || !selectedTicket) return
    const text = replyText.trim()
    setReplyText('')
    setReplyError('')

    const result = await sendTicketReply(supabase, selectedTicket.id, userName, text)
    if (result.error) {
      setReplyError(result.error)
      return
    }
    openTicket(selectedTicket)
  }

  const handleRateTicket = async (ratingVal: number) => {
    if (!selectedTicket || selectedTicket.rating) return
    setRatingMsg('')
    if (ratingReason.trim().length < 2) {
      setRatingMsg('اكتب سبب التقييم.')
      return
    }
    const { error } = await supabase.rpc('rate_ticket', { ticket_id: selectedTicket.id, new_rating: ratingVal, reason: ratingReason.trim() })
    if (error) {
      setRatingMsg(error.message || 'تعذر حفظ التقييم.')
      return
    }
    setSelectedTicket({ ...selectedTicket, rating: ratingVal, rating_reason: ratingReason.trim() })
    setRatingMsg(`تم حفظ تقييمك (${ratingVal}/5).`)
    fetchEmployeeData(userId, true)
  }

  const runAction = async (action: string, payload: Record<string, string> = {}) => {
    if (!selectedTicket) return
    setActionMsg('')
    setActionBusy(true)
    const result = await ticketAction(supabase, selectedTicket.id, action, payload)
    setActionBusy(false)
    if (result.error) { setActionMsg(result.error); return false }
    const done: Record<string, string> = {
      cancel: 'تم إلغاء البلاغ.',
      confirm: 'تم إغلاق البلاغ. شكراً لتأكيدك.',
      reopen: isHead ? 'تم فتح البلاغ، وعاد إلى قائمة الانتظار.' : 'أُعيد فتح البلاغ وأُحيل إلى الدعم التقني.',
      head_note: 'وصلت الملاحظة للفني، وحالة البلاغ كما هي.'
    }
    fetchEmployeeData(userId, true)
    const { data: fresh } = await supabase.from('tickets').select('*').eq('id', selectedTicket.id).maybeSingle()
    if (fresh) await openTicket(fresh as TicketItem)
    setActionMsg(done[action] || 'تم حفظ الإجراء.')
    return true
  }

  const resetNewTicket = () => {
    setTitle('')
    setTicketFiles([])
    setPriority('عادي')
    setPriorityReason('')
    setFaultType('أخرى')
    setFaultTouched(false)
    setSitePlace('')
    setSiteBuilding('')
    setSiteFloor('')
    setDeviceNumber('')
    setErrorMsg('')
    setSubmitAttempted(false)
  }

  const openNewTicket = (outage: boolean, seedTitle = '', seedFault = '') => {
    resetNewTicket()
    setOutageMode(outage)
    if (outage) {
      setFaultType('شبكة')
      const dept = (headDepartment || headDeptRef.current).trim()
      if (dept) setSitePlace(`إدارة قسم ${dept}`)
    }
    if (seedTitle) {
      setTitle(seedTitle)
      if (!outage) setPriority(suggestPriority(seedTitle))
    }
    if ((FAULT_TYPES as readonly string[]).includes(seedFault)) {
      setFaultType(seedFault as (typeof FAULT_TYPES)[number])
      setFaultTouched(true)
    }
    setShowNewModal(true)
  }

  const describeProblem = (value: string) => {
    setTitle(value)
    if (!outageMode) {
      const next = suggestPriority(value)
      setPriority(next)
      if (next !== 'عاجل') setPriorityReason('')
    }
    if (!autoAssign || faultTouched || outageMode) return
    const suggested = suggestFault(value)
    if (suggested) setFaultType(suggested)
  }

  const focusTickets = (next: 'الكل' | 'لم تُغلق' | 'مغلقة') => {
    setListFilter(next)
    document.getElementById('employee-tickets')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const focusHeadSummary = (key: 'مفتوحة' | 'قيد المعالجة' | 'بانتظار الموظف' | 'عاجلة') => {
    setHeadStatusFilter((prev) => (prev === key ? 'الكل' : key))
    document.getElementById('employee-tickets')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  const staffView = isHead && portalView === 'بلاغات الموظفين'
  const visibleTickets = useMemo(() => {
    const term = normalizeDigits(ticketQuery).trim().toLowerCase()
    const plainTerm = term.replace(/#/g, '')
    return tickets.filter((ticket) => {
      if (staffView) {
        if (ticket.is_outage || ticket.user_id === userId) return false
        if (headStatusFilter === 'مفتوحة' && ticket.status !== 'مفتوحة') return false
        if (headStatusFilter === 'قيد المعالجة' && ticket.status !== 'قيد المعالجة') return false
        if (headStatusFilter === 'بانتظار الموظف' && ticket.status !== 'بانتظار الموظف') return false
        if (headStatusFilter === 'عاجلة' && !(ticket.priority === 'عاجل' && isActive(ticket.status))) return false
      } else if (ticket.user_id !== userId) return false
      if (!staffView) {
        if (listFilter === 'لم تُغلق' && (ticket.status === 'منجزة' || ticket.status === 'مغلقة' || ticket.status === 'ملغاة')) return false
        if (listFilter === 'مغلقة' && ticket.status !== 'منجزة' && ticket.status !== 'مغلقة') return false
      }
      if (!ticketNumberMatches(ticket.ticket_number, ticketNoQuery)) return false
      if (plainTerm && /^\d+$/.test(plainTerm)) return ticketNumberMatches(ticket.ticket_number, plainTerm)
      if (!term) return true
      const worker = ticket.assigneeName || (ticket.assigned_to ? (names[ticket.assigned_to] || '') : '')
      const requester = ticket.user_id ? (names[ticket.user_id] || '') : ''
      const text = normalizeDigits([ticket.title, ticket.status, ticket.department, worker, requester].join(' ')).toLowerCase()
      return text.includes(term) || (plainTerm !== term && text.includes(plainTerm))
    }).sort((a, b) => {
      const waiting = (ticket: TicketItem) => ticket.status === 'بانتظار الموظف' && ticket.user_id === userId
      return Number(waiting(b)) - Number(waiting(a))
    })
  }, [tickets, ticketQuery, ticketNoQuery, names, listFilter, headStatusFilter, staffView, userId])

  const statTickets = tickets.filter((ticket) => ticket.user_id === userId)
  const openTicketsCount = statTickets.filter((t) => isActive(t.status)).length
  const closedTicketsCount = statTickets.filter(t => t.status === 'مغلقة' || t.status === 'منجزة').length
  const openOutages = tickets.filter((ticket) => ticket.is_outage && isActive(ticket.status))
  const awaitingMe = tickets.filter((ticket) => ticket.status === 'بانتظار الموظف' && ticket.user_id === userId)
  const headSummary = useMemo(() => {
    const staff = tickets.filter((ticket) => !ticket.is_outage && ticket.user_id !== userId)
    return [
      { key: 'مفتوحة' as const, label: 'المفتوحة', value: staff.filter((t) => t.status === 'مفتوحة').length },
      { key: 'قيد المعالجة' as const, label: 'قيد المعالجة', value: staff.filter((t) => t.status === 'قيد المعالجة').length },
      { key: 'بانتظار الموظف' as const, label: 'بانتظار الموظف', value: staff.filter((t) => t.status === 'بانتظار الموظف').length },
      { key: 'عاجلة' as const, label: 'العاجلة', value: staff.filter((t) => t.priority === 'عاجل' && isActive(t.status)).length }
    ]
  }, [tickets, userId])
  const matchedFaqs = useMemo(() => (
    outageMode ? [] : quickTips(title, faultType, faqs)
  ), [title, faultType, faqs, outageMode])
  const locationComplete = outageMode
    ? siteBuilding.trim().length > 0 && siteFloor.trim().length > 0
    : siteBuilding.trim().length > 0 && siteFloor.trim().length > 0 && sitePlace.trim().length > 0
  const canReply = Boolean(selectedTicket && selectedTicket.user_id === userId && selectedTicket.status !== 'مغلقة' && selectedTicket.status !== 'ملغاة')
  const missingProblem = submitAttempted && title.trim().length < 5
  const missingUrgentReason = submitAttempted && !outageMode && priority === 'عاجل' && priorityReason.trim().length < 3
  const missingBuilding = submitAttempted && !siteBuilding.trim()
  const missingFloor = submitAttempted && !siteFloor.trim()
  const missingPlace = submitAttempted && !outageMode && !sitePlace.trim()
  const shownStars = hoverRating || pickedRating
  const employeeBellCount = noticeBellCount(notifications.map((notice) => ({ ticketId: notice.ticketId || ticketIdFromNoticeId(notice.id) })))

  if (!entered) return <main className="employee-portal" style={{ minHeight: '100vh' }} aria-busy="true" />

  return (
    <main dir="rtl" className={`employee-portal sanad-portal-modern-v20251203${isHead ? ' head-portal' : ''}`}>
      
      {/* شريط الإشعارات المتحرك العلوي (Live Ticker Banner) */}
      {liveBanner && (
        <div style={{ background: 'linear-gradient(90deg, #8b5cf6, #6366f1)', color: '#fff', padding: '8px 16px', borderRadius: '0 0 10px 10px', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', boxShadow: '0 4px 12px rgba(139, 92, 246, 0.2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ width: 8, height: 8, background: '#10b981', borderRadius: '50%', display: 'inline-block' }} className="animate-pulse" />
            <span>{liveBanner}</span>
          </div>
          <button onClick={() => setLiveBanner(null)} style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={16} /></button>
        </div>
      )}

      {/* رأس الصفحة */}
      <header className="employee-portal-header">
        <div className="employee-portal-brand">
          <div style={{ color: 'var(--accent)', display: 'flex', alignItems: 'center', flexShrink: 0 }}><SanadMark size={36} /></div>
          <div className="employee-portal-identity">
            <p className="day-greeting" style={greetingStyle}>{greeting}، {userName}</p>
            <div className="eyebrow">{isHead ? 'بوابة رئيس القسم' : 'بوابة الموظف'}</div>
            {employeeNumber && <p className="employee-portal-emp-no">رقم الموظف: <Ltr as="b" style={{ color: '#7c3aed' }}>{employeeNumber}</Ltr></p>}
          </div>
        </div>

        <div className="employee-portal-quick-actions">
          {isHead && (
            <button type="button" onClick={() => openNewTicket(true)} className="employee-portal-outage-btn">الإبلاغ عن تعطل القسم</button>
          )}
          <button type="button" onClick={() => openNewTicket(false)} className="employee-portal-new-btn">
            <PlusCircle size={16} aria-hidden="true" /> تقديم بلاغ جديد
          </button>
        </div>

        <div className="employee-portal-toolbar">
          <div ref={notifMenuRef} style={{ position: 'relative' }}>
            <button className="icon-btn" onClick={() => { const next = !showNotifMenu; if (next) { notifications.forEach((item) => noticeAcked.current.add(item.id)); rememberNotices(userId, notifications.map((item) => item.id)); setNoticeUnread(false) } setShowNotifMenu(next) }} aria-label={employeeBellCount ? `التنبيهات، ${employeeBellCount} بلاغ` : 'التنبيهات'} title="التنبيهات">
              <Bell size={18} />
              {employeeBellCount > 0 && <span className="bell-count">{employeeBellCount}</span>}
            </button>
            {showNotifMenu && (
              <NoticeList
                title="الإشعارات والتنبيهات"
                count={employeeBellCount}
                empty={alertsOn ? 'لا توجد تنبيهات جديدة.' : 'تنبيهات البوابة متوقفة من إعدادات النظام.'}
                extra={<DesktopNotifyStatus permission={notifyPermission} onEnable={requestNotify} />}
                items={notifications.map((notice) => {
                  const ticketId = notice.ticketId || ticketIdFromNoticeId(notice.id)
                  const ticket = ticketId ? tickets.find((item) => item.id === ticketId) : undefined
                  const ticketNo = ticket ? formatTicketNo(ticket.ticket_number) : (notice.message.match(/#\d+/)?.[0] || '')
                  return { id: notice.id, kind: notice.kind, label: empNoticeKindLabel(notice.kind), detail: notice.message, ticketNo }
                })}
                onPick={(id) => {
                  const notice = notifications.find((item) => item.id === id)
                  const ticketId = notice ? (notice.ticketId || ticketIdFromNoticeId(notice.id)) : ''
                  const ticket = ticketId ? tickets.find((item) => item.id === ticketId) : undefined
                  setShowNotifMenu(false)
                  if (ticket) void openTicket(ticket)
                }}
              />
            )}
          </div>

          <button onClick={toggle} aria-label="تبديل المظهر" title="تبديل المظهر" style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '10px', width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text)' }}>
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <button onClick={handleLogout} style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: 'none', borderRadius: '10px', padding: '10px 16px', fontSize: '13px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
            <LogOut size={16} /> خروج
          </button>
        </div>
      </header>

      {/* المحتوى */}
      <div className="employee-portal-body">
        {isHead && <p className="head-portal-banner">بوابة رئيس قسم {headDepartment}. هذه بلاغات موظفي القسم.</p>}
        {awaitingMe.length > 0 && (
          <div className="employee-wait-list">
            {awaitingMe.map((ticket) => (
              <button key={ticket.id} type="button" className="employee-wait-card" onClick={() => { setPortalView('البلاغات'); void openTicket(ticket) }}>
                <strong>الفني يسأل عن البلاغ {formatTicketNo(ticket.ticket_number)}</strong>
                <span>{waitAsks[ticket.id] || 'بانتظار ردك على هذا البلاغ.'}</span>
              </button>
            ))}
          </div>
        )}
        <div className="portal-switch">
          <button type="button" className={portalView === 'البلاغات' ? 'active' : ''} onClick={() => setPortalView('البلاغات')}><Ticket size={16} /> البلاغات</button>
          {isHead && <button type="button" className={portalView === 'بلاغات الموظفين' ? 'active' : ''} onClick={() => setPortalView('بلاغات الموظفين')}><UserRound size={16} /> بلاغات الموظفين</button>}
          <button type="button" className={portalView === 'اسأل سند' ? 'active' : ''} onClick={() => setPortalView('اسأل سند')}><Bot size={16} /> اسأل سند</button>
        </div>
        {portalView === 'اسأل سند' ? (
          <div className="ask-sanad">
            <AiAssistant supabase={supabase} mode="employee" role={isHead ? 'department_head' : 'user'} onOpenTicket={(question, fault) => openNewTicket(false, question, fault)} onTicketsChanged={() => fetchEmployeeData(userId)} />
          </div>
        ) : (
        <>
        <div className="employee-portal-section-lead">
          <h2>{staffView ? `بلاغات موظفي قسم ${headDepartment}` : 'سجل بلاغاتي'}</h2>
          <p>{staffView ? 'بلاغات موظفي قسمك فقط، من دون بلاغ التعطل.' : 'تابع بلاغاتك وحالتها.'}</p>
        </div>

        {isHead && openOutages.length > 0 && (
          <div style={{ background: 'rgba(180, 83, 9, 0.12)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: 'var(--text)' }}>
            <b>يوجد بلاغ مفتوح عن تعطل القسم. </b>
            يعمل الفنيون عليه، ويمكنك متابعته من هنا.
            {openOutages.map((ticket) => (
              <button key={ticket.id} type="button" onClick={() => openTicket(ticket)} style={{ display: 'block', marginTop: '6px', background: 'transparent', border: 'none', color: '#b45309', cursor: 'pointer', fontWeight: 700, textAlign: 'right' }}>{formatTicketNo(ticket.ticket_number)} {ticket.title} · {ticketStatusPresentation(ticket.status, ticket.reopen_reason)}</button>
            ))}
          </div>
        )}

        {!isHead && openOutages.length > 0 && (
          <div style={{ background: 'rgba(180, 83, 9, 0.12)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: 'var(--text)' }}>
            <b>يوجد بلاغ مفتوح عن تعطل القسم. </b>
            تابِعه بدلاً من فتح بلاغ جديد عن العطل نفسه.
            {openOutages.map((ticket) => (
              <button key={ticket.id} type="button" onClick={() => openTicket(ticket)} style={{ display: 'block', marginTop: '6px', background: 'transparent', border: 'none', color: '#b45309', cursor: 'pointer', fontWeight: 700, textAlign: 'right' }}>{formatTicketNo(ticket.ticket_number)} {ticket.title} · {ticketStatusPresentation(ticket.status, ticket.reopen_reason)}</button>
            ))}
          </div>
        )}

        {staffView ? (
          <div className="head-dept-summary">
            <b className="head-dept-summary-title">ملخص بلاغات موظفي {headDepartment}</b>
            <div className="head-dept-summary-grid">
              {headSummary.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="head-dept-summary-card"
                  aria-pressed={headStatusFilter === item.key}
                  onClick={() => focusHeadSummary(item.key)}
                >
                  <small>{item.label}</small>
                  <strong>{item.value}</strong>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="stats-grid">
            <button type="button" className="stat-card" aria-pressed={listFilter === 'الكل'} onClick={() => focusTickets('الكل')} aria-label={`إجمالي البلاغات: ${statTickets.length}`}>
              <small>إجمالي البلاغات</small>
              <strong style={{ color: 'var(--text)' }}>{statTickets.length}</strong>
            </button>
            <button type="button" className="stat-card" aria-pressed={listFilter === 'لم تُغلق'} onClick={() => focusTickets('لم تُغلق')} aria-label={`لم تُغلق بعد: ${openTicketsCount}`}>
              <small style={{ color: '#f59e0b' }}>لم تُغلق بعد</small>
              <strong style={{ color: '#f59e0b' }}>{openTicketsCount}</strong>
            </button>
            <button type="button" className="stat-card" aria-pressed={listFilter === 'مغلقة'} onClick={() => focusTickets('مغلقة')} aria-label={`المنجزة والمغلقة: ${closedTicketsCount}`}>
              <small style={{ color: '#10b981' }}>المنجزة والمغلقة</small>
              <strong style={{ color: '#10b981' }}>{closedTicketsCount}</strong>
            </button>
          </div>
        )}

        <TicketSearch
          number={ticketNoQuery}
          onNumber={setTicketNoQuery}
          text={ticketQuery}
          onText={setTicketQuery}
          textLabel="بحث في البلاغات"
          textPlaceholder={staffView ? 'ابحث في بلاغات الموظفين: المشكلة، الموظف، الحالة، الفني...' : 'ابحث في بلاغاتك: المشكلة، الحالة، الفني...'}
        />

        {/* الجدول */}
        <div id="employee-tickets" className="employee-tickets-panel">
          {loading ? (
            <div className="skeleton-list" aria-label="جاري التحميل">{[0, 1, 2, 3].map((item) => <div key={item} className="skeleton-row" />)}</div>
          ) : visibleTickets.length === 0 ? (
            <div className="empty-state">
              {ticketQuery.trim() || ticketNoQuery.trim() || listFilter !== 'الكل' || headStatusFilter !== 'الكل' ? 'لا توجد بلاغات مطابقة.' : (staffView ? `لا توجد بلاغات من موظفي قسم ${headDepartment}.` : 'لا توجد بلاغات مسجلة حالياً.')}
            </div>
          ) : staffView ? (
            <div className="tech-queue-wrap">
            <table className="tech-queue tech-queue--head">
              <colgroup>
                <col className="employee-col-no" />
                <col className="employee-col-requester" />
                <col className="employee-col-problem" />
                <col className="employee-col-status" />
                <col className="employee-col-priority" />
              </colgroup>
              <thead>
                <tr>
                  <th>رقم البلاغ</th>
                  <th>مقدّم البلاغ</th>
                  <th>المشكلة</th>
                  <th>الحالة</th>
                  <th>الأهمية</th>
                </tr>
              </thead>
              <tbody>
                {visibleTickets.map((t) => (
                  <tr key={t.id} onClick={() => openTicket(t)}>
                    <td className="card-no"><span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(t.ticket_number)}</span></td>
                    <td className="employee-col-requester-cell">{t.user_id ? (names[t.user_id] || 'موظف') : 'غير معروف'}</td>
                    <td className="tech-queue-problem-cell">
                      <div className="tech-queue-problem-line">
                        <span className="tech-queue-tags tech-queue-tags--kind"><span className="tech-queue-tag tech-queue-tag--staff">بلاغ موظف</span></span>
                        <div className="tech-queue-problem-copy">
                          <p className="tech-queue-problem" dir="rtl">{t.title}</p>
                          {t.user_id === userId && waitAsks[t.id] ? <p className="tech-queue-ask" dir="rtl">{waitAsks[t.id]}</p> : null}
                          {criticalOutageTicket(t, outageYes) ? <span className="tech-queue-tags"><span className="tech-queue-tag tech-queue-tag--critical">فائق الأهمية</span></span> : null}
                        </div>
                      </div>
                    </td>
                    <td className="tech-queue-pill-cell"><StatusBadge status={t.status} reopenReason={t.reopen_reason} /></td>
                    <td className="tech-queue-pill-cell"><PriorityBadge priority={t.priority} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <div className="tech-queue-wrap">
            <table className="tech-queue tech-queue--employee">
              <colgroup>
                <col className="employee-col-no" />
                <col className="employee-col-problem" />
                <col className="employee-col-status" />
                <col className="employee-col-worker" />
              </colgroup>
              <thead>
                <tr>
                  <th>رقم البلاغ</th>
                  <th>المشكلة</th>
                  <th>الحالة</th>
                  <th>يعمل عليها</th>
                </tr>
              </thead>
              <tbody>
                {visibleTickets.map((t) => (
                  <tr key={t.id} onClick={() => openTicket(t)}>
                    <td className="card-no"><span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(t.ticket_number)}</span></td>
                    <td className="tech-queue-problem-cell">
                      <div className="tech-queue-problem-line">
                        <span className="tech-queue-tags tech-queue-tags--kind">
                          {t.is_outage ? <span className="tech-queue-tag tech-queue-tag--outage">بلاغ قسم</span> : <span className="tech-queue-tag tech-queue-tag--mine">بلاغي</span>}
                        </span>
                        <div className="tech-queue-problem-copy">
                          <p className="tech-queue-problem" dir="rtl">{t.title}</p>
                          {t.user_id === userId && waitAsks[t.id] ? <p className="tech-queue-ask" dir="rtl">{waitAsks[t.id]}</p> : null}
                          {(t.status === 'بانتظار الموظف' && t.user_id === userId) || criticalOutageTicket(t, outageYes) || t.is_private ? (
                            <span className="tech-queue-tags">
                              {t.status === 'بانتظار الموظف' && t.user_id === userId && <span className="tech-queue-tag tech-queue-tag--wait">مطلوب ردك</span>}
                              {criticalOutageTicket(t, outageYes) && <span className="tech-queue-tag tech-queue-tag--critical">فائق الأهمية</span>}
                              {t.is_private && <span className="tech-queue-tag">خاص</span>}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="tech-queue-pill-cell"><StatusBadge status={t.status} reopenReason={t.reopen_reason} /></td>
                    <td className="tech-queue-pill-cell">
                      {t.assigneeName || (t.assigned_to ? (names[t.assigned_to] || 'فني الدعم') : 'بانتظار فني')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
        </>
        )}
      </div>

      {/* نافذة تفاصيل التذكرة والمراسلة والتقييم */}
      {selectedTicket && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedTicket(null) }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="tech-sheet" role="dialog" aria-modal="true" aria-labelledby="employee-ticket-title">
            <div className="tech-sheet-head">
              <div>
                <div className="tech-sheet-kicker">
                  <span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(selectedTicket.ticket_number)}</span>
                  {selectedTicket.is_outage ? <span className="tech-queue-tag tech-queue-tag--outage">بلاغ قسم</span> : selectedTicket.user_id === userId ? <span className="tech-queue-tag tech-queue-tag--mine">بلاغي</span> : <span className="tech-queue-tag tech-queue-tag--staff">بلاغ موظف</span>}
                  <StatusBadge status={selectedTicket.status} reopenReason={selectedTicket.reopen_reason} />
                  {selectedTicket.rating ? <span className="tech-sheet-rate">التقييم {selectedTicket.rating}/5</span> : null}
                </div>
                <h3 id="employee-ticket-title">{selectedTicket.title}</h3>
              </div>
              <button type="button" className="tech-sheet-close" onClick={() => setSelectedTicket(null)} aria-label="إغلاق" title="إغلاق"><X size={18} /></button>
            </div>
            <div className="tech-sheet-body">
            <div className="ticket-meta">
              <div>
                <b>مقدّم البلاغ</b>
                <span>{selectedTicket.user_id ? (names[selectedTicket.user_id] || userName) : userName}</span>
              </div>
              <div>
                <b>يعمل عليها</b>
                <span>{selectedTicket.assigneeName || (selectedTicket.assigned_to ? (names[selectedTicket.assigned_to] || 'فني الدعم') : 'بانتظار فني')}</span>
              </div>
            </div>
            {actionMsg && <p style={{ fontSize: '13px', margin: 0, color: actionMsg.startsWith('تم') || actionMsg.startsWith('أُعيد') ? '#10b981' : '#ef4444' }}>{actionMsg}</p>}
            <TicketTools ticket={selectedTicket} actor={isHead ? 'head' : 'employee'} userId={userId} department={headDepartment} technicians={[]} events={events} notes={ticketNotes} busy={actionBusy} onRun={runAction} onOutageChanged={() => selectedTicket && openTicket(selectedTicket)} problemText={selectedTicket.title} />
            {/* الردود */}
            <div className="ticket-thread">
              <div className="ticket-thread-head">
                <h4><MessageSquare size={16} /> المحادثة</h4>
                {selectedTicket.user_id !== userId && <span className="follow-only">{selectedTicket.is_outage ? 'تعطل القسم · للمتابعة فقط' : 'للمتابعة فقط'}</span>}
              </div>
              <TicketConversation requester={selectedTicket.user_id ? (names[selectedTicket.user_id] || userName) : userName} problem={selectedTicket.title} messages={ticketReplies} />

              {replyError && <p style={{ fontSize: '12px', color: '#ef4444', margin: '0 0 8px' }}>{replyError}</p>}
              {canReply && <form onSubmit={handleSendReply} style={{ display: 'flex', gap: '8px' }}>
                <input aria-label="الرد" type="text" value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder={selectedTicket.status === 'بانتظار الموظف' ? 'الفني بانتظار ردك، اكتب المعلومة المطلوبة...' : 'اكتب رداً أو استفساراً للفني...'} style={{ flex: 1, background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '8px', padding: '10px', color: 'var(--text)', outline: 'none', fontSize: '13px' }} />
                <button type="submit" style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '0 16px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer' }}>إرسال</button>
              </form>}
            </div>

            {/* التقييم */}
            {selectedTicket.user_id === userId && (selectedTicket.status === 'مغلقة' || selectedTicket.status === 'منجزة') && (
              <div style={{ background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '12px', padding: '16px', textAlign: 'center' }}>
                <h4 style={{ fontSize: '14px', marginBottom: '6px', color: '#10b981' }}>{selectedTicket.rating ? `تقييمك ${selectedTicket.rating} من 5` : 'قيّم الخدمة'}</h4>
                {selectedTicket.rating ? (
                  <>
                    <p style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '12px' }}>تم حفظ التقييم، ولا يمكن تغييره.</p>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '8px' }}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star key={star} size={24} color={(selectedTicket.rating || 0) >= star ? '#f59e0b' : '#94a3b8'} fill={(selectedTicket.rating || 0) >= star ? '#f59e0b' : 'none'} />
                      ))}
                    </div>
                    {selectedTicket.rating_reason && <p style={{ fontSize: '13px', margin: '12px 0 0' }}>{selectedTicket.rating_reason}</p>}
                  </>
                ) : (
                  <>
                    <p style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '12px' }}>اكتب السبب، مرّر على النجمة لترى عددها، ثم احفظ. التقييم مرة واحدة.</p>
                    <input aria-label="سبب التقييم" value={ratingReason} onChange={(event) => setRatingReason(event.target.value)} placeholder="سبب التقييم" style={{ width: '100%', marginBottom: '10px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '8px', padding: '8px', color: 'var(--text)' }} />
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '8px' }} onMouseLeave={() => setHoverRating(0)}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button key={star} type="button" aria-label={`تقييم ${star} من 5`} aria-pressed={pickedRating === star} onMouseEnter={() => setHoverRating(star)} onClick={() => setPickedRating(star)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: shownStars >= star ? '#f59e0b' : '#94a3b8' }}>
                          <Star size={28} fill={shownStars >= star ? '#f59e0b' : 'none'} />
                        </button>
                      ))}
                    </div>
                    <p style={{ fontSize: '13px', fontWeight: 800, margin: '8px 0 0', color: shownStars ? '#b45309' : '#94a3b8' }}>
                      {hoverRating ? `${hoverRating} من 5` : pickedRating ? `اخترت ${pickedRating} من 5` : 'مرّر المؤشر على النجمة'}
                    </p>
                    <button type="button" onClick={() => {
                      if (ratingReason.trim().length < 2) { setRatingMsg('اكتب سبب التقييم.'); return }
                      if (!pickedRating) { setRatingMsg('اختر عدد النجوم.'); return }
                      setRatingMsg('')
                      setConfirmRating(true)
                    }} style={{ marginTop: '12px', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '10px', padding: '10px 16px', fontWeight: 800, cursor: 'pointer' }}>حفظ التقييم</button>
                  </>
                )}
                {ratingMsg && <p style={{ fontSize: '12px', margin: '10px 0 0', color: ratingMsg.startsWith('تم حفظ') ? '#10b981' : '#ef4444' }}>{ratingMsg}</p>}
                {confirmRating && (
                  <div className="modal-backdrop" role="presentation" style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
                    <div role="alertdialog" aria-modal="true" aria-labelledby="rate-confirm-title" style={{ width: 'min(420px, 100%)', background: 'var(--surface)', color: 'var(--text)', borderRadius: '16px', padding: '20px', textAlign: 'right' }}>
                      <h3 id="rate-confirm-title" style={{ margin: '0 0 8px', fontSize: '18px' }}>هل أنت متأكد من حفظ التقييم؟</h3>
                      <p style={{ margin: '0 0 16px', lineHeight: 1.7 }}>التقييم {pickedRating} من 5. لا يمكن إعادة التقييم إذا ضغطت نعم.</p>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                        <button type="button" onClick={() => setConfirmRating(false)} style={{ background: 'transparent', border: '1px solid var(--border)', borderRadius: '10px', padding: '8px 14px', cursor: 'pointer', color: 'inherit' }}>لا</button>
                        <button type="button" onClick={() => { setConfirmRating(false); handleRateTicket(pickedRating) }} style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, cursor: 'pointer' }}>نعم</button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <TicketHistory events={events} />
            <div><TicketFiles ticketId={selectedTicket.id} canUpload={selectedTicket.user_id === userId && selectedTicket.status !== 'ملغاة'} /></div>
            </div>
          </div>
        </div>
      )}

      {/* نافذة رفع تذكرة */}
      {showNewModal && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowNewModal(false) }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="ticket-compose" role="dialog" aria-modal="true" aria-labelledby="new-ticket-title">
            <div className="ticket-compose-head">
              <div>
                <p className="ticket-compose-kicker">{outageMode ? 'يصل للدعم التقني عاجلاً' : 'بلاغ للدعم التقني'}</p>
                <h3 id="new-ticket-title">{outageMode ? 'الإبلاغ عن تعطل القسم' : 'بلاغ جديد'}</h3>
              </div>
              <button type="button" className="ticket-compose-close" onClick={() => setShowNewModal(false)} aria-label="إغلاق" title="إغلاق"><X size={18} /></button>
            </div>
            {errorMsg && <div className="ticket-compose-error" role="alert">{errorMsg}</div>}
            {!outageMode && openOutages.length > 0 && (
              <div className="ticket-compose-warn">
                يوجد بلاغ مفتوح عن تعطل القسم: {openOutages.map((ticket) => `${formatTicketNo(ticket.ticket_number)} ${ticket.title}`).join('، ')}. إذا كانت مشكلتك هي العطل نفسه فتابِعه بدلاً من فتح بلاغ جديد.
              </div>
            )}
            {outageMode && <p className="ticket-compose-lead">يصل للدعم التقني عاجلاً، ويراه موظفو {headDepartment}.</p>}
            <form className="ticket-compose-form" onSubmit={handleCreateTicket}>
              <fieldset className="ticket-compose-fault">
                <legend>نوع العطل</legend>
                <div id="new-ticket-fault" role="radiogroup" aria-label="نوع العطل">
                  {FAULT_TYPES.map((item) => {
                    const Icon = item === 'طابعة' ? Printer : item === 'شبكة' ? Wifi : item === 'حساب' ? UserRound : item === 'جهاز' ? Monitor : item === 'برامج' ? AppWindow : CircleDot
                    const on = faultType === item
                    return (
                      <button key={item} type="button" role="radio" aria-checked={on} className={on ? 'is-on' : ''} onClick={() => { setFaultType(item); setFaultTouched(true) }}>
                        <Icon size={15} aria-hidden="true" />
                        {item}
                      </button>
                    )
                  })}
                </div>
                {autoAssign && !outageMode && <small>يُقترح من وصف المشكلة.</small>}
              </fieldset>
              <div className="ticket-compose-problem">
                <label htmlFor="new-ticket-problem">{outageMode ? 'ما العطل الذي أصاب القسم؟' : 'وصف المشكلة'}</label>
                <textarea id="new-ticket-problem" rows={4} className={missingProblem ? 'is-missing' : ''} aria-invalid={missingProblem} value={title} onChange={(e) => describeProblem(e.target.value)} placeholder={outageMode ? 'مثال: انقطاع الشبكة في الدور الثاني بالكامل' : 'اكتب تفاصيل المشكلة التقنية...'} />
                {matchedFaqs.length > 0 && (
                  <div className="ticket-compose-tip" role="status">
                    <b>جرّب هذا قبل الإرسال:</b>
                    {matchedFaqs.map((item) => (
                      <p key={item.id}><b>{item.title}: </b><span>{item.body}</span></p>
                    ))}
                    <small>إذا لم تُحل المشكلة، أكمل إرسال البلاغ.</small>
                  </div>
                )}
              </div>
              {!outageMode && (
                <div className={`ticket-compose-priority is-${priority === 'عاجل' ? 'urgent' : 'normal'}`}>
                  <span>الأهمية</span>
                  <strong>{priority}</strong>
                  <p>يحدّد سند الأهمية من وصف المشكلة. يُصنَّف البلاغ عاجلاً إذا كان العمل متوقفاً، وعادياً إذا كان العمل مستمراً.</p>
                </div>
              )}
              {(outageMode || priority === 'عاجل') && <input className={`ticket-compose-input${missingUrgentReason ? ' is-missing' : ''}`} aria-invalid={missingUrgentReason} value={priorityReason} onChange={(event) => setPriorityReason(event.target.value)} aria-label={outageMode ? 'الأعمال المتوقفة' : 'سبب توقف العمل'} placeholder={outageMode ? 'ما الأعمال المتوقفة بسبب العطل؟ (اختياري)' : 'ما سبب توقف العمل؟'} />}
              <details className="fold ticket-compose-fold" open>
                <summary>{outageMode ? 'المبنى والدور (إلزامي) · المكان والمرفقات (اختياري)' : 'المبنى والدور والمكان (إلزامي) · رقم الجهاز والمرفقات (اختياري)'}</summary>
                <div className="ticket-compose-extra">
                  <div>
                    <span className={`ticket-field${missingBuilding ? ' is-missing' : ''}`}><input value={siteBuilding} onChange={(event) => setSiteBuilding(event.target.value)} placeholder="المبنى *" aria-label="المبنى" aria-invalid={missingBuilding} /></span>
                    <span className={`ticket-field${missingFloor ? ' is-missing' : ''}`}><input value={siteFloor} onChange={(event) => setSiteFloor(event.target.value)} placeholder="الدور *" aria-label="الدور" aria-invalid={missingFloor} /></span>
                    <span className={`ticket-field${missingPlace ? ' is-missing' : ''}`}><input value={sitePlace} onChange={(event) => setSitePlace(event.target.value)} placeholder={outageMode ? 'المكان' : 'المكان *'} aria-label="المكان" aria-invalid={missingPlace} /></span>
                    {!outageMode && <input value={deviceNumber} onChange={(event) => setDeviceNumber(event.target.value)} placeholder="رقم الجهاز" aria-label="رقم الجهاز" />}
                  </div>
                  {outageMode && <p className="ticket-compose-hint">المكان يُعبأ بإدارة قسمك، ويمكنك تعديله.</p>}
                  {submitAttempted && !locationComplete && <p className="ticket-compose-hint is-missing" role="alert">{outageMode ? 'المبنى والدور حقول إلزامية.' : 'المبنى والدور والمكان حقول إلزامية.'}</p>}
                  <label className="ticket-compose-file">
                    <span>إرفاق ملفات</span>
                    <small>{ticketFiles.length ? ticketFiles.map((file) => file.name).join('، ') : 'صورة أو PDF، حتى 3 ملفات، أقل من 5 ميغابايت لكل ملف'}</small>
                    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf" multiple onChange={(event) => {
                      const picked = Array.from(event.target.files || [])
                      if (picked.some((file) => file.size > 5 * 1024 * 1024)) {
                        setErrorMsg('حجم المرفق يجب أن يكون أقل من 5 ميغابايت.')
                        event.target.value = ''
                        return
                      }
                      setErrorMsg('')
                      setTicketFiles(picked.slice(0, 3))
                    }} />
                  </label>
                </div>
              </details>
              <div className="ticket-compose-foot">
                <button type="submit" disabled={submitting}>
                  {submitting ? 'جاري الإرسال...' : 'إرسال البلاغ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  )
}
