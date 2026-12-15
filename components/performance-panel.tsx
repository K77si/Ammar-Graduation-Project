'use client'

import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { formatTicketNo } from '@/lib/display'
import { buildPerformanceWorkbook, type PerformanceExport } from '@/lib/performance-export'

type Ticket = {
  id: string
  status: string
  created_at?: string | null
  resolved_at?: string | null
  assigned_to?: string | null
  rating?: number | null
  rating_reason?: string | null
  rater_name?: string | null
  ticket_number?: number | null
  priority?: string | null
  is_outage?: boolean | null
}
type StatusEvent = { ticket_id: string; from_status: string | null; to_status: string | null; created_at: string }
type Technician = { id: string; full_name: string }

const DAY = 24 * 60 * 60 * 1000
const RANGES = [
  { value: '7', label: 'آخر 7 أيام' },
  { value: '30', label: 'آخر 30 يوماً' },
  { value: 'all', label: 'كل الفترات' }
] as const
export type AnalyticsPreset = (typeof RANGES)[number]['value']
export type AnalyticsRange = AnalyticsPreset | { from: string; to: string }

function dayStart(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date.getTime()
}

export function periodWindow(range: AnalyticsRange, now: number) {
  if (range === 'all') return null
  if (typeof range === 'string') return { start: now - Number(range) * DAY, end: Number.POSITIVE_INFINITY }
  const start = dayStart(range.from)
  const endDay = dayStart(range.to)
  if (start === null || endDay === null) return null
  const [from, to] = start <= endDay ? [start, endDay] : [endDay, start]
  return { start: from, end: to + DAY - 1 }
}

function formatDay(value: number) {
  return new Date(value).toLocaleDateString('ar-SA-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function periodLabel(range: AnalyticsRange) {
  if (typeof range === 'string') return RANGES.find((item) => item.value === range)?.label || ''
  const window = periodWindow(range, Date.now())
  if (!window) return 'فترة محددة'
  const start = new Date(window.start)
  const end = new Date(window.end)
  const sameDay = start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth() && start.getDate() === end.getDate()
  return sameDay ? formatDay(window.start) : `${formatDay(window.start)} – ${formatDay(window.end)}`
}

export function ticketsOpenedInRange<T extends { created_at?: string | null }>(tickets: T[], range: AnalyticsRange, now: number) {
  const window = periodWindow(range, now)
  if (!window) return tickets
  return tickets.filter((ticket) => {
    const opened = new Date(ticket.created_at || '').getTime()
    return !Number.isNaN(opened) && opened >= window.start && opened <= window.end
  })
}

export function formatDuration(ms: number | null) {
  if (ms === null || !Number.isFinite(ms)) return 'لا بيانات'
  const minutes = Math.max(1, Math.round(ms / 60000))
  if (minutes < 60) return `${minutes} د`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} س ${minutes % 60} د`
  return `${Math.floor(hours / 24)} ي ${hours % 24} س`
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

function time(value?: string | null) {
  const parsed = new Date(value || '').getTime()
  return Number.isNaN(parsed) ? null : parsed
}

function validRating(value?: number | null) {
  return typeof value === 'number' && value >= 1 && value <= 5 ? value : null
}

function ratingBadge(rating: number) {
  if (rating >= 4) return { label: 'ممتاز', tone: 'high' }
  if (rating === 3) return { label: 'متوسط', tone: 'mid' }
  return { label: 'منخفض', tone: 'low' }
}

export function PerformancePanel({ tickets, events, technicians, showRaterNotes = false, onRangeChange }: { tickets: Ticket[]; events: StatusEvent[]; technicians: Technician[]; showRaterNotes?: boolean; onRangeChange?: (range: AnalyticsRange) => void }) {
  const [range, setRange] = useState<AnalyticsRange>('30')
  const [preset, setPreset] = useState<AnalyticsPreset>('30')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [dateError, setDateError] = useState('')
  const [rangeMenu, setRangeMenu] = useState(false)
  const chooseRange = (next: AnalyticsRange) => {
    setRange(next)
    onRangeChange?.(next)
  }
  const applyDates = (nextFrom: string, nextTo: string) => {
    setFromDate(nextFrom)
    setToDate(nextTo)
    if (!nextFrom && !nextTo) {
      setDateError('')
      chooseRange(preset)
      return
    }
    if (!nextFrom || !nextTo) {
      setDateError('اختر تاريخ البداية وتاريخ النهاية.')
      return
    }
    setDateError('')
    chooseRange({ from: nextFrom, to: nextTo })
  }
  const choosePreset = (next: AnalyticsPreset) => {
    setPreset(next)
    setFromDate('')
    setToDate('')
    setDateError('')
    chooseRange(next)
    setRangeMenu(false)
  }
  const rangeMenuRef = useRef<HTMLDivElement>(null)
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({})
  const [exporting, setExporting] = useState(false)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    if (!rangeMenu) return
    const onPointer = (event: PointerEvent) => {
      if (!rangeMenuRef.current?.contains(event.target as Node)) setRangeMenu(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRangeMenu(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [rangeMenu])

  const stats = useMemo(() => {
    const scoped = ticketsOpenedInRange(tickets, range, now)
    const scopedIds = new Set(scoped.map((ticket) => ticket.id))

    const firstClaim = new Map<string, number>()
    let reopened = 0
    events.forEach((event) => {
      if (!scopedIds.has(event.ticket_id)) return
      const at = time(event.created_at)
      if (at === null) return
      if (event.to_status === 'قيد المعالجة' && event.from_status === 'مفتوحة') {
        const previous = firstClaim.get(event.ticket_id)
        if (previous === undefined || at < previous) firstClaim.set(event.ticket_id, at)
      }
      if (event.to_status === 'مفتوحة' && (event.from_status === 'منجزة' || event.from_status === 'مغلقة')) reopened += 1
    })

    const claimDurations: number[] = []
    scoped.forEach((ticket) => {
      const claimed = firstClaim.get(ticket.id)
      const created = time(ticket.created_at)
      if (claimed !== undefined && created !== null) claimDurations.push(claimed - created)
    })
    const resolveDurations = scoped
      .map((ticket) => { const done = time(ticket.resolved_at); const created = time(ticket.created_at); return done !== null && created !== null ? done - created : null })
      .filter((value): value is number => value !== null)
    const ratings = scoped.map((ticket) => validRating(ticket.rating)).filter((value): value is number => value !== null)
    const finished = scoped.filter((ticket) => ticket.status === 'منجزة' || ticket.status === 'مغلقة').length
    const urgent = scoped.filter((ticket) => ticket.priority === 'عاجل' || ticket.is_outage)
    const urgentClaims = urgent.map((ticket) => { const claimed = firstClaim.get(ticket.id); const created = time(ticket.created_at); return claimed !== undefined && created !== null ? claimed - created : null }).filter((value): value is number => value !== null)

    const perTech = technicians.map((tech) => {
      const mine = scoped.filter((ticket) => ticket.assigned_to === tech.id)
      const done = mine.filter((ticket) => ticket.status === 'منجزة' || ticket.status === 'مغلقة')
      const active = tickets.filter((ticket) => ticket.assigned_to === tech.id && ['قيد المعالجة', 'بانتظار الموظف'].includes(ticket.status)).length
      const durations = done.map((ticket) => { const doneAt = time(ticket.resolved_at); const created = time(ticket.created_at); return doneAt !== null && created !== null ? doneAt - created : null }).filter((value): value is number => value !== null)
      const techRatings = done.map((ticket) => validRating(ticket.rating)).filter((value): value is number => value !== null)
      const reviews = done.flatMap((ticket) => {
        const rating = validRating(ticket.rating)
        if (rating === null) return []
        return [{ id: ticket.id, rating, reason: (ticket.rating_reason || '').trim(), rater: ticket.rater_name || 'موظف', number: ticket.ticket_number }]
      }).sort((a, b) => (b.number || 0) - (a.number || 0))
      return { id: tech.id, name: tech.full_name, done: done.length, active, resolve: average(durations), rating: average(techRatings), rated: techRatings.length, reviews }
    }).sort((a, b) => b.done - a.done)

    return {
      total: scoped.length,
      finished,
      claim: average(claimDurations),
      claimedWithinDay: claimDurations.length ? Math.round((claimDurations.filter((value) => value <= DAY).length / claimDurations.length) * 100) : null,
      urgentClaim: average(urgentClaims),
      resolve: average(resolveDurations),
      rating: average(ratings),
      rated: ratings.length,
      reopenRate: finished ? Math.round((reopened / finished) * 100) : null,
      perTech
    }
  }, [tickets, events, technicians, range, now])

  const cards: Array<[string, string, string]> = [
    ['متوسط وقت الاستلام', formatDuration(stats.claim), 'من فتح البلاغ حتى استلام فني'],
    ['استلام العاجل', formatDuration(stats.urgentClaim), 'العاجلة وبلاغات تعطل الأقسام'],
    ['استُلمت خلال يوم', stats.claimedWithinDay === null ? '—' : `${stats.claimedWithinDay}%`, 'من البلاغات المستلمة'],
    ['متوسط وقت الحل', formatDuration(stats.resolve), 'من فتح البلاغ حتى إنجازه'],
    ['رضا الموظفين', stats.rating === null ? '—' : `${stats.rating.toFixed(1)} من 5`, `من ${stats.rated} تقييم`],
    ['نسبة إعادة الفتح', stats.reopenRate === null ? '—' : `${stats.reopenRate}%`, 'كلما قلّت كان الحل أدق']
  ]
  const activePeriod = periodLabel(range)

  const exportReport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const report: PerformanceExport = {
        period: activePeriod,
        total: stats.total,
        finished: stats.finished,
        cards,
        technicians: stats.perTech.map((tech) => ({
          name: tech.name,
          done: tech.done,
          active: tech.active,
          resolve: formatDuration(tech.resolve),
          rating: tech.rating === null ? '—' : `${tech.rating.toFixed(1)} من 5`,
          rated: tech.rated
        })),
        reviews: stats.perTech.flatMap((tech) => tech.reviews.map((review) => ({
          technician: tech.name,
          ticket: review.number ? formatTicketNo(review.number) : '—',
          rater: review.rater,
          score: review.rating,
          level: ratingBadge(review.rating).label,
          comment: review.reason
        })))
      }
      const buffer = await buildPerformanceWorkbook(report)
      const stamp = new Date().toISOString().slice(0, 10)
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sanad-performance-${stamp}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className="panel">
      <div className="perf-head">
        <div>
          <h2 style={{ fontSize: '16px', margin: 0 }}>مؤشرات الأداء</h2>
          <div className="perf-summary" aria-label="ملخص الفترة">
            <div className="perf-chip perf-chip-period">
              <span>الفترة</span>
              <strong>{activePeriod}</strong>
            </div>
            <div className="perf-chip perf-chip-total">
              <span>البلاغات</span>
              <strong>{stats.total}</strong>
            </div>
            <div className="perf-chip perf-chip-done">
              <span>المنجز أو المغلق</span>
              <strong>{stats.finished}</strong>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={dateLabel}>
            من
            <input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => applyDates(event.target.value, toDate)} aria-label="بداية الفترة" style={dateInput} />
          </label>
          <label style={dateLabel}>
            إلى
            <input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => applyDates(fromDate, event.target.value)} aria-label="نهاية الفترة" style={dateInput} />
          </label>
          <button type="button" onClick={exportReport} disabled={exporting} style={exportButton}>{exporting ? 'جارٍ التصدير...' : 'تصدير Excel'}</button>
          <div ref={rangeMenuRef} style={{ position: 'relative' }}>
            <button type="button" aria-label="الفترة" aria-haspopup="listbox" aria-expanded={rangeMenu} onClick={() => setRangeMenu((open) => !open)} style={{ background: 'var(--field)', color: 'inherit', border: '1px solid var(--field-border)', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer' }}>
              {typeof range === 'string' ? RANGES.find((item) => item.value === range)?.label : 'فترة محددة'}
            </button>
            {rangeMenu && (
              <div role="listbox" aria-label="الفترة" style={{ position: 'absolute', zIndex: 30, top: 'calc(100% + 4px)', left: 0, minWidth: '100%', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--field-border)', borderRadius: '8px', padding: '4px', boxShadow: 'var(--shadow)' }}>
                {RANGES.map((item) => (
                  <button key={item.value} type="button" role="option" aria-selected={range === item.value} onClick={() => choosePreset(item.value)} style={{ display: 'block', width: '100%', textAlign: 'right', whiteSpace: 'nowrap', background: range === item.value ? 'var(--accent-light)' : 'transparent', color: 'inherit', border: 'none', borderRadius: '6px', padding: '6px 10px', cursor: 'pointer' }}>
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {dateError && <small style={{ ...muted, display: 'block', color: '#ef4444', marginTop: '-8px', marginBottom: '12px' }}>{dateError}</small>}

      <div className="perf-cards">
        {cards.map(([label, value, note]) => (
          <div key={label} className="perf-card">
            <small style={{ ...muted, fontWeight: 700 }}>{label}</small>
            <strong className={value === 'لا بيانات' ? 'metric-empty' : undefined} style={{ display: 'block', fontSize: '22px', margin: '4px 0', direction: 'rtl' }}>{value}</strong>
            <small style={muted}>{note}</small>
          </div>
        ))}
      </div>

      <h3 style={{ fontSize: '14px', margin: '20px 0 8px' }}>أداء الفنيين</h3>
      {stats.perTech.length === 0 ? <p style={muted}>لا يوجد فنيون مسجّلون.</p> : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>الفني</th><th>أنجز في الفترة</th><th title="العمل الحالي غير المنتهي، ولا يتبع الفترة">يعمل عليها الآن</th><th>متوسط وقت الحل</th><th>متوسط التقييم</th></tr>
            </thead>
            <tbody>
              {stats.perTech.map((tech) => (
                <Fragment key={tech.id}>
                  <tr>
                    <td>
                      <div>{tech.name}</div>
                      {showRaterNotes && tech.reviews.length > 0 && (
                        <button type="button" className="tech-notes-toggle" aria-expanded={Boolean(openNotes[tech.id])} onClick={() => setOpenNotes((current) => ({ ...current, [tech.id]: !current[tech.id] }))}>
                          {openNotes[tech.id] ? 'إخفاء التعليقات' : `إظهار التعليقات (${tech.reviews.length})`}
                        </button>
                      )}
                    </td>
                    <td>{tech.done}</td>
                    <td>{tech.active}</td>
                    <td>{formatDuration(tech.resolve)}</td>
                    <td>{tech.rating === null ? 'لا بيانات' : `${tech.rating.toFixed(1)} من 5، ${tech.rated} تقييم`}</td>
                  </tr>
                  {showRaterNotes && openNotes[tech.id] && tech.reviews.length > 0 && (
                    <tr>
                      <td colSpan={5} className="tech-reviews-cell">
                        <div className="tech-reviews">
                          <div className="tech-review-list">
                            {tech.reviews.map((review) => {
                              const badge = ratingBadge(review.rating)
                              return (
                                <div key={review.id} className="tech-review">
                                  <div className="tech-review-head">
                                    <b>{review.rater}</b>
                                    {review.number ? <span className="ticket-no">{formatTicketNo(review.number)}</span> : null}
                                    <span className={`tech-review-stars tech-review-stars-${badge.tone}`}>التقييم: {badge.label} {review.rating}/5</span>
                                  </div>
                                  {review.reason ? <p>{review.reason}</p> : null}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <small style={{ ...muted, display: 'block', marginTop: '10px' }}>د = دقيقة، س = ساعة، ي = يوم. الأوقات محسوبة من سجل البلاغات الفعلي. «يعمل عليها الآن» هو العمل الحالي غير المنتهي، ولا يتبع الفترة.</small>
    </section>
  )
}

const muted: CSSProperties = { color: 'var(--text-muted)', fontSize: '12px' }
const dateLabel: CSSProperties = { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)', fontWeight: 700 }
const dateInput: CSSProperties = { background: 'var(--field)', color: 'inherit', border: '1px solid var(--field-border)', borderRadius: '8px', padding: '6px 8px', font: 'inherit' }
const exportButton: CSSProperties = { background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '8px 12px', fontWeight: 700, cursor: 'pointer' }
