export type NoteAudience = 'staff' | 'admin'

export type TicketNoteRow = {
  id: string
  author_name: string
  body: string
  created_at: string
  audience?: NoteAudience | null
}

const NOTE_PREFIX = /^⟦(admin|staff)⟧([\s\S]*)$/

export function normalizeNoteAudience(value?: string | null): NoteAudience {
  return value === 'admin' ? 'admin' : 'staff'
}

export function packNoteBody(text: string, audience: NoteAudience) {
  const trimmed = text.trim()
  if (audience === 'admin') return `⟦admin⟧${trimmed}`
  return trimmed
}

function stripEmbeddedAudience(body: string) {
  const match = body.match(NOTE_PREFIX)
  return match ? match[2].trim() : body
}

export function parseTicketNote(row: TicketNoteRow) {
  const fromColumn = normalizeNoteAudience(row.audience)
  if (row.audience === 'admin' || row.audience === 'staff') {
    return { audience: fromColumn, body: stripEmbeddedAudience(row.body) }
  }
  const match = row.body.match(NOTE_PREFIX)
  if (match) return { audience: normalizeNoteAudience(match[1]), body: match[2].trim() }
  return { audience: 'staff' as const, body: row.body }
}

export function noteAudienceLabel(audience: NoteAudience) {
  return audience === 'admin' ? 'مدير النظام فقط' : 'الفريق'
}

export function canSeeTicketNote(actor: 'employee' | 'head' | 'technician' | 'admin', audience: NoteAudience) {
  if (actor !== 'technician' && actor !== 'admin') return false
  if (actor === 'admin') return true
  return audience === 'staff'
}

export function visibleTicketNotes(notes: TicketNoteRow[], actor: 'employee' | 'head' | 'technician' | 'admin') {
  return notes
    .map((item) => ({ ...item, ...parseTicketNote(item) }))
    .filter((item) => canSeeTicketNote(actor, item.audience))
}