import { formatTicketNo } from '@/lib/display'

/** Stable in-app notice id: one late-ticket reminder per ticket per calendar day. */
export function lateTicketReminderNoticeId(ticketId: string, at: Date = new Date()) {
  const y = at.getFullYear()
  const m = String(at.getMonth() + 1).padStart(2, '0')
  const d = String(at.getDate()).padStart(2, '0')
  return `${ticketId}-late-${y}-${m}-${d}`
}

export function lateTicketReminderMessage(ticketNumber?: number | null) {
  const no = formatTicketNo(ticketNumber)
  return `بلاغ متأخر ${no} بلا فني منذ أكثر من يوم.`
}