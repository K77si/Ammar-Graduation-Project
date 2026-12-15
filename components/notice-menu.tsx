import type { ReactNode } from 'react'

export function noticeBellCount(items: Array<{ ticketId?: string }>) {
  const tickets = new Set<string>()
  let other = 0
  for (const item of items) {
    if (item.ticketId) tickets.add(item.ticketId)
    else other += 1
  }
  return tickets.size + other
}

export function NoticeList({
  title,
  count,
  empty,
  extra,
  items,
  onPick
}: {
  title: string
  count: number
  empty: string
  extra?: ReactNode
  items: Array<{ id: string; kind: string; label: string; detail: string; ticketNo?: string }>
  onPick: (id: string) => void
}) {
  return (
    <div className="alerts-menu">
      <div className="alerts-menu-head">
        <strong>{title}</strong>
        {count > 0 && <span className="alerts-count">{count}</span>}
      </div>
      {extra}
      {items.length === 0 ? (
        <p className="alerts-empty">{empty}</p>
      ) : items.map((item) => (
        <button key={item.id} type="button" className={`alerts-card alerts-card--${item.kind}`} aria-label={item.detail} onClick={() => onPick(item.id)}>
          <span className={`alerts-card-tag alerts-card-tag--${item.kind}`}>{item.label}</span>
          {item.ticketNo && item.ticketNo !== '—' ? <span className="alerts-card-no" dir="ltr">{item.ticketNo}</span> : null}
          <span className="alerts-card-text">{item.detail}</span>
        </button>
      ))}
    </div>
  )
}
