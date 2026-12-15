'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowDownLeft, Bell, Bot, Check, CircleHelp, Info, LayoutDashboard, LogOut, Menu, Moon, RefreshCw, Sun, Ticket, Wrench, X, MessageSquare, BarChart3, Send
} from 'lucide-react'
import { SanadMark } from '@/components/sanad-mark'
import { TicketFiles } from '@/components/ticket-files'
import { TicketHistory, TicketTools } from '@/components/ticket-tools'
import { PriorityBadge, StatusBadge, StatusLegend, statusTone } from '@/components/status-badge'
import { ticketsOpenedInRange, type AnalyticsRange } from '@/components/performance-panel'
import { AiAssistant } from '@/components/ai-assistant'
import { TicketSearch } from '@/components/ticket-search'
import { TicketConversation } from '@/components/ticket-conversation'
import { ticketStatusPresentation, asRating, departmentLabel, formatTicketNo, greetingStyle, normalizeDigits, ticketNoStyle, ticketNumberMatches } from '@/lib/display'
import { useGreeting } from '@/lib/use-greeting'
import { lateTicketReminderMessage, lateTicketReminderNoticeId } from '@/lib/late-ticket-reminder'
import { criticalOutageTicket, yesCountsByTicket } from '@/lib/outage-confirm'
import { AVAILABILITY, WORK_STATUSES, acceptsNewTicket, closeStale, isActive, isDelayed, sortTickets, staffTicketAction, ticketAction } from '@/lib/workflow'
import { rememberNotices, unseenNotices } from '@/lib/seen-notices'
import { rankSimilar } from '@/lib/similar'
import { DesktopNotifyStatus, notifyDesktop, useNotifyPermission } from '@/lib/desktop-notify'
import { loadTicketThread, readTicketMeta, sendTicketReply, subscribeTicketChanges, visibleProblem } from '@/lib/ticket-thread'
import { loadTicketEvents } from '@/lib/ticket-events'
import { browserSupabase } from '@/lib/supabase-browser'
import { useTheme } from '@/lib/theme'
import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'
import { Ltr } from '@/lib/bidi'

const supabase = browserSupabase()

const STATUSES = WORK_STATUSES

type TechNoticeKind = 'urgent' | 'outage' | 'delayed' | 'assign' | 'return' | 'rating' | 'info'

interface TechNotice {
  id: string
  message: string
  ticketId?: string
  kind: TechNoticeKind
}

function ticketIdFromNoticeId(id: string) {
  const match = id.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/)
  return match?.[1]
}

function inferNoticeKind(id: string, message: string): TechNoticeKind {
  if (id.endsWith('-rated') || message.includes('تقييم')) return 'rating'
  if (message.includes('تعطل قسم') || message.includes('تعطل')) return 'outage'
  if (message.includes('عاجل')) return 'urgent'
  if (message.includes('متأخر')) return 'delayed'
  if (message.includes('أُسند') || id.startsWith('assign-')) return 'assign'
  if (message.includes('ردّ الموظف') || id.startsWith('return-')) return 'return'
  return 'info'
}

function noticeKindLabel(kind: TechNoticeKind) {
  if (kind === 'urgent') return 'عاجل'
  if (kind === 'outage') return 'تعطل'
  if (kind === 'delayed') return 'متأخر'
  if (kind === 'assign') return 'إسناد'
  if (kind === 'return') return 'رد موظف'
  if (kind === 'rating') return 'تقييم'
  return 'تنبيه'
}

interface TicketItem {
  id: string
  title: string
  department: string
  status: string
  ai_resolved: boolean
  created_at: string
  ticket_number?: number | null
  rating?: number
  user_id?: string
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

interface ReplyItem {
  sender: string
  text: string
  time: string
}

export default function TechnicianPage() {
  const { dark, toggle } = useTheme()
  const [menu, setMenu] = useState(false)
  const [loading, setLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [ready, setReady] = useState(false)
  const [activeTab, setActiveTab] = useState('نظرة عامة')
  const [userName, setUserName] = useState('فني الدعم')
  const greeting = useGreeting()
  const [userEmail, setUserEmail] = useState('')
  const [userId, setUserId] = useState('')
  const userIdRef = useRef('')
  const userNameRef = useRef('فني الدعم')
  const [notices, setNotices] = useState<TechNotice[]>([])
  const [noticeUnread, setNoticeUnread] = useState(false)
  const noticeAcked = useRef(new Set<string>())
  const heldNotices = useRef<TechNotice[]>([])
  const [showNotices, setShowNotices] = useState(false)
  const [alertsOn, setAlertsOn] = useState(true)
  const openTicketId = useRef('')
  const seenTickets = useRef<Map<string, { status: string; assigned: string; delayed: boolean; rating?: number | null }> | null>(null)
  const { permission: notifyPermission, request: requestNotify } = useNotifyPermission()
  const [tickets, setTickets] = useState<TicketItem[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [staffNumbers, setStaffNumbers] = useState<Record<string, string>>({})
  const [departments, setDepartments] = useState<Record<string, string>>({})
  const [workerNumber, setWorkerNumber] = useState('')
  const [refreshNotice, setRefreshNotice] = useState('')
  const [filter, setFilter] = useState<'الكل' | 'المنجزة والمغلقة' | (typeof STATUSES)[number]>('الكل')
  const [query, setQuery] = useState('')
  const [ticketNoQuery, setTicketNoQuery] = useState('')
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelectedTicket(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [ticketReplies, setTicketReplies] = useState<ReplyItem[]>([])
  const [replyText, setReplyText] = useState('')
  const [resolutionDraft, setResolutionDraft] = useState('')
  const [savingStatus, setSavingStatus] = useState(false)
  const [actionMsg, setActionMsg] = useState('')
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const noticesMenuRef = useRef<HTMLDivElement>(null)
  useDismissOnOutside(showProfileMenu, profileMenuRef, () => setShowProfileMenu(false))
  useDismissOnOutside(showNotices, noticesMenuRef, () => setShowNotices(false))
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [availability, setAvailability] = useState<(typeof AVAILABILITY)[number]>('متاح')
  const [analyticsRange, setAnalyticsRange] = useState<AnalyticsRange>('30')
  const [analyticsNow, setAnalyticsNow] = useState<number | null>(null)
  const [templates, setTemplates] = useState<Array<{ id: string; body: string }>>([])
  const [events, setEvents] = useState<Array<{ id: string; actor_name: string; from_status: string | null; to_status: string | null; note?: string | null; source?: string | null; created_at: string }>>([])
  const [notes, setNotes] = useState<Array<{ id: string; author_name: string; body: string; created_at: string }>>([])
  const [sanadReplied, setSanadReplied] = useState<Record<string, true>>({})
  const [outageYes, setOutageYes] = useState<Map<string, number>>(new Map())


  const fetchQueue = async (silent = false) => {
    if (!silent) {
      setLoading(true)
      setIsRefreshing(true)
    }
    setRefreshNotice('')
    void closeStale(supabase)

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const [{ data: ticketsData }, { data: profiles }, { data: settings }, { data: templateRows }, { data: sanadReplyRows }, { data: workEvents }, { data: outageVoteRows }] = await Promise.all([
      supabase.from('tickets').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, full_name, department, employee_number'),
      supabase.from('system_settings').select('email_alerts').eq('id', 'main_settings').maybeSingle(),
      supabase.from('reply_templates').select('id, body').order('sort_order', { ascending: true }),
      supabase.from('ticket_events').select('ticket_id, note').ilike('note', 'سند · رد%'),
      supabase.from('ticket_events').select('id, ticket_id, from_status, to_status, note, actor_name, created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(200),
      supabase.from('ticket_events').select('ticket_id, id, actor_name, note, created_at').ilike('note', 'تأكيد تعطل ·%')
    ])
    const marks: Record<string, true> = {}
    ;(sanadReplyRows || []).forEach((row) => { if (row.ticket_id) marks[row.ticket_id] = true })
    setSanadReplied(marks)
    if (templateRows) setTemplates(templateRows)
    const showAlerts = settings?.email_alerts !== false
    setAlertsOn(showAlerts)
    if (ticketsData) {
      const mapped = (ticketsData as TicketItem[]).map((ticket) => {
        const meta = readTicketMeta(ticket.title)
        const storedAssignee = (ticket as TicketItem & { assigned_technician?: string | null }).assigned_technician
        return { ...ticket, title: visibleProblem(meta.problem), assigned_to: storedAssignee || ticket.assigned_to || meta.assigneeId, assigneeName: meta.assigneeName }
      })
      const yesMap = yesCountsByTicket((outageVoteRows || []) as Array<{ ticket_id: string; id: string; actor_name: string; note?: string | null; created_at: string }>)
      setOutageYes(yesMap)
      setTickets(sortTickets(mapped, (ticket) => criticalOutageTicket(ticket, yesMap)))
      const uid = userIdRef.current
      const myName = userNameRef.current
      const previous = seenTickets.current
      const ticketById = new Map(mapped.map((ticket) => [ticket.id, ticket]))
      const workRows = workEvents || []
      const bag: Array<TechNotice & { rank: number }> = []
      const push = (id: string, message: string, rank: number, ticketId?: string, kind?: TechNoticeKind) => {
        if (!id || bag.some((item) => item.id === id || item.message === message)) return
        const twin = heldNotices.current.find((item) => item.message === message && item.id !== id)
        if (twin && noticeAcked.current.has(twin.id)) {
          noticeAcked.current.add(id)
          rememberNotices(uid, [id])
        }
        const resolvedKind = kind || inferNoticeKind(id, message)
        bag.push({
          id,
          message,
          rank,
          ticketId: ticketId || ticketIdFromNoticeId(id),
          kind: resolvedKind,
        })
      }
      const hold = (id: string, message: string, ticketId?: string, kind?: TechNoticeKind) => {
        const item: TechNotice = {
          id,
          message,
          ticketId: ticketId || ticketIdFromNoticeId(id),
          kind: kind || inferNoticeKind(id, message),
        }
        if (!heldNotices.current.some((entry) => entry.id === id || entry.message === message)) heldNotices.current.push(item)
        push(id, message, 1, item.ticketId, item.kind)
      }
      if (showAlerts) {
        mapped.forEach((ticket) => {
          const no = formatTicketNo(ticket.ticket_number)
          const queued = ticket.status === 'مفتوحة' && !ticket.assigned_to && (ticket.priority === 'عاجل' || ticket.is_outage)
          if (queued) {
            const late = isDelayed(ticket)
            push(
              `${ticket.id}-urgent`,
              ticket.is_outage
                ? `بلاغ تعطل قسم ${no}${late ? ' بلا فني منذ أكثر من يوم' : ' بانتظار الاستلام'}.`
                : `بلاغ عاجل ${no}${late ? ' بلا فني منذ أكثر من يوم' : ' بانتظار الاستلام'}.`,
              0,
              ticket.id,
              ticket.is_outage ? 'outage' : 'urgent'
            )
          } else if (isDelayed(ticket)) {
            push(lateTicketReminderNoticeId(ticket.id), lateTicketReminderMessage(ticket.ticket_number), 0, ticket.id, 'delayed')
          }
        })
        workRows.forEach((event) => {
          const ticket = ticketById.get(event.ticket_id)
          if (!ticket || ticket.assigned_to !== uid || !isActive(ticket.status)) return
          const note = event.note || ''
          if (note.startsWith('سند · رد')) return
          const plain = note.replace(/^سند · /, '')
          const no = formatTicketNo(ticket.ticket_number)
          if (plain.startsWith('الفني:')) {
            const named = plain.slice('الفني:'.length).trim()
            if (myName && named && named !== myName) return
            push(`assign-${event.id}`, `أُسند إليك البلاغ ${no}.`, 1, ticket.id, 'assign')
            return
          }
          if (event.from_status === 'بانتظار الموظف' && event.to_status === 'قيد المعالجة' && event.actor_name !== myName) {
            push(`return-${event.id}`, `ردّ الموظف على البلاغ ${no} وعاد للمعالجة.`, 2, ticket.id, 'return')
          }
        })
        heldNotices.current.forEach((item) => push(item.id, item.message, 1, item.ticketId, item.kind))
        if (previous) {
          mapped.forEach((ticket) => {
            const before = previous.get(ticket.id)
            const no = formatTicketNo(ticket.ticket_number)
            const urgent = ticket.priority === 'عاجل' || ticket.is_outage
            if (!before && ticket.status === 'مفتوحة' && urgent && (!ticket.assigned_to || ticket.assigned_to === uid)) {
              notifyDesktop(ticket.is_outage ? `بلاغ تعطل قسم ${no}` : `بلاغ عاجل جديد ${no}`, ticket.title, `${ticket.id}-new`)
              if (ticket.assigned_to === uid) hold(`${ticket.id}-new`, ticket.is_outage ? `بلاغ تعطل قسم ${no} أُسند إليك.` : `بلاغ عاجل جديد ${no} أُسند إليك.`, ticket.id, ticket.is_outage ? 'outage' : 'urgent')
            } else if (before && ticket.assigned_to === uid && before.assigned !== uid) {
              notifyDesktop(`أُسند إليك البلاغ ${no}`, ticket.title, `${ticket.id}-assigned`)
              const match = workRows.find((event) => event.ticket_id === ticket.id && (event.note || '').replace(/^سند · /, '').startsWith('الفني:'))
              hold(match ? `assign-${match.id}` : `${ticket.id}-assigned-now`, `أُسند إليك البلاغ ${no}.`, ticket.id, 'assign')
            } else if (before && ticket.assigned_to === uid && before.status === 'بانتظار الموظف' && ticket.status === 'قيد المعالجة') {
              const related = workRows.filter((event) => event.ticket_id === ticket.id && event.from_status === 'بانتظار الموظف' && event.to_status === 'قيد المعالجة')
              const employeeDid = related.some((event) => event.actor_name !== myName && !(event.note || '').startsWith('سند · رد'))
              const onlyOwn = related.length > 0 && !employeeDid
              if (!onlyOwn) {
                notifyDesktop(`ردّ الموظف على البلاغ ${no}`, ticket.title, `${ticket.id}-reply`)
                const match = related.find((event) => event.actor_name !== myName && !(event.note || '').startsWith('سند · رد'))
                hold(match ? `return-${match.id}` : `${ticket.id}-returned-now`, `ردّ الموظف على البلاغ ${no} وعاد للمعالجة.`, ticket.id, 'return')
              }
            } else if (before && ticket.assigned_to === uid && (before.rating == null || before.rating === undefined) && typeof ticket.rating === 'number' && ticket.rating >= 1) {
              notifyDesktop(`تقييم جديد على البلاغ ${no}`, `${ticket.rating}/5`, `${ticket.id}-rated`)
              hold(`${ticket.id}-rated`, `تقييم جديد على البلاغ ${no}: ${ticket.rating}/5.`, ticket.id, 'rating')
            } else if (before && isDelayed(ticket) && !before.delayed) {
              notifyDesktop(lateTicketReminderMessage(ticket.ticket_number), 'بلا فني منذ أكثر من يوم.', lateTicketReminderNoticeId(ticket.id))
            }
          })
        }
        heldNotices.current = heldNotices.current.slice(-40)
      } else {
        heldNotices.current = []
      }
      seenTickets.current = new Map(mapped.map((ticket) => [ticket.id, { status: ticket.status, assigned: ticket.assigned_to || '', delayed: isDelayed(ticket), rating: ticket.rating ?? null }]))
      const fresh = showAlerts
        ? unseenNotices(uid, bag.sort((a, b) => a.rank - b.rank).map(({ id, message, ticketId, kind }) => ({ id, message, ticketId, kind }))).slice(0, 8)
        : []
      setNotices(fresh)
      setNoticeUnread(fresh.some((item) => !noticeAcked.current.has(item.id)))
    }
    if (profiles) {
      const map: Record<string, string> = {}
      const numberMap: Record<string, string> = {}
      const deptMap: Record<string, string> = {}
      profiles.forEach((person) => {
        map[person.id] = person.full_name || 'موظف'
        if (person.employee_number) numberMap[person.id] = person.employee_number
        deptMap[person.id] = departmentLabel(person.department)
      })
      setNames(map)
      setStaffNumbers(numberMap)
      setDepartments(deptMap)
    }
    if (!silent) {
      setLoading(false)
      setIsRefreshing(false)
    }
  }

  useEffect(() => {
    async function initTechnician() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        window.location.href = '/login'
        return
      }
      userIdRef.current = session.user.id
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
      if (profile.must_change_password) {
        window.location.href = '/login'
        return
      }
      if (profile.role !== 'technician' && profile.role !== 'manager') {
        window.location.href = profile.role === 'admin' ? '/' : '/employee'
        return
      }
      userNameRef.current = profile.full_name || 'فني الدعم'
      setUserName(userNameRef.current)
      setWorkerNumber(profile.employee_number || '')
      setAvailability(profile.availability || 'متاح')
      setReady(true)
      fetchQueue()
    }
    initTechnician()
    const stop = subscribeTicketChanges(supabase, () => {
      fetchQueue(true)
      if (openTicketId.current) {
        loadTicketThread(supabase, openTicketId.current).then((thread) => setTicketReplies(thread.messages))
      }
    })
    return stop
  }, [])

  useEffect(() => {
    openTicketId.current = selectedTicket?.id || ''
  }, [selectedTicket])

  const openTicket = async (ticket: TicketItem) => {
    if (selectedTicket?.id !== ticket.id) {
      setEvents([])
      setNotes([])
      setTicketReplies([])
      setReplyText('')
      setResolutionDraft('')
    }
    setSelectedTicket(ticket)
    setActionMsg('')
    const [history, privateNotes, thread] = await Promise.all([
      loadTicketEvents(supabase, ticket.id),
      supabase.from('ticket_notes').select('id, author_name, body, created_at').eq('ticket_id', ticket.id).order('created_at', { ascending: true }),
      loadTicketThread(supabase, ticket.id)
    ])
    setEvents(history)
    setNotes(privateNotes.data || [])
    setTicketReplies(thread.messages)
    if (thread.error) setActionMsg(thread.error)
  }

  const runTicket = async (action: string, payload: Record<string, string> = {}) => {
    if (!selectedTicket) return
    setSavingStatus(true)
    const result = action === 'status'
      ? await staffTicketAction(supabase, selectedTicket.id, userName, action, payload)
      : await ticketAction(supabase, selectedTicket.id, action, payload)
    setSavingStatus(false)
    if (result.error) { setActionMsg(result.error); return }
    const { data: fresh } = await supabase.from('tickets').select('*').eq('id', selectedTicket.id).maybeSingle()
    if (fresh) {
      const meta = readTicketMeta(fresh.title)
      await openTicket({ ...(fresh as TicketItem), title: visibleProblem(meta.problem), assigned_to: fresh.assigned_technician || null })
    }
    setActionMsg(action === 'claim' ? 'تم استلام البلاغ وإسناده إليك.' : action === 'note' ? 'تم حفظ الملاحظة.' : 'تم حفظ الإجراء.')
    fetchQueue(true)
  }

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!replyText.trim() || !selectedTicket) return
    const text = replyText.trim()
    setReplyText('')
    setActionMsg('')

    const result = await sendTicketReply(supabase, selectedTicket.id, userName, text)
    if (result.error) {
      setActionMsg(result.error)
      return
    }
    const thread = await loadTicketThread(supabase, selectedTicket.id)
    setTicketReplies(thread.messages)
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  const ticketMatchesQuery = (ticket: TicketItem) => {
    if (!ticketNumberMatches(ticket.ticket_number, ticketNoQuery)) return false
    const term = normalizeDigits(query).trim().toLowerCase()
    const plainTerm = term.replace(/#/g, '')
    if (plainTerm && /^\d+$/.test(plainTerm)) return ticketNumberMatches(ticket.ticket_number, plainTerm)
    if (!term) return true
    const requester = (ticket.user_id && names[ticket.user_id]) || ''
    const requesterNo = (ticket.user_id && staffNumbers[ticket.user_id]) || ''
    const requesterDept = (ticket.user_id && departments[ticket.user_id]) || ''
    const worker = ticket.assigneeName || (ticket.assigned_to ? (names[ticket.assigned_to] || '') : '')
    const workerNo = ticket.assigned_to ? (staffNumbers[ticket.assigned_to] || '') : ''
    const text = normalizeDigits([ticket.title, ticket.status, requester, requesterNo, requesterDept, worker, workerNo].join(' ')).toLowerCase()
    return text.includes(term) || (plainTerm !== term && text.includes(plainTerm))
  }

  const visibleTickets = useMemo(() => {
    return tickets.filter((ticket) => {
      const statusOk = filter === 'الكل' || (filter === 'المنجزة والمغلقة' ? (ticket.status === 'منجزة' || ticket.status === 'مغلقة') : ticket.status === filter)
      return statusOk && ticketMatchesQuery(ticket)
    })
  }, [tickets, filter, query, ticketNoQuery, names, staffNumbers, departments])

  const myTickets = useMemo(() => {
    return tickets.filter((ticket) => ticket.assigned_to === userId && isActive(ticket.status) && ticketMatchesQuery(ticket))
  }, [tickets, userId, query, ticketNoQuery, names, staffNumbers, departments])

  const openCount = tickets.filter((ticket) => ticket.status === 'مفتوحة').length
  const progressCount = tickets.filter((ticket) => ticket.status === 'قيد المعالجة').length
  const myCount = tickets.filter((ticket) => ticket.assigned_to === userId && isActive(ticket.status)).length
  const delayedCount = tickets.filter((ticket) => isDelayed(ticket)).length
  const urgentOpen = tickets.filter((ticket) => ticket.status === 'مفتوحة' && !ticket.assigned_to && (ticket.priority === 'عاجل' || ticket.is_outage)).length
  const doneCount = tickets.filter((ticket) => ticket.status === 'منجزة' || ticket.status === 'مغلقة').length
  const totalTickets = tickets.length

  useEffect(() => { setAnalyticsNow(Date.now()) }, [])
  const myAnalyticsTickets = useMemo(() => {
    const mine = tickets.filter((ticket) => ticket.assigned_to === userId)
    if (analyticsNow === null || analyticsRange === 'all') return mine
    return ticketsOpenedInRange(mine, analyticsRange, analyticsNow)
  }, [tickets, userId, analyticsRange, analyticsNow])
  const statusStats = useMemo(() => {
    return STATUSES.map((status) => ({
      label: status,
      count: myAnalyticsTickets.filter((ticket) => ticket.status === status).length
    }))
  }, [myAnalyticsTickets])
  const finishedInPeriod = myAnalyticsTickets.filter((ticket) => ticket.status === 'منجزة' || ticket.status === 'مغلقة').length
  const stillMine = tickets.filter((ticket) => ticket.assigned_to === userId && isActive(ticket.status)).length
  const myActiveOverview = useMemo(
    () => tickets.filter((ticket) => ticket.assigned_to === userId && isActive(ticket.status)),
    [tickets, userId]
  )
  const ratingValues = myAnalyticsTickets.flatMap((ticket) => typeof ticket.rating === 'number' && ticket.rating >= 1 && ticket.rating <= 5 ? [ticket.rating] : [])
  const averageRating = ratingValues.length ? (ratingValues.reduce((sum, value) => sum + value, 0) / ratingValues.length).toFixed(1) : null

  const initials = userName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('') || 'ف'

  const workerName = (ticket: TicketItem) => {
    if (ticket.assigneeName) return ticket.assigneeName
    if (!ticket.assigned_to) return 'بانتظار فني'
    if (ticket.assigned_to === userId) return userName
    return names[ticket.assigned_to] || 'فني الدعم'
  }

  const similarSolved = useMemo(() => {
    if (!selectedTicket || !isActive(selectedTicket.status)) return []
    const solved = tickets.filter((ticket) => ticket.id !== selectedTicket.id && (ticket.status === 'منجزة' || ticket.status === 'مغلقة') && (ticket.resolution || '').trim().length >= 3)
    return rankSimilar(selectedTicket.title, solved, (ticket) => ticket.title, 3, 0.25)
  }, [selectedTicket, tickets])
  const raiserName = (ticket: TicketItem) => ticket.user_id ? (names[ticket.user_id] || 'موظف') : 'غير معروف'
  const raiserDept = (ticket: TicketItem) => ticket.user_id ? (departments[ticket.user_id] || 'غير محدد') : 'غير محدد'

  const goTickets = (nextFilter: 'الكل' | 'المنجزة والمغلقة' | (typeof STATUSES)[number] = 'الكل') => {
    setFilter(nextFilter)
    setActiveTab('البلاغات')
    setMenu(false)
  }

  const saveAvailability = async (next: (typeof AVAILABILITY)[number]) => {
    if (next === availability) return
    const previous = availability
    setAvailability(next)
    const saved = await supabase.from('profiles').update({ availability: next }).eq('id', userId)
    if (saved.error) { setAvailability(previous); setRefreshNotice('تعذّر حفظ حالتك: ' + saved.error.message) }
    else setRefreshNotice(next === 'متاح' ? 'تم تحديث حالتك إلى: متاح.' : next === 'مشغول' ? 'حالتك مشغول. البلاغات التي بيديك تبقى، والجديدة لا تُسند إليك.' : 'حالتك خارج الدوام. غيّرها قبل استلام بلاغ أو تغيير حالته.')
  }

  if (!ready) return <main className="app-shell" style={{ minHeight: '100vh' }} aria-busy="true" />

  return (
    <main dir="rtl" className="app-shell sanad-portal-modern-v20251203">
      {menu && <button aria-label="إغلاق القائمة" className="mobile-scrim" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div>
          <div className="brand">
            <div className="brand-mark"><SanadMark size={34} /></div>
            <div><strong>سند</strong><small>منصة الدعم الفني</small></div>
            <button className="icon-btn mobile-close" aria-label="إغلاق القائمة" onClick={() => setMenu(false)}><X /></button>
          </div>
          <div className="workspace">
            <div><span className="workspace-dot" /><span>بوابة فني الدعم</span></div>
          </div>
          <nav className="nav">
            <p>لوحة التحكم</p>
            <Nav icon={<LayoutDashboard />} label="نظرة عامة" active={activeTab === 'نظرة عامة'} onClick={() => { setActiveTab('نظرة عامة'); setMenu(false) }} />
            <Nav icon={<Bot />} label="اسأل سند" active={activeTab === 'اسأل سند'} onClick={() => { setActiveTab('اسأل سند'); setMenu(false) }} />
            <Nav icon={<Ticket />} label="البلاغات" badge={openCount.toString()} active={activeTab === 'البلاغات'} onClick={() => goTickets('الكل')} />
            <p className="nav-label">المتابعة</p>
            <Nav icon={<Wrench />} label="بلاغاتي" badge={myCount.toString()} active={activeTab === 'بلاغاتي'} onClick={() => { setActiveTab('بلاغاتي'); setMenu(false) }} />
            <Nav icon={<BarChart3 />} label="التحليلات" active={activeTab === 'التحليلات'} onClick={() => { setActiveTab('التحليلات'); setMenu(false) }} />
          </nav>
        </div>
        <div style={{ padding: '16px', borderTop: '1px solid var(--border)' }}>
          <button onClick={handleLogout} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: 'none', borderRadius: '10px', padding: '12px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer' }}>
            <LogOut size={16} />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="فتح القائمة" onClick={() => setMenu(true)}><Menu /></button>
          <div className="breadcrumbs"><span>لوحة الفني</span> <b>/</b> <strong>{activeTab}</strong></div>
          <div className="top-actions">
            <div ref={noticesMenuRef} style={{ position: 'relative' }}>
              <button className="icon-btn" aria-label={notices.length ? `التنبيهات، ${notices.length}` : 'التنبيهات'} onClick={() => { const next = !showNotices; if (next) { notices.forEach((item) => noticeAcked.current.add(item.id)); rememberNotices(userId, notices.map((item) => item.id)); setNoticeUnread(false) } setShowNotices(next); setShowProfileMenu(false) }} title="التنبيهات">
                <Bell />
                {notices.length > 0 && <span className="bell-count">{notices.length}</span>}
              </button>
              {showNotices && (
                <div className="tech-alerts-menu">
                  <strong>تنبيهات العمل</strong>
                  <DesktopNotifyStatus permission={notifyPermission} onEnable={requestNotify} />
                  {notices.length === 0 ? (
                    <p className="alerts-empty">{alertsOn ? 'لا توجد تنبيهات جديدة.' : 'تنبيهات البوابة متوقفة من إعدادات النظام.'}</p>
                  ) : notices.map((notice) => {
                    const ticket = notice.ticketId ? tickets.find((item) => item.id === notice.ticketId) : undefined
                    const ticketNo = ticket ? formatTicketNo(ticket.ticket_number) : (notice.message.match(/#\d+/)?.[0] || '')
                    if (!ticket) {
                      return (
                        <p key={notice.id} className="tech-notice-static">
                          <span className={`tech-notice-tag tech-notice-tag--${notice.kind}`}>{noticeKindLabel(notice.kind)}</span>
                          <span className="tech-notice-text">{notice.message}</span>
                        </p>
                      )
                    }
                    return (
                      <button
                        key={notice.id}
                        type="button"
                        className={`tech-notice-item tech-notice-item--${notice.kind}`}
                        onClick={() => {
                          setShowNotices(false)
                          void openTicket(ticket)
                        }}
                      >
                        <span className={`tech-notice-tag tech-notice-tag--${notice.kind}`}>{noticeKindLabel(notice.kind)}</span>
                        {ticketNo && ticketNo !== '—' ? <span className="tech-notice-no" dir="ltr">{ticketNo}</span> : null}
                        <span className="tech-notice-text">{notice.message}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            <button className="icon-btn" aria-label="المساعدة" onClick={() => setShowHelpModal(true)} title="معلومات النظام"><CircleHelp /></button>
            <button className="theme-toggle" aria-label="تبديل المظهر" onClick={toggle}>{dark ? <Sun /> : <Moon />}</button>
            <div ref={profileMenuRef} style={{ position: 'relative' }}>
              <div className="top-avatar" onClick={() => { setShowProfileMenu(!showProfileMenu); setShowNotices(false) }} style={{ cursor: 'pointer', userSelect: 'none' }} title="الحساب">{initials}</div>
              {showProfileMenu && (
                <div style={{ position: 'absolute', left: 0, top: '45px', background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.15)', width: '220px', zIndex: 100, padding: '12px' }}>
                  <div style={{ paddingBottom: '10px', borderBottom: `1px solid ${'var(--border)'}`, marginBottom: '8px' }}>
                    <strong style={{ display: 'block', fontSize: '13px', color: 'var(--text)' }}>{userName}</strong>
                    {workerNumber && <small style={{ display: 'block', fontSize: '12px', color: '#94a3b8' }}>رقم الموظف: <Ltr as="b" style={{ color: '#7c3aed', fontWeight: 800 }}>{workerNumber}</Ltr></small>}
                    <Ltr as="small" style={{ display: 'block', color: '#94a3b8', fontSize: '11px', wordBreak: 'break-all' }}>{userEmail}</Ltr>
                  </div>
                  <button onClick={handleLogout} style={{ width: '100%', textAlign: 'right', background: 'transparent', border: 'none', color: '#ef4444', padding: '8px', fontSize: '13px', cursor: 'pointer', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}><LogOut size={14} /> تسجيل الخروج</button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="page-wrap">
          <div className="page-heading tech-heading">
            <div>
              <p className="day-greeting" style={greetingStyle}>{greeting}، {userName}</p>
              <div className="eyebrow">بوابة فني الدعم</div>
              <h1>
                {activeTab === 'اسأل سند' ? 'اسأل سند' :
                  activeTab === 'البلاغات' ? 'البلاغات' :
                  activeTab === 'بلاغاتي' ? 'بلاغاتي' :
                  activeTab === 'التحليلات' ? 'تحليلات البلاغات' : 'نظرة عامة'}
              </h1>
            </div>
            <div className="tech-heading-tools">
              <div className="availability" role="group" aria-label="حالة الفني">
                <span>حالتي</span>
                <div className="availability-switch">
                  {AVAILABILITY.map((item) => (
                    <button key={item} type="button" data-state={item} aria-pressed={availability === item} onClick={() => { void saveAvailability(item) }}>{item}</button>
                  ))}
                </div>
              </div>
              <button className="primary-btn" onClick={() => fetchQueue()} disabled={isRefreshing} style={{ background: '#8b5cf6', color: '#fff' }}>
                <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} /> {isRefreshing ? 'جاري التحديث...' : 'تحديث البيانات'}
              </button>
            </div>
          </div>
          {refreshNotice && <p className="tech-refresh-note">{refreshNotice}</p>}

          {activeTab === 'اسأل سند' && (
            <div className="ask-sanad">
              <AiAssistant supabase={supabase} mode="technician" onTicketsChanged={() => { void fetchQueue(true) }} />
            </div>
          )}

          {activeTab === 'نظرة عامة' && (
            <>
              <div className="stats-grid">
                <Stat icon={<Ticket />} label="البلاغات المفتوحة" value={openCount.toString()} sub="بانتظار فني" onClick={() => goTickets('مفتوحة')} />
                <Stat icon={<Wrench />} label="بلاغاتي" value={myCount.toString()} sub="مُسندة إليك" onClick={() => { setActiveTab('بلاغاتي'); setMenu(false) }} />
                <Stat icon={<Check />} label="المنجزة والمغلقة" value={doneCount.toString()} sub="انتهى العمل عليها" onClick={() => goTickets('المنجزة والمغلقة')} />
                <Stat icon={<Activity />} label="إجمالي البلاغات" value={totalTickets.toString()} sub="كل البلاغات المسجلة" onClick={() => goTickets('الكل')} />
              </div>
              {myActiveOverview.length > 0 && (
                <section className="panel users-panel" style={{ marginBottom: '20px' }}>
                  <PanelHeader icon={<Wrench />} title="بلاغاتك النشطة" action="" />
                  <p style={{ margin: '0 0 12px', fontSize: '13px', color: 'var(--text-muted)' }}>المُسندة إليك ولم تُغلق بعد.</p>
                  <div className="table-scroll">
                    <table className="tech-queue">
                      <thead>
                        <tr>
                          <th>رقم البلاغ</th>
                          <th>المشكلة</th>
                          <th>الأهمية</th>
                        </tr>
                      </thead>
                      <tbody>
                        {myActiveOverview.map((ticket) => (
                          <tr key={ticket.id} onClick={() => openTicket(ticket)} style={{ cursor: 'pointer' }}>
                            <td><span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(ticket.ticket_number)}</span></td>
                            <td className="tech-queue-problem-cell">
                              <p className="tech-queue-problem" dir="rtl">{ticket.title}</p>
                            </td>
                            <td><PriorityBadge priority={ticket.priority} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
              <div className="dashboard-grid">
                <section className="panel copilot">
                  <PanelHeader icon={<Wrench />} title="من أين تبدأ" action="" />
                  <div className="copilot-status">
                    <div className="ai-orb"><Ticket /></div>
                    <div>
                      <strong>{openCount > 0 ? 'توجد بلاغات في قائمة الانتظار' : 'لا توجد بلاغات في قائمة الانتظار'}</strong>
                      {openCount > 0 ? (
                        <p>
                          {`البلاغات المفتوحة: ${openCount} (العاجلة منها: ${urgentOpen}). قيد المعالجة: ${progressCount}.`}
                          {delayedCount > 0 ? ` البلاغات المتأخرة: ${delayedCount}.` : ' تعطل الأقسام أولاً، ثم العاجل، ثم الأقدم.'}
                        </p>
                      ) : (
                        <p>{myCount > 0 ? `ما زال بيدك ${myCount} بلاغاً نشطاً.` : 'لا توجد بلاغات مُسندة إليك حالياً.'}</p>
                      )}
                    </div>
                  </div>
                  {openCount > 0 ? (
                    <div className="suggestion">
                      <div className="suggestion-icon"><Ticket /></div>
                      <div>
                        <b>البلاغات التالية في الطابور</b>
                        <p>افتح قائمة الانتظار لاستلام بلاغ أو متابعته.</p>
                        <button className="text-btn" onClick={() => goTickets('مفتوحة')}>فتح قائمة الانتظار <ArrowDownLeft /></button>
                      </div>
                    </div>
                  ) : (
                    <div className="suggestion">
                      <div className="suggestion-icon"><Wrench /></div>
                      <div>
                        <b>تابع ما بيدك</b>
                        <p>راجع بلاغاتك المُسندة إليك من تبويب بلاغاتي.</p>
                        <button type="button" className="text-btn" onClick={() => { setActiveTab('بلاغاتي'); setMenu(false) }}>بلاغاتي ({myCount}) <ArrowDownLeft /></button>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {activeTab === 'التحليلات' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <section className="panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <PanelHeader icon={<BarChart3 />} title="بلاغاتي حسب الحالة" action="" />
                    <p style={{ margin: '6px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>{myAnalyticsTickets.length} بلاغ أُسند إليك في الفترة.</p>
                  </div>
                  <div className="availability-switch" role="group" aria-label="فترة التحليلات">
                    {([['7', 'آخر 7 أيام'], ['30', 'آخر 30 يوماً'], ['all', 'كل الفترات']] as const).map(([value, label]) => (
                      <button key={value} type="button" aria-pressed={analyticsRange === value} onClick={() => setAnalyticsRange(value)}>{label}</button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginTop: '16px' }}>
                  <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '12px 14px' }}><small style={{ color: 'var(--text-muted)', fontWeight: 700 }}>أنجز في الفترة</small><strong style={{ display: 'block', fontSize: '22px', marginTop: '4px' }}>{finishedInPeriod}</strong></div>
                  <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '12px 14px' }}><small style={{ color: 'var(--text-muted)', fontWeight: 700 }}>ما زال بيدك</small><strong style={{ display: 'block', fontSize: '22px', marginTop: '4px' }}>{stillMine}</strong><small style={{ color: 'var(--text-muted)' }}>العمل الحالي، لا يتبع الفترة</small></div>
                  <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '12px 14px' }}><small style={{ color: 'var(--text-muted)', fontWeight: 700 }}>متوسط التقييم</small><strong style={{ display: 'block', fontSize: '22px', marginTop: '4px' }}>{averageRating === null ? '—' : `${averageRating} من 5`}</strong><small style={{ color: 'var(--text-muted)' }}>{ratingValues.length ? `من ${ratingValues.length} تقييم في الفترة` : 'لا تقييم في الفترة'}</small></div>
                </div>
                <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {myAnalyticsTickets.length > 0 ? statusStats.map((stat) => (
                    <ProgressBar key={stat.label} label={stat.label} count={stat.count} total={myAnalyticsTickets.length} color={statusTone(stat.label).color} />
                  )) : (
                    <div style={{ textAlign: 'center', opacity: 0.6, padding: '20px' }}>لا توجد بلاغات مسندة إليك في هذه الفترة.</div>
                  )}
                </div>
              </section>
            </div>
          )}

          {activeTab === 'بلاغاتي' && (
            <section className="panel users-panel">
              <div className="users-header">
                <div>
                  <PanelHeader icon={<Wrench />} title="بلاغاتي" action="" />
                  <p>المُسندة إليك ولم تنتهِ.</p>
                </div>
                <TicketSearch number={ticketNoQuery} onNumber={setTicketNoQuery} text={query} onText={setQuery} textLabel="بحث في بلاغاتي" textPlaceholder="ابحث ضمن بلاغاتي" />
              </div>
              <TicketTable
                loading={loading}
                tickets={myTickets}
                names={names}
                numbers={staffNumbers}
                departments={departments}
                onOpen={openTicket}
                showStatus
                emptyText={query.trim() || ticketNoQuery.trim() ? 'لا توجد بلاغات مطابقة.' : 'لا توجد بلاغات مُسندة إليك حالياً.'}
                sanadReplied={sanadReplied}
                outageYes={outageYes}
              />
            </section>
          )}

          {activeTab === 'البلاغات' && (
            <section className="panel users-panel">
              <div className="users-header">
                <TicketSearch number={ticketNoQuery} onNumber={setTicketNoQuery} text={query} onText={setQuery} textLabel="بحث في البلاغات" textPlaceholder="ابحث في البلاغات..." />
              </div>
              <div className="tabs">
                {(['الكل', 'مفتوحة', 'قيد المعالجة', 'بانتظار الموظف', 'المنجزة والمغلقة'] as const).map((item) => (
                  <button key={item} type="button" onClick={() => setFilter(item)} className={filter === item ? 'tab-active' : ''}>{item}</button>
                ))}
              </div>
              <TicketTable loading={loading} tickets={visibleTickets} names={names} numbers={staffNumbers} departments={departments} onOpen={openTicket} showStatus={filter === 'الكل'} emptyText={query.trim() || ticketNoQuery.trim() || filter !== 'الكل' ? 'لا توجد بلاغات مطابقة.' : 'لا توجد بلاغات مسجلة حالياً.'} sanadReplied={sanadReplied} outageYes={outageYes} />
            </section>
          )}
        </div>
      </section>

      {showHelpModal && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHelpModal(false) }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--surface)', border: `1px solid ${'var(--border)'}`, borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '420px', boxShadow: '0 25px 50px rgba(0,0,0,0.5)', color: 'var(--text)' }}>
            <div className="modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}><Info size={20} color="#8b5cf6" /> حول لوحة الفني</h3>
              <button onClick={() => setShowHelpModal(false)} aria-label="إغلاق" title="إغلاق" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            <p style={{ color: '#94a3b8', fontSize: '14px', lineHeight: '1.6', margin: '0 0 1rem' }}>استلم البلاغ ليُسند إليك، واكتب الحل قبل إنجازه.</p>
            <div style={{ marginBottom: '1.5rem' }}><StatusLegend /></div>
            <button onClick={() => setShowHelpModal(false)} style={{ width: '100%', background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px', fontWeight: '600', cursor: 'pointer' }}>إغلاق</button>
          </div>
        </div>
      )}

      {selectedTicket && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedTicket(null) }} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="tech-sheet" role="dialog" aria-modal="true" aria-labelledby="tech-ticket-title">
            <div className="tech-sheet-head">
              <div>
                <div className="tech-sheet-kicker">
                  <span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(selectedTicket.ticket_number)}</span>
                  <StatusBadge status={selectedTicket.status} reopenReason={selectedTicket.reopen_reason} />
                  {asRating(selectedTicket.rating) !== null && <span className="tech-sheet-rate">التقييم {asRating(selectedTicket.rating)}/5</span>}
                </div>
                <h3 id="tech-ticket-title">{selectedTicket.title}</h3>
              </div>
              <button type="button" className="tech-sheet-close" onClick={() => setSelectedTicket(null)} aria-label="إغلاق" title="إغلاق"><X size={18} /></button>
            </div>
            <div className="tech-sheet-body">
            <div className="ticket-meta">
              <div>
                <b>مقدّم البلاغ</b>
                <span>{raiserName(selectedTicket)}</span>
                <small>رقم الموظف <Ltr as="b" style={{ color: '#7c3aed' }}>{selectedTicket.user_id ? (staffNumbers[selectedTicket.user_id] || '—') : '—'}</Ltr></small>
              </div>
              <div>
                <b>يعمل عليها</b>
                <span>{workerName(selectedTicket)}</span>
              </div>
            </div>
            {actionMsg && <p style={{ fontSize: '13px', margin: '0 0 10px', color: actionMsg.startsWith('تم') ? '#10b981' : '#ef4444' }}>{actionMsg}</p>}
            <TicketTools ticket={selectedTicket} actor="technician" userId={userId} department="" technicians={[]} events={events} notes={notes} busy={savingStatus} resolutionDraft={resolutionDraft} showRating claimHint={selectedTicket.status === 'مفتوحة' && !selectedTicket.assigned_to && !acceptsNewTicket(availability) ? `حالتك ${availability}. البلاغات الجديدة لا تُسند إليك حتى تعود متاحاً.` : ''} onRun={runTicket} onOutageChanged={() => selectedTicket && openTicket(selectedTicket)} problemText={selectedTicket.title} />
            {similarSolved.length > 0 && (
              <details className="fold" style={{ border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '10px', padding: '10px 12px', margin: '0 0 12px' }}>
                <summary>حلول بلاغات مشابهة ({similarSolved.length})</summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                  {similarSolved.map((ticket) => (
                    <div key={ticket.id} style={{ background: 'var(--field)', borderRadius: '8px', padding: '8px 10px', fontSize: '12px', lineHeight: 1.7 }}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'baseline', flexWrap: 'wrap' }}>
                        <span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(ticket.ticket_number)}</span>
                        <b>{ticket.title}</b>
                        <span style={{ color: '#94a3b8' }}>{ticket.fault_type || ''} · {workerName(ticket)}</span>
                      </div>
                      <p style={{ margin: '4px 0 6px' }}><b style={{ color: '#059669' }}>الحل: </b>{ticket.resolution}</p>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {selectedTicket.assigned_to === userId && (
                          <button type="button" onClick={() => setResolutionDraft(ticket.resolution || '')} style={{ background: 'transparent', color: 'inherit', border: '1px solid #c4b5fd', borderRadius: '8px', padding: '4px 10px', cursor: 'pointer', fontSize: '12px' }}>نسخه إلى خانة الحل</button>
                        )}
                        <button type="button" onClick={() => setReplyText(ticket.resolution || '')} style={{ background: 'transparent', color: 'inherit', border: '1px solid #c4b5fd', borderRadius: '8px', padding: '4px 10px', cursor: 'pointer', fontSize: '12px' }}>استخدامه في الرد</button>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}
            {selectedTicket.status !== 'مغلقة' && selectedTicket.status !== 'ملغاة' && (
              <AiAssistant key={selectedTicket.id} supabase={supabase} mode="technician" compact ticketId={selectedTicket.id} onTicketsChanged={() => { void fetchQueue(true); void openTicket(selectedTicket) }} />
            )}
            <div className="ticket-reply">
              <h4 style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px' }}><MessageSquare size={16} /> الرد على الموظف</h4>
              <p className="ticket-reply-note">{selectedTicket.status === 'مغلقة' || selectedTicket.status === 'ملغاة' ? 'سجل الردود مع مقدّم البلاغ.' : 'هذه الرسالة تصل لمقدّم البلاغ. صندوق سند فوق لتنفيذ الإجراء بكلامك.'}</p>
              <TicketConversation requester={raiserName(selectedTicket)} problem={selectedTicket.title} messages={ticketReplies} />
              {(selectedTicket.status === 'مغلقة' || selectedTicket.status === 'ملغاة') ? (
                <p style={{ fontSize: '12px', color: '#94a3b8', margin: 0 }}>البلاغ {ticketStatusPresentation(selectedTicket.status, selectedTicket.reopen_reason)}، ولا يمكن إضافة ردود عليه.</p>
              ) : <>
              {templates.length > 0 && (
                <select aria-label="رد جاهز" value="" onChange={(event) => { if (event.target.value) setReplyText(event.target.value) }} style={{ marginBottom: '8px', background: 'var(--field)', color: 'inherit', width: '100%', border: '1px solid #c4b5fd', borderRadius: '8px', padding: '8px' }}>
                  <option value="">اختر رداً جاهزاً</option>
                  {templates.map((item) => <option key={item.id} value={item.body}>{item.body}</option>)}
                </select>
              )}
              <form onSubmit={handleSendReply} style={{ display: 'flex', gap: '8px' }}>
                <input aria-label="الرد" type="text" value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="اكتب ردك على الموظف..." style={{ flex: 1, background: 'var(--field)', border: `1px solid ${'var(--field-border)'}`, borderRadius: '10px', padding: '10px 12px', color: 'var(--text)', outline: 'none', fontSize: '13px' }} />
                <button type="submit" className="primary-btn" style={{ padding: '0 14px' }}><Send size={16} style={{ transform: 'rotate(180deg)' }} /></button>
              </form>
              </>}
            </div>
            <TicketHistory events={events} />
            <div style={{ marginTop: '1rem' }}><TicketFiles ticketId={selectedTicket.id} canUpload={selectedTicket.status !== 'ملغاة'} /></div>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

function TicketTable({ loading, tickets, names, numbers, departments, onOpen, showStatus, emptyText, sanadReplied, outageYes }: { loading: boolean; tickets: TicketItem[]; names: Record<string, string>; numbers?: Record<string, string>; departments?: Record<string, string>; onOpen: (ticket: TicketItem) => void; showStatus?: boolean; emptyText?: string; sanadReplied?: Record<string, true>; outageYes?: Map<string, number> }) {
  if (loading) return <div className="skeleton-list" aria-label="جاري التحميل">{[0, 1, 2, 3].map((item) => <div key={item} className="skeleton-row" />)}</div>
  if (tickets.length === 0) return <div className="empty-state">{emptyText || 'لا توجد بلاغات مسجلة حالياً.'}</div>
  return (
    <div className="tech-queue-wrap">
      <table className="tech-queue">
        <colgroup>
          <col className="tech-queue-col-no" />
          <col className="tech-queue-col-problem" />
          <col className="tech-queue-col-requester" />
          {showStatus && <col className="tech-queue-col-status" />}
          <col className="tech-queue-col-priority" />
        </colgroup>
        <thead>
          <tr>
            <th>رقم البلاغ</th>
            <th>المشكلة</th>
            <th>مقدّم البلاغ</th>
            {showStatus && <th>الحالة</th>}
            <th>الأهمية</th>
          </tr>
        </thead>
        <tbody>
          {tickets.map((ticket) => {
            const requester = ticket.user_id ? (names[ticket.user_id] || 'موظف') : 'غير معروف'
            const requesterDept = ticket.affected_department || (ticket.user_id ? (departments?.[ticket.user_id] || '') : '')
            const late = isDelayed(ticket)
            const number = ticket.user_id ? numbers?.[ticket.user_id] : ''
            const deptLabel = requesterDept && requesterDept !== 'غير محدد' ? requesterDept : ''
            return (
              <tr key={ticket.id} className={late ? 'tech-queue-row--late' : undefined} onClick={() => onOpen(ticket)}>
                <td className="tech-queue-no-cell"><span className="ticket-no" style={ticketNoStyle}>{formatTicketNo(ticket.ticket_number)}</span></td>
                <td className="tech-queue-problem-cell">
                  <p className="tech-queue-problem" dir="rtl">{ticket.title}</p>
                  {(ticket.is_outage || ticket.is_private || late || sanadReplied?.[ticket.id]) && (
                    <span className="tech-queue-tags">
                      {ticket.is_outage && <span className="tech-queue-tag tech-queue-tag--outage">بلاغ قسم</span>}
                      {criticalOutageTicket(ticket, outageYes || new Map()) && <span className="tech-queue-tag tech-queue-tag--critical">فائق الأهمية</span>}
                      {ticket.is_private && <span className="tech-queue-tag">خاص</span>}
                      {late && <span className="tech-queue-tag tech-queue-tag--late">متأخر</span>}
                      {sanadReplied?.[ticket.id] && <span className="sanad-reply-mark">رد بسند</span>}
                    </span>
                  )}
                </td>
                <td className="tech-queue-requester-cell">
                  <div className="tech-queue-requester">
                    <span className="tech-queue-requester-line">
                      <b>{requester}</b>
                      {deptLabel ? <span className="tech-queue-requester-dept">{deptLabel}</span> : null}
                    </span>
                    {number ? <span className="tech-queue-requester-no" dir="ltr">{number}</span> : null}
                  </div>
                </td>
                {showStatus && <td className="tech-queue-pill-cell"><StatusBadge status={ticket.status} reopenReason={ticket.reopen_reason} /></td>}
                <td className="tech-queue-pill-cell"><PriorityBadge priority={ticket.priority} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Nav({ icon, label, active, badge, onClick }: { icon: React.ReactNode; label: string; active?: boolean; badge?: string; onClick: () => void }) {
  return <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}>{icon}<span>{label}</span>{badge && <em>{badge}</em>}</button>
}

function PanelHeader({ icon, title }: { icon: React.ReactNode; title: string; action?: string }) {
  return <div className="panel-header"><div className="panel-title"><span>{icon}</span><h2>{title}</h2></div></div>
}

function Stat({ icon, label, value, sub, onClick }: { icon: React.ReactNode; label: string; value: string; sub: string; onClick: () => void }) {
  return <button type="button" className="stat-card" onClick={onClick} aria-label={`${label}: ${value}. ${sub}`}><div className="stat-icon">{icon}</div><span className="stat-delta up">{sub}</span><small>{label}</small><strong>{value}</strong></button>
}

function ProgressBar({ label, count, total, color }: { label: string; count: number; total: number; color: string }) {
  const width = total > 0 ? Math.round((count / total) * 100) : 0
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}><span>{label}</span><b>العدد: {count}</b></div>
      <div style={{ width: '100%', height: '8px', background: 'rgba(139, 92, 246, 0.1)', borderRadius: '4px', overflow: 'hidden' }}>
        <div style={{ width: `${width}%`, height: '100%', background: color, borderRadius: '4px' }} />
      </div>
    </div>
  )
}
