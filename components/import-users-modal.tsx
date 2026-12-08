'use client'

import { useRef, useState } from 'react'
import { FileSpreadsheet, X } from 'lucide-react'
import { COMPANY_DOMAIN, roleLabel } from '@/lib/display'
import type { ImportRow } from '@/lib/user-import-types'

type AuthFetch = (url: string, method: string, body: string) => Promise<Response>

function existingLabel(rows: ImportRow[]) {
  const names = rows.map((row) => row.existingName || row.fullName).filter(Boolean)
  const shown = names.slice(0, 8).join('، ')
  const rest = names.length - 8
  return rest > 0 ? `${shown}، وغيرها ${rest}.` : `${shown}.`
}

function rowStatus(row: ImportRow, readd: boolean | null) {
  if (row.error) return row.error
  if (row.existing && readd === true) return 'سيُحدَّث'
  if (row.existing && readd === false) return 'لن يُضاف'
  if (row.existing) return 'مضاف مسبقاً'
  return 'جاهز'
}

const fieldStyle = {
  width: '100%',
  background: 'var(--field)',
  border: '1px solid var(--field-border)',
  borderRadius: '8px',
  padding: '10px',
  color: 'var(--text)',
  outline: 'none'
} as const

export function ImportUsersModal({
  departments,
  authFetch,
  onClose,
  onDone
}: {
  departments: string[]
  authFetch: AuthFetch
  onClose: () => void
  onDone: (message: string, tone: 'ok' | 'error') => void
}) {
  const [defaultPassword, setDefaultPassword] = useState('Sanad2026')
  const [rows, setRows] = useState<ImportRow[]>([])
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [failures, setFailures] = useState<Array<{ line: number; fullName: string; error: string }>>([])
  const [readd, setReadd] = useState<boolean | null>(null)
  const fileRef = useRef<File | null>(null)

  const existing = rows.filter((row) => row.existing && !row.error)
  const ready = rows.filter((row) => !row.error && (!row.existing || readd === true))

  const readFile = async (file: File, password = defaultPassword) => {
    setError('')
    setFailures([])
    setRows([])
    setReadd(null)
    const lower = file.name.toLowerCase()
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xlsm')) {
      setError('ارفع ملف إكسل بصيغة xlsx.')
      return
    }
    if (file.size > 2_000_000) {
      setError('الملف أكبر من 2 ميغابايت.')
      return
    }
    setBusy('جاري قراءة الملف...')
    setFileName(file.name)
    fileRef.current = file
    const bytes = new Uint8Array(await file.arrayBuffer())
    let binary = ''
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    }
    const response = await authFetch('/api/users/import', 'POST', JSON.stringify({
      mode: 'preview',
      fileBase64: btoa(binary),
      defaultPassword: password
    }))
    const result = await response.json().catch(() => ({ error: 'تعذر قراءة الملف.' }))
    setBusy('')
    if (!response.ok) {
      setError(result.error || 'تعذر قراءة الملف.')
      return
    }
    setRows(Array.isArray(result.rows) ? result.rows : [])
  }

  const save = async () => {
    if (!ready.length || busy) return
    setError('')
    setFailures([])
    const failed: Array<{ line: number; fullName: string; error: string }> = []
    let created = 0
    let updated = 0
    let waiting = false
    for (let index = 0; index < ready.length; index += 15) {
      const slice = ready.slice(index, index + 15)
      setBusy(`جاري الحفظ ${Math.min(index + slice.length, ready.length)} من ${ready.length}`)
      const response = await authFetch('/api/users/import', 'POST', JSON.stringify({
        mode: 'create',
        users: slice.map((row) => ({
          line: row.line,
          fullName: row.fullName,
          username: row.username,
          email: row.email,
          employeeNumber: row.employeeNumber,
          department: row.department,
          role: row.role,
          password: row.password,
          updateExisting: row.existing === true
        }))
      }))
      const result = await response.json().catch(() => ({ error: 'تعذر حفظ الدفعة.' }))
      if (!response.ok) {
        slice.forEach((row) => failed.push({ line: row.line, fullName: row.fullName, error: result.error || 'تعذر حفظ الدفعة.' }))
        break
      }
      created += Number(result.created || 0)
      updated += Number(result.updated || 0)
      waiting = waiting || result.waiting === true
      const batch = Array.isArray(result.results) ? result.results : []
      batch.filter((item: { ok?: boolean }) => !item.ok).forEach((item: { line?: number; fullName?: string; error?: string }) => {
        failed.push({ line: item.line || 0, fullName: item.fullName || '', error: item.error || 'تعذر إنشاء الحساب.' })
      })
    }
    setBusy('')
    setFailures(failed)
    const saved = created + updated
    const summary = [
      created ? `تم إنشاء ${created} حساباً` : '',
      updated ? `تم تحديث ${updated} حساباً` : '',
      waiting ? 'بعض الحسابات بانتظار الاعتماد' : '',
      failed.length ? `تعذر ${failed.length}` : ''
    ].filter(Boolean).join('. ')
    if (saved > 0) onDone(`${summary}.`, failed.length ? 'error' : 'ok')
    if (saved > 0 && failed.length === 0) onClose()
    else if (!saved) setError('لم يُنشأ أي حساب. راجع الأخطاء في الجدول.')
    else setRows((current) => current.filter((row) => failed.some((item) => item.line === row.line)))
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }} style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px' }}>
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '1.5rem', width: '100%', maxWidth: '860px', maxHeight: '90vh', overflow: 'auto', color: 'var(--text)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h3 style={{ fontSize: '18px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}><FileSpreadsheet size={20} color="#8b5cf6" /> استيراد مستخدمين من إكسل</h3>
          <button type="button" onClick={onClose} disabled={!!busy} aria-label="إغلاق" title="إغلاق" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <p style={{ margin: '0 0 12px', color: '#64748b', fontSize: '13px', lineHeight: 1.8 }}>
          الأعمدة: الاسم الكامل، البريد، رقم الموظف، كلمة المرور، القسم، الدور. رقم الموظف 4 أرقام على الأقل ولا يتكرر. البريد يكون قبل {COMPANY_DOMAIN} أو كاملاً. الدور: موظف، رئيس قسم، أو فني دعم. مدير النظام يُضاف من زر إضافة مستخدم.
        </p>
        <p style={{ margin: '0 0 12px', color: '#64748b', fontSize: '12px', lineHeight: 1.7 }}>
          الأقسام المسجّلة الآن: {departments.length ? departments.join('، ') : 'لا توجد أقسام في الإعدادات بعد.'}
        </p>
        <label htmlFor="import-password" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>كلمة المرور للصفوف التي بلا كلمة في الملف</label>
        <input id="import-password" type="text" value={defaultPassword} onChange={(event) => setDefaultPassword(event.target.value)} onBlur={(event) => { if (fileRef.current) void readFile(fileRef.current, event.target.value) }} dir="ltr" style={{ ...fieldStyle, marginBottom: '12px' }} />
        <label htmlFor="import-file" style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>ملف الإكسل</label>
        <input id="import-file" type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readFile(file) }} style={{ ...fieldStyle, marginBottom: '12px' }} />
        {fileName && <small style={{ display: 'block', marginBottom: '10px', color: '#64748b' }}>{fileName}</small>}
        {error && <div style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '10px', borderRadius: '8px', fontSize: '13px', marginBottom: '12px', textAlign: 'center' }}>{error}</div>}
        {!!existing.length && (
          <div style={{ background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(217, 119, 6, 0.35)', borderRadius: '12px', padding: '12px 14px', marginBottom: '12px' }}>
            <p style={{ margin: '0 0 8px', fontWeight: 800, lineHeight: 1.7 }}>ترا هذه الحسابات مضافة مسبقاً. تبي تضيفها مرة أخرى؟</p>
            <p style={{ margin: '0 0 10px', fontSize: '13px', lineHeight: 1.7 }}>{existingLabel(existing)}</p>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" onClick={() => setReadd(true)} style={{ background: readd === true ? '#8b5cf6' : 'transparent', color: readd === true ? '#fff' : 'var(--text)', border: '1px solid #8b5cf6', borderRadius: '8px', padding: '8px 14px', fontWeight: 800, cursor: 'pointer' }}>نعم</button>
              <button type="button" onClick={() => setReadd(false)} style={{ background: readd === false ? '#0f172a' : 'transparent', color: readd === false ? '#fff' : 'var(--text)', border: '1px solid var(--border)', borderRadius: '8px', padding: '8px 14px', fontWeight: 800, cursor: 'pointer' }}>لا</button>
            </div>
            {readd === true && <p style={{ margin: '8px 0 0', fontSize: '12px' }}>سيتم تحديث هذه الحسابات من الملف.</p>}
            {readd === false && <p style={{ margin: '8px 0 0', fontSize: '12px' }}>لن تُضاف هذه الحسابات مرة أخرى.</p>}
          </div>
        )}
        {!!rows.length && (
          <div style={{ overflow: 'auto', border: '1px solid var(--border)', borderRadius: '12px', marginBottom: '12px' }}>
            <table className="import-preview" style={{ borderCollapse: 'collapse', fontSize: '12px', lineHeight: 1.3 }}>
              <thead>
                <tr style={{ background: 'var(--field)', textAlign: 'right' }}>
                  {['الصف', 'الاسم', 'البريد', 'رقم الموظف', 'القسم', 'الدور', 'الحالة'].map((title) => (
                    <th key={title} style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.line} style={{ borderTop: '1px solid var(--border)' }}>
                    <td>{row.line}</td>
                    <td>{row.fullName || '—'}</td>
                    <td className="latin">{row.email || '—'}</td>
                    <td className="latin">{row.employeeNumber || '—'}</td>
                    <td>{row.department || '—'}</td>
                    <td>{row.role ? roleLabel(row.role) : '—'}</td>
                    <td style={{ color: row.error ? '#ef4444' : row.existing ? '#b45309' : '#059669' }}>{rowStatus(row, readd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!!failures.length && (
          <div style={{ marginBottom: '12px', fontSize: '12px', color: '#ef4444', lineHeight: 1.7 }}>
            {failures.map((item) => <div key={`${item.line}-${item.fullName}`}>الصف {item.line}: {item.fullName} — {item.error}</div>)}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <small style={{ color: '#64748b' }}>{rows.length ? `الجاهز للحفظ: ${ready.length} من ${rows.length}` : 'ارفع الملف لمراجعة الصفوف قبل الحفظ.'}</small>
          <button type="button" disabled={!ready.length || !!busy} onClick={() => void save()} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: '8px', padding: '12px 16px', fontWeight: 700, cursor: ready.length && !busy ? 'pointer' : 'default', opacity: ready.length && !busy ? 1 : 0.6 }}>
            {busy || `حفظ ${ready.length} حساباً`}
          </button>
        </div>
      </div>
    </div>
  )
}
