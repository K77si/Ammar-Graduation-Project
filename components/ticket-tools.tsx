'use client'

import { useState, type CSSProperties, type ReactNode } from 'react'
import { formatTicketWhen, statusLabel, ticketClaimedAt, ticketFinishedAt, unpackSitePlace } from '@/lib/display'
import { OriginBadge, OriginFilter, originOf, stripOrigin } from '@/components/origin-badge'
import { noteAudienceLabel, packNoteBody, parseTicketNote, visibleTicketNotes, type NoteAudience, type TicketNoteRow } from '@/lib/internal-note'
import { OutageConfirmPanel } from '@/components/outage-confirm-panel'
import { ADMIN_CLOSE_REASONS, AVAILABILITY, FAULT_TYPES, acceptsNewTicket, isDelayed, type WorkflowTicket } from '@/lib/workflow'

type TechnicianOption = { id: string; name: string; availability?: string | null; openCount: number }
type EventRow = { id: string; actor_name: string; from_status: string | null; to_status: string | null; note?: string | null; source?: string | null; created_at: string }
type NoteRow = TicketNoteRow

type ToolsProps = {
  ticket: WorkflowTicket
  actor: 'employee' | 'head' | 'technician' | 'admin'
  userId: string
  department?: string
  technicians: TechnicianOption[]
  events: EventRow[]
  notes: NoteRow[]
  busy: boolean
  onRun: (action: string, payload?: Record<string, string>) => Promise<unknown>
  onOutageChanged?: () => void | Promise<void>
  resolutionDraft?: string
  showRating?: boolean
  claimHint?: string
  problemText?: string
}

export function TicketProblemBody({ problem, labelId = 'ticket-problem-label' }: { problem: string; labelId?: string }) {
  const text = problem.trim() || '—'
  return (
    <section className="ticket-problem-block" aria-labelledby={labelId}>
      <h4 id={labelId} className="ticket-problem-label">نص البلاغ</h4>
      <p className="ticket-problem-text">{text}</p>
    </section>
  )
}

export function TicketTools(props: ToolsProps) {
  const { ticket, problemText } = props
  return <Tools key={`${ticket.id}|${ticket.status}|${ticket.assigned_to || ''}|${ticket.reopen_reason || ''}|${ticket.resolution || ''}|${ticket.fault_type || ''}|${ticket.priority || ''}|${props.resolutionDraft || ''}`} {...props} problemText={problemText ?? ticket.title} />
}

function nextStep(ticket: WorkflowTicket, actor: ToolsProps['actor'], owner: boolean) {
  if (ticket.status === 'ملغاة') return 'البلاغ ملغى.'
  if (ticket.status === 'مغلقة') return owner ? 'قيّم الخدمة إن لم تقيّمها بعد.' : 'البلاغ مغلق.'
  if (ticket.status === 'منجزة') return owner ? 'أكّد الإغلاق، ثم قيّم الخدمة.' : 'بانتظار تأكيد صاحب البلاغ.'
  if (ticket.status === 'بانتظار الموظف') return owner ? 'اكتب ردك في المحادثة. الفني ينتظره.' : 'بانتظار رد الموظف في المحادثة.'
  if (!ticket.assigned_to) {
    if (actor === 'technician') return 'استلم البلاغ ليُسند إليك.'
    if (actor === 'admin') return 'عيّن فنياً. البلاغ ما زال بلا مسؤول.'
    return 'بانتظار أن يستلمه فني.'
  }
  if (ticket.status === 'قيد المعالجة') return owner ? 'الفني يعمل على البلاغ.' : 'أكمل المعالجة أو اطلب معلومة من الموظف.'
  return 'البلاغ مفتوح وبانتظار المعالجة.'
}

function Tools({ ticket, actor, userId, department = '', technicians, events, notes, busy, onRun, onOutageChanged, resolutionDraft, showRating, claimHint = '', problemText = '' }: ToolsProps) {
  const [reason, setReason] = useState('')
  const [resolution, setResolution] = useState(resolutionDraft || ticket.resolution || '')
  const [note, setNote] = useState('')
  const [noteAudience, setNoteAudience] = useState<NoteAudience>('staff')
  const [assignee, setAssignee] = useState('')
  const [fault, setFault] = useState(ticket.fault_type || 'أخرى')
  const [urgentReason, setUrgentReason] = useState('')
  const [employeeAsk, setEmployeeAsk] = useState('')
  const [adminCloseReason, setAdminCloseReason] = useState('')

  const place = unpackSitePlace(ticket.site_place)
  const owner = ticket.user_id === userId
  const staff = actor === 'technician' || actor === 'admin'
  const finished = ticket.status === 'مغلقة' || ticket.status === 'ملغاة'
  const unassigned = !ticket.assigned_to
  const mine = Boolean(ticket.assigned_to) && ticket.assigned_to === userId
  const canWork = actor === 'admin' ? !unassigned : mine
  const delayed = isDelayed(ticket)
  const claimedAt = ticketClaimedAt(events)
  const finishedAt = ticketFinishedAt(ticket, events)
  const visibleNotes = visibleTicketNotes(notes, actor)

  const locationUnset = 'غير محدد'
  const bodyText = problemText.trim() || ticket.title?.trim() || '—'

  return (
    <div className="ticket-tools" style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '1rem' }}>
      <p className="ticket-next-step"><b>الخطوة التالية: </b>{nextStep(ticket, actor, owner)}</p>
      <details className="ticket-more">
        <summary>نص البلاغ والموقع</summary>
      <TicketProblemBody problem={bodyText} labelId={`ticket-problem-${ticket.id}`} />
      <div className="ticket-location-grid" aria-label="موقع البلاغ">
        <div><b>المبنى</b><span>{place.building.trim() || locationUnset}</span></div>
        <div><b>الدور</b><span>{place.floor.trim() || locationUnset}</span></div>
        <div><b>المكان</b><span>{place.place.trim() || locationUnset}</span></div>
        <div><b>رقم الجهاز</b><span>{ticket.device_number?.trim() || locationUnset}</span></div>
      </div>
      <div className="ticket-times">
        <div>
          <span>وقت الفتح</span>
          <b>{formatTicketWhen(ticket.created_at)}</b>
        </div>
        <div className={claimedAt ? '' : 'is-empty'}>
          <span>وقت استلام الفني</span>
          <b>{formatTicketWhen(claimedAt)}</b>
        </div>
        <div className={finishedAt ? '' : 'is-empty'}>
          <span>وقت الانتهاء</span>
          <b>{formatTicketWhen(finishedAt)}</b>
        </div>
      </div>
      <section className="ticket-detail-grid" aria-label="تفاصيل البلاغ">
        <article className={ticket.priority === 'عاجل' ? 'is-urgent' : ''}>
          <b>الأهمية</b>
          <strong>{ticket.priority || 'عادي'}</strong>
          {ticket.priority_reason?.trim() ? <p>{ticket.priority_reason.trim()}</p> : null}
        </article>
        <article>
          <b>العطل</b>
          <strong>{ticket.fault_type?.trim() || 'غير محدد'}</strong>
        </article>
        <article>
          <b>القسم</b>
          <strong>{(ticket.affected_department || ticket.department || '').trim() || 'غير محدد'}</strong>
        </article>
      </section>
      {(ticket.is_outage || ticket.is_private || delayed) && (
        <div className="ticket-facts">
          {ticket.is_outage && <Chip label="النوع" value="بلاغ قسم" tone="warn" />}
          {ticket.is_private && <Chip label="الخصوصية" value="خاص (لا يطّلع عليه رئيس القسم)" />}
          {delayed && <Chip label="تنبيه" value="مضى عليه أكثر من يوم دون أن يستلمه فني" tone="danger" />}
        </div>
      )}
      {ticket.reopen_reason?.trim() && (
        <p className="ticket-priority-reason" dir="rtl">
          <b>سبب الفتح: </b>{ticket.reopen_reason.trim()}
        </p>
      )}
      </details>
      <OutageConfirmPanel
        ticket={ticket}
        role={actor === 'head' ? 'department_head' : actor === 'employee' ? 'user' : actor === 'technician' ? 'technician' : actor === 'admin' ? 'admin' : 'user'}
        userId={userId}
        department={department}
        isHead={actor === 'head'}
        events={events}
        onChanged={onOutageChanged || (async () => {})}
        showStaffSummary={actor === 'technician' || actor === 'admin'}
      />
      {ticket.resolution?.trim() && (
        <section className="ticket-statement is-resolution">
          <h4>{ticket.status === 'منجزة' || ticket.status === 'مغلقة' ? 'الحل' : 'الحل السابق'}</h4>
          <p>{ticket.resolution.trim()}</p>
        </section>
      )}
      {ticket.cancel_reason?.trim() && (
        <section className="ticket-statement is-cancel">
          <h4>سبب الإلغاء</h4>
          <p>{ticket.cancel_reason.trim()}</p>
        </section>
      )}
      {ticket.rating_reason?.trim() && (actor !== 'technician' || showRating) && (
        <section className="ticket-statement is-rating">
          <h4>سبب التقييم</h4>
          <p>{ticket.rating_reason.trim()}</p>
        </section>
      )}

      {owner && ticket.status === 'مفتوحة' && unassigned && (
        <Box title="إلغاء البلاغ">
          <Row>
            <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="سبب الإلغاء" aria-label="سبب الإلغاء" style={field} />
            <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => onRun('cancel', { reason })} style={dangerBtn}>إلغاء البلاغ</button>
          </Row>
        </Box>
      )}
      {owner && ticket.status === 'منجزة' && (
        <Box title="هل حُلّت المشكلة؟">
          <p style={muted}>يُغلق تلقائياً بعد 3 أيام.</p>
          <button type="button" disabled={busy} onClick={() => onRun('confirm')} style={primaryBtn}>نعم، أغلِق البلاغ</button>
        </Box>
      )}
      {(actor === 'admin' || actor === 'head') && (ticket.status === 'منجزة' || ticket.status === 'مغلقة') && (
        <div className="ticket-reopen-card">
          <h4 className="ticket-reopen-title">إعادة فتح البلاغ</h4>
          <p className="ticket-reopen-lead">إذا عادت المشكلة، اكتب سبب الفتح. يعود البلاغ إلى قائمة الانتظار بلا فني.</p>
          <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="سبب الفتح (3 أحرف على الأقل)" aria-label="سبب الفتح" className="ticket-reopen-field" />
          <button type="button" className="ticket-reopen-action" disabled={busy || reason.trim().length < 3} onClick={() => onRun('reopen', { reason: reason.trim() })}>فتح البلاغ</button>
        </div>
      )}

      {staff && !finished && !(actor === 'technician' && ticket.status === 'مفتوحة' && unassigned) && (
        <Box title="العمل على البلاغ">
          {actor === 'technician' && !unassigned && !mine && (
            <p style={muted}>البلاغ مع فني آخر.</p>
          )}
          {actor === 'admin' && unassigned && ticket.status === 'مفتوحة' && (
            <p style={muted}>في قائمة الانتظار، بدون فني.</p>
          )}
          {canWork && (
            <>
              {ticket.status !== 'منجزة' && (
                <textarea value={resolution} onChange={(event) => setResolution(event.target.value)} rows={2} placeholder="الحل (مطلوب قبل الإنجاز)" aria-label="الحل" style={{ ...field, width: '100%' }} />
              )}
              {ticket.status === 'قيد المعالجة' && (
                <textarea value={employeeAsk} onChange={(event) => setEmployeeAsk(event.target.value)} rows={2} placeholder="المعلومة أو السؤال المطلوب من الموظف" aria-label="سؤال للموظف" style={{ ...field, width: '100%' }} />
              )}
              {ticket.status !== 'منجزة' && resolution.trim().length >= 3 && (
                <p className="ticket-resolve-hint" style={muted}>يُغلق تلقائياً بعد 3 أيام إن لم يؤكد الموظف الإنجاز أو يُغلق البلاغ بنفسه.</p>
              )}
              <Row>
                {ticket.status === 'بانتظار الموظف' && <button type="button" disabled={busy} onClick={() => onRun('status', { status: 'قيد المعالجة' })} style={ghostBtn}>إعادة إلى المعالجة</button>}
                {ticket.status === 'قيد المعالجة' && (
                  <button
                    type="button"
                    disabled={busy || !employeeAsk.trim()}
                    onClick={async () => {
                      await onRun('status', { status: 'بانتظار الموظف', body: employeeAsk.trim() })
                      setEmployeeAsk('')
                    }}
                    style={ghostBtn}
                  >
                    بانتظار الموظف
                  </button>
                )}
                {ticket.status !== 'منجزة' && <button type="button" disabled={busy || resolution.trim().length < 3} onClick={() => onRun('status', { status: 'منجزة', resolution })} style={primaryBtn}>منجزة</button>}
                {ticket.status === 'منجزة' && <button type="button" disabled={busy} onClick={() => onRun('status', { status: 'قيد المعالجة' })} style={ghostBtn}>إعادة إلى المعالجة</button>}
                {ticket.status !== 'منجزة' && <button type="button" disabled={busy} onClick={() => onRun('status', { status: 'مفتوحة' })} style={ghostBtn}>إعادة إلى قائمة الانتظار</button>}
              </Row>
            </>
          )}
          {actor === 'admin' && ticket.status !== 'منجزة' && (
            <Row>
              <select aria-label="الفني" value={assignee} onChange={(event) => setAssignee(event.target.value)} style={field}>
                <option value="">{unassigned ? 'تعيين فني' : 'إعادة التعيين'}</option>
                {technicians.map((person) => (
                  <option key={person.id} value={person.id} disabled={!acceptsNewTicket(person.availability) || person.id === ticket.assigned_to}>
                    {person.name} · {person.availability || AVAILABILITY[0]} · البلاغات النشطة: {person.openCount}
                  </option>
                ))}
              </select>
              <button type="button" disabled={busy || !assignee} onClick={() => onRun('assign', { technician_id: assignee })} style={primaryBtn}>تعيين</button>
            </Row>
          )}
          {actor === 'admin' && technicians.length === 0 && ticket.status !== 'منجزة' && <p style={muted}>لا يوجد فنيون مسجّلون.</p>}
          {actor === 'admin' && (
            <>
              <p style={muted}>اختر سبب الإغلاق.</p>
              <select
                aria-label="سبب الإغلاق"
                value={adminCloseReason}
                onChange={(event) => setAdminCloseReason(event.target.value)}
                style={{ ...field, width: '100%' }}
              >
                <option value="">اختر السبب</option>
                {ADMIN_CLOSE_REASONS.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !adminCloseReason}
                onClick={() => onRun('admin_close', { close_reason: adminCloseReason, resolution: resolution.trim() })}
                style={dangerBtn}
              >
                إغلاق البلاغ
              </button>
            </>
          )}
        </Box>
      )}

      {staff && !finished && actor === 'technician' && ticket.status === 'مفتوحة' && unassigned && (
        <div className="ticket-claim-card">
          <p>{claimHint || 'البلاغ في قائمة الانتظار. استلمه ليُسند إليك.'}</p>
          {!claimHint && <button type="button" className="ticket-claim" disabled={busy} onClick={() => onRun('claim')}>استلام البلاغ</button>}
        </div>
      )}

      {staff && !finished && (
        <Fold title="تعديل الأهمية أو نوع العطل">
          <Row>
            {ticket.priority === 'عاجل' ? (
              <button type="button" disabled={busy} onClick={() => onRun('priority', { priority: 'عادي' })} style={ghostBtn}>تحويله إلى عادي</button>
            ) : (
              <>
                <input aria-label="سبب الاستعجال" value={urgentReason} onChange={(event) => setUrgentReason(event.target.value)} placeholder="سبب الاستعجال، مثل: توقف العمل بسبب..." style={field} />
                <button type="button" disabled={busy || urgentReason.trim().length < 3} onClick={() => onRun('priority', { priority: 'عاجل', reason: urgentReason })} style={ghostBtn}>تحويله إلى عاجل</button>
              </>
            )}
          </Row>
          <Row>
            <select aria-label="نوع العطل" value={fault} onChange={(event) => setFault(event.target.value)} style={field}>
              {FAULT_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <button type="button" disabled={busy || fault === ticket.fault_type} onClick={() => onRun('fault', { fault_type: fault })} style={ghostBtn}>حفظ نوع العطل</button>
          </Row>
        </Fold>
      )}

      {actor === 'head' && ticket.status !== 'ملغاة' && (
        <Fold title="ملاحظة للفني">
          <p style={muted}>تصل للفني ومدير النظام، ولا تغيّر حالة البلاغ، ولا يراها الموظف.</p>
          {visibleNotes.length > 0 && visibleNotes.map((item) => {
            const parsed = parseTicketNote(item)
            return (
              <p key={item.id} className="ticket-note-line">
                <b>{item.author_name}:</b> {stripOrigin(parsed.body)}
              </p>
            )
          })}
          <Row>
            <input aria-label="ملاحظة للفني" value={note} onChange={(event) => setNote(event.target.value)} placeholder="مثال: العطل عند مكتب الاستقبال في الدور الثاني" style={field} />
            <button type="button" disabled={busy || note.trim().length < 2} onClick={async () => { const sent = await onRun('head_note', { body: note.trim() }); if (sent !== false) setNote('') }} style={ghostBtn}>إرسال</button>
          </Row>
        </Fold>
      )}

      {staff && (
        <Fold title={`ملاحظات داخلية${visibleNotes.length ? ` (${visibleNotes.length})` : ''}`}>
          <p style={muted}>مرتبطة بهذا البلاغ. لا يراها الموظف. يراها الفني ومدير النظام، وقد يضيفها رئيس القسم.</p>
          {visibleNotes.length === 0 ? <p style={muted}>لا توجد ملاحظة بعد.</p> : visibleNotes.map((item) => {
            const parsed = parseTicketNote(item)
            return (
              <p key={item.id} className="ticket-note-line">
                <span className={`ticket-note-badge is-${parsed.audience}`}>{noteAudienceLabel(parsed.audience)}</span>
                <b>{item.author_name}:</b> <OriginBadge source={originOf(null, parsed.body)} /> {stripOrigin(parsed.body)}
              </p>
            )
          })}
          {!finished && (
            <>
              <div className="ticket-note-audience" role="radiogroup" aria-label="من يرى الملاحظة">
                <label className={noteAudience === 'staff' ? 'is-on' : ''}>
                  <input type="radio" name="note-audience" checked={noteAudience === 'staff'} onChange={() => setNoteAudience('staff')} />
                  للفنيين ومدير النظام
                </label>
                <label className={noteAudience === 'admin' ? 'is-on' : ''}>
                  <input type="radio" name="note-audience" checked={noteAudience === 'admin'} onChange={() => setNoteAudience('admin')} />
                  لمدير النظام فقط
                </label>
              </div>
              <Row>
                <input aria-label="ملاحظة داخلية" value={note} onChange={(event) => setNote(event.target.value)} placeholder={noteAudience === 'admin' ? 'رسالة خاصة لمدير النظام' : 'ملاحظة للفريق التقني'} style={field} />
                <button type="button" disabled={busy || note.trim().length < 2} onClick={async () => { await onRun('note', { body: packNoteBody(note, noteAudience), audience: noteAudience }); setNote(''); setNoteAudience('staff') }} style={ghostBtn}>حفظ</button>
              </Row>
            </>
          )}
        </Fold>
      )}
    </div>
  )
}

function isSanadQuestion(note?: string | null) {
  return (note || '').startsWith('سند · سؤال')
}

export function TicketHistory({ events }: { events: EventRow[] }) {
  const logged = events.filter((event) => !isSanadQuestion(event.note) && !(event.note || '').trim().startsWith('تأكيد تعطل ·'))
  const [origin, setOrigin] = useState<'الكل' | 'يدوي' | 'سند'>('الكل')
  const visible = logged.filter((event) => origin === 'الكل' || originOf(event.source, event.note) === origin)
  const rows: Array<EventRow & { extra?: string }> = []
  for (const event of visible) {
    const previous = rows[rows.length - 1]
    const sameMoment = previous && previous.actor_name === event.actor_name && Math.abs(+new Date(previous.created_at) - +new Date(event.created_at)) < 5000
    if (sameMoment && event.from_status === event.to_status && event.note) {
      previous.extra = event.note
      continue
    }
    rows.push({ ...event })
  }
  if (logged.length === 0) return null
  return (
    <div style={{ marginTop: '1rem' }}>
      <Fold title={`سجل البلاغ (${rows.length})`}>
        <OriginFilter value={origin} onChange={setOrigin} />
        {rows.length === 0 ? <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>لا توجد عمليات بهذا التصنيف.</p> : [...rows].reverse().map((event) => (
          <p key={event.id} style={{ margin: '2px 0', fontSize: '12px', color: '#64748b', lineHeight: 1.8 }}>
            <b>{event.actor_name}</b>
            <OriginBadge source={originOf(event.source, event.note)} />
            {event.from_status !== event.to_status ? `: من «${statusLabel(event.from_status)}» إلى «${statusLabel(event.to_status)}»` : ''}
            {stripOrigin(event.note) ? ` · ${stripOrigin(event.note)}` : ''}
            {event.extra ? ` · ${stripOrigin(event.extra)}` : ''}
            <span style={{ marginInlineStart: '6px', opacity: 0.7 }}>{new Date(event.created_at).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' })}</span>
          </p>
        ))}
      </Fold>
    </div>
  )
}

function Chip({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'warn' }) {
  const color = tone === 'danger' ? '#ef4444' : tone === 'warn' ? '#b45309' : 'inherit'
  const background = tone === 'danger' ? 'rgba(239, 68, 68, 0.1)' : tone === 'warn' ? 'rgba(180, 83, 9, 0.12)' : 'var(--field, #f8fafc)'
  return <span style={{ background, color, borderRadius: '8px', padding: '4px 8px' }}><b>{label}:</b> {value}</span>
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="fold" style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: '10px', padding: '10px 12px' }}>
      <summary>{title}</summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>{children}</div>
    </details>
  )
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: '10px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <b style={{ fontSize: '13px' }}>{title}</b>
      {children}
    </div>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>{children}</div>
}

const muted: CSSProperties = { margin: 0, fontSize: '12px', color: 'var(--text-muted, #64748b)' }
const field: CSSProperties = { flex: 1, minWidth: '140px', background: 'var(--field, #f8fafc)', border: '1px solid var(--field-border, #cbd5e1)', borderRadius: '8px', padding: '8px', color: 'inherit' }
const primaryBtn: CSSProperties = { background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '8px 12px', cursor: 'pointer', fontWeight: 700 }
const ghostBtn: CSSProperties = { background: 'transparent', color: 'inherit', border: '1px solid #c4b5fd', borderRadius: '8px', padding: '8px 12px', cursor: 'pointer' }
const dangerBtn: CSSProperties = { background: 'rgba(239, 68, 68, 0.12)', color: '#ef4444', border: 'none', borderRadius: '8px', padding: '8px 12px', cursor: 'pointer', fontWeight: 700 }
