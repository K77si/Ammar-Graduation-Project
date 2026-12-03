'use client'

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import {
  employeeMayVote,
  headNeedsOutageReview,
  tallyOutageVotes,
  type OutageVoteKind
} from '@/lib/outage-confirm'
import { departmentLabel } from '@/lib/display'
import { browserSupabase } from '@/lib/supabase-browser'

type EventRow = { id: string; actor_name: string; note?: string | null; created_at: string }
type TicketBits = {
  id: string
  is_outage?: boolean | null
  affected_department?: string | null
  status: string
  user_id?: string | null
}

type Props = {
  ticket: TicketBits
  role: string
  userId: string
  department: string
  isHead: boolean
  events: EventRow[]
  onChanged: () => void | Promise<void>
  showStaffSummary?: boolean
}

async function authToken() {
  const { data } = await browserSupabase().auth.getSession()
  return data.session?.access_token || ''
}

async function authPost(path: string, body: Record<string, string>, token: string) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body)
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) return { error: (data as { error?: string }).error || 'تعذّر حفظ الاختيار.' }
  return { error: '' }
}

export function OutageConfirmPanel({ ticket, role, userId, department, isHead, events, onChanged, showStaffSummary }: Props) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [summary, setSummary] = useState('')
  const [summaryBusy, setSummaryBusy] = useState(false)

  const tally = useMemo(() => tallyOutageVotes(events, userId), [events, userId])
  const mayVote = employeeMayVote(ticket, department, role)
  const headReview = isHead && headNeedsOutageReview(tally)
  const staff = role === 'technician' || role === 'admin' || role === 'manager'
  const showCounts = mayVote || isHead || staff || ticket.user_id === userId

  useEffect(() => {
    if (!showStaffSummary || !ticket.is_outage) return
    let cancelled = false
    void (async () => {
      setSummaryBusy(true)
      const token = await authToken()
      const res = await fetch(`/api/tickets/outage-summary?ticketId=${encodeURIComponent(ticket.id)}`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json().catch(() => ({}))
      if (!cancelled) {
        setSummaryBusy(false)
        if (res.ok && typeof (data as { sentence?: string }).sentence === 'string') {
          setSummary((data as { sentence: string }).sentence)
        }
      }
    })()
    return () => { cancelled = true }
  }, [ticket.id, ticket.is_outage, showStaffSummary])

  if (!ticket.is_outage || !showCounts) return null

  const vote = async (choice: OutageVoteKind) => {
    setBusy(true)
    setMsg('')
    const token = await authToken()
    const result = await authPost('/api/tickets/outage-vote', { ticketId: ticket.id, vote: choice }, token)
    setBusy(false)
    if (result.error) { setMsg(result.error); return }
    setMsg(choice === 'yes' ? 'سُجّل: عندي نفس العطل.' : 'سُجّل: ما عندي.')
    await onChanged()
  }

  const headAnswer = async (answer: 'yes' | 'no') => {
    setBusy(true)
    setMsg('')
    const token = await authToken()
    const result = await authPost('/api/tickets/outage-head', { ticketId: ticket.id, answer }, token)
    setBusy(false)
    if (result.error) { setMsg(result.error); return }
    setMsg(answer === 'yes' ? 'بقي البلاغ تعطل قسم.' : 'أُزيل وسم التعطل وأصبح بلاغاً عادياً.')
    await onChanged()
  }

  return (
    <div className="outage-confirm-box">
      <b>تأكيد تعطل القسم</b>
      <p style={muted}>
        قسم {departmentLabel(ticket.affected_department)} · عندي نفس العطل: <b>{tally.yes}</b> · ما عندي: <b>{tally.no}</b>
        {tally.critical ? <span className="outage-critical-tag">فائق الأهمية</span> : null}
      </p>
      {mayVote && (
        <div className="outage-vote-actions outage-choice-row" role="group" aria-label="تأكيد تعطل القسم">
          <button type="button" disabled={busy} aria-pressed={tally.myVote === 'yes'} className={`outage-choice-card${tally.myVote === 'yes' ? ' is-on' : ''}`} onClick={() => void vote('yes')}>
            <span className="outage-choice-dot" aria-hidden="true" />
            <span className="outage-choice-copy">
              <span className="outage-choice-label">عندي نفس العطل</span>
            </span>
          </button>
          <button type="button" disabled={busy} aria-pressed={tally.myVote === 'no'} className={`outage-choice-card${tally.myVote === 'no' ? ' is-on' : ''}`} onClick={() => void vote('no')}>
            <span className="outage-choice-dot" aria-hidden="true" />
            <span className="outage-choice-copy">
              <span className="outage-choice-label">ما عندي</span>
            </span>
          </button>
        </div>
      )}
      {headReview && (
        <div className="outage-head-question">
          <p style={muted}><b>هل هذا تعطل قسم فعلاً؟</b> (من قالوا «ما عندي» أكثر من «عندي»)</p>
          <div className="outage-vote-actions">
            <button type="button" disabled={busy} onClick={() => void headAnswer('yes')}>نعم، تعطل قسم</button>
            <button type="button" disabled={busy} onClick={() => void headAnswer('no')}>لا، بلاغ عادي</button>
          </div>
        </div>
      )}
      {showStaffSummary && summary && <p className="outage-tech-sentence" dir="rtl">{summary}</p>}
      {showStaffSummary && summaryBusy && !summary && <p style={muted}>جاري التلخيص…</p>}
      {msg && <p style={{ ...muted, color: msg.includes('تعذ') ? '#ef4444' : '#10b981' }}>{msg}</p>}
    </div>
  )
}

const muted: CSSProperties = { margin: 0, fontSize: '13px', lineHeight: 1.7, color: 'var(--text-muted, #64748b)' }