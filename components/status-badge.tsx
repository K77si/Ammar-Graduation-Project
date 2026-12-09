import { ticketStatusPresentation } from '@/lib/display'

const TONES: Record<string, { color: string; background: string }> = {
  'معاد فتحه': { color: '#c27a16', background: '#fff4e2' },
  'مفتوحة': { color: '#c27a16', background: '#fff4e2' },
  'قيد المعالجة': { color: '#4274d9', background: '#edf3ff' },
  'بانتظار الموظف': { color: '#8862c2', background: '#f3effb' },
  'منجزة': { color: '#159a74', background: '#e8f7f1' },
  'مغلقة': { color: '#5c6b82', background: '#eef1f6' },
  'ملغاة': { color: '#b4545c', background: '#fdecec' }
}

export function statusTone(status?: string | null) {
  return TONES[status || ''] || TONES['مفتوحة']
}

const LEGEND: Array<[string, string, string?]> = [
  ['مفتوحة', 'بانتظار فني'],
  ['معاد فتحه', 'أُعيد فتحه من رئيس القسم أو مدير النظام', 'reopened'],
  ['قيد المعالجة', 'فني يعمل عليه'],
  ['بانتظار الموظف', 'ينتظر رد الموظف'],
  ['منجزة', 'ينتظر التأكيد'],
  ['مغلقة', 'انتهى'],
  ['ملغاة', 'أُلغي ولن يُعالَج']
]

export function StatusLegend() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
      {LEGEND.map(([status, meaning, kind]) => (
        <div key={status} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ minWidth: '130px' }}>
            {kind === 'reopened' ? <StatusBadge status="مفتوحة" reopenReason="مثال" /> : <StatusBadge status={status} />}
          </span>
          <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{meaning}</span>
        </div>
      ))}
    </div>
  )
}

export function StatusBadge({ status, reopenReason }: { status?: string | null; reopenReason?: string | null }) {
  const label = ticketStatusPresentation(status, reopenReason)
  const tone = TONES[label] || statusTone(status)
  return <ToneBadge label={label} color={tone.color} background={tone.background} />
}

const PRIORITY_TONES: Record<string, { color: string; background: string }> = {
  'عاجل': { color: '#dc2626', background: 'rgba(239, 68, 68, 0.12)' },
  'عادي': { color: '#64748b', background: 'rgba(100, 116, 139, 0.12)' }
}

export function PriorityBadge({ priority }: { priority?: string | null }) {
  const label = priority === 'عاجل' ? 'عاجل' : 'عادي'
  const tone = PRIORITY_TONES[label]
  return <ToneBadge label={label} color={tone.color} background={tone.background} />
}

function ToneBadge({ label, color, background }: { label: string; color: string; background: string }) {
  return (
    <span className="status-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 8px', borderRadius: '7px', fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap', color, background }}>
      <i style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />
      {label}
    </span>
  )
}
