import ExcelJS from 'exceljs'
import { COMPANY_DOMAIN, TECH_DEPARTMENT, departmentLabel, employeeNumberError, normalizeDigits, passwordError, storedDepartment } from '@/lib/display'
import type { ImportRow } from '@/lib/user-import-types'

export type { ImportRow } from '@/lib/user-import-types'

const MAX_ROWS = 300

const HEADER_FIELDS = {
  fullName: ['الاسم الكامل', 'الاسم', 'full name', 'fullname', 'name'],
  email: ['البريد', 'البريد الإلكتروني', 'اسم المستخدم', 'username', 'email'],
  employeeNumber: ['رقم الموظف', 'الرقم الوظيفي', 'employee number', 'employee_number', 'employeenumber'],
  password: ['كلمة المرور', 'كلمة المرور الأولية', 'كلمة السر', 'password'],
  department: ['القسم', 'department'],
  role: ['الدور', 'الصلاحية', 'الصلاحية (الدور)', 'role']
} as const

const ROLE_VALUES: Record<string, string> = {
  موظف: 'user',
  user: 'user',
  employee: 'user',
  'رئيس قسم': 'department_head',
  'رئيس القسم': 'department_head',
  department_head: 'department_head',
  فني: 'technician',
  'فني دعم': 'technician',
  technician: 'technician',
  manager: 'technician',
  'مدير نظام': 'admin',
  admin: 'admin'
}

export async function readUserSheet(buffer: Buffer, defaultPassword = '') {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as Parameters<ExcelJS.Xlsx['load']>[0])

  let sheet: ExcelJS.Worksheet | undefined
  let headerRow = 0
  let columns: Partial<Record<keyof typeof HEADER_FIELDS, number>> = {}
  for (const candidate of workbook.worksheets) {
    const limit = Math.min(candidate.rowCount || 0, 15)
    for (let index = 1; index <= limit; index += 1) {
      const found = mapHeader(candidate.getRow(index))
      if (found) {
        sheet = candidate
        headerRow = index
        columns = found
        break
      }
    }
    if (sheet) break
  }
  if (!sheet || !headerRow || columns.fullName === undefined || columns.email === undefined || columns.employeeNumber === undefined || columns.department === undefined || columns.role === undefined) {
    return {
      error: 'أعمدة الملف غير مكتملة. المطلوب: الاسم الكامل، البريد، رقم الموظف، القسم، الدور.',
      rows: [] as ImportRow[]
    }
  }

  const sharedPassword = defaultPassword.trim()
  const rows: ImportRow[] = []
  const last = Math.min(sheet.rowCount || headerRow, headerRow + MAX_ROWS + 5)
  for (let index = headerRow + 1; index <= last; index += 1) {
    if (rows.length >= MAX_ROWS) {
      return { error: `الحد الأقصى للاستيراد ${MAX_ROWS} صفاً في الملف الواحد.`, rows: [] as ImportRow[] }
    }
    const row = sheet.getRow(index)
    const fullName = cellText(row.getCell(columns.fullName).value)
    const emailCell = cellText(row.getCell(columns.email).value)
    const employeeNumber = normalizeDigits(cellText(row.getCell(columns.employeeNumber).value)).replace(/\D/g, '')
    const department = cellText(row.getCell(columns.department).value)
    const roleCell = cellText(row.getCell(columns.role).value)
    const passwordCell = columns.password ? cellText(row.getCell(columns.password).value) : ''
    if (!fullName && !emailCell && !employeeNumber && !department && !roleCell && !passwordCell) continue
    const password = passwordCell || sharedPassword

    const parsed = parseIdentity(emailCell)
    const roleKey = roleCell.trim().toLowerCase()
    const role = ROLE_VALUES[roleCell.trim()] || ROLE_VALUES[roleKey] || ''
    const draft: ImportRow = {
      line: index,
      fullName: fullName.trim(),
      username: parsed.username,
      email: parsed.email,
      employeeNumber,
      department: department.trim(),
      role,
      password,
      error: ''
    }
    draft.error = parsed.error || rowError(draft, roleCell)
    rows.push(draft)
  }
  if (!rows.length) return { error: 'لا توجد صفوف بيانات تحت العناوين.', rows }
  markSheetDuplicates(rows)
  return { rows }
}

export type KnownAccount = {
  id: string
  fullName: string
  email: string
  username: string
  employeeNumber: string
}

export function reviewImportRows(
  rows: ImportRow[],
  options: {
    knownDepartments: string[]
    strict: boolean
    takenEmails: Set<string>
    takenUsernames: Set<string>
    takenNumbers: Set<string>
    accounts?: KnownAccount[]
  }
) {
  const known = new Set(options.knownDepartments.map((item) => departmentLabel(item)))
  return rows.map((row) => {
    if (row.error) return row
    const next = { ...row, existing: false, existingName: '' }
    if (next.role === 'admin') {
      next.error = 'مدير النظام يُضاف يدوياً بعد تحقق المالك.'
      return next
    }
    const stored = storedDepartment(next.role, next.department)
    if ('error' in stored) {
      next.error = stored.error
      return next
    }
    next.department = stored.department
    if (next.department !== TECH_DEPARTMENT && !known.has(departmentLabel(next.department))) {
      next.error = 'القسم غير موجود في إعدادات الأقسام.'
      return next
    }
    const weak = passwordError(next.password, options.strict)
    if (weak) {
      next.error = weak
      return next
    }
    const accounts = options.accounts
    if (accounts) {
      const matches = accounts.filter((account) => sameAccount(next, account))
      const ids = new Set(matches.map((account) => account.id))
      if (ids.size > 1) {
        next.error = 'البيانات تطابق أكثر من حساب.'
        return next
      }
      if (ids.size === 1) {
        next.existing = true
        next.existingName = matches[0].fullName || next.fullName
      }
      return next
    }
    if (options.takenEmails.has(next.email) || options.takenUsernames.has(next.username)) {
      next.error = 'هذا البريد أو اسم المستخدم مستخدم لحساب آخر.'
      return next
    }
    if (options.takenNumbers.has(next.employeeNumber)) {
      next.error = 'رقم الموظف مستخدم لحساب آخر.'
    }
    return next
  })
}

function sameAccount(row: ImportRow, account: KnownAccount) {
  const email = account.email.trim().toLowerCase()
  const username = account.username.trim().toLowerCase()
  const number = account.employeeNumber.trim()
  return Boolean(
    (row.email && email === row.email) ||
    (row.username && username === row.username) ||
    (row.employeeNumber && number === row.employeeNumber)
  )
}

function mapHeader(row: ExcelJS.Row) {
  const columns: Partial<Record<keyof typeof HEADER_FIELDS, number>> = {}
  row.eachCell({ includeEmpty: false }, (cell, index) => {
    const name = headerKey(cellText(cell.value))
    if (!name) return
    for (const field of Object.keys(HEADER_FIELDS) as Array<keyof typeof HEADER_FIELDS>) {
      if (HEADER_FIELDS[field].some((alias) => headerKey(alias) === name)) columns[field] = index
    }
  })
  if (columns.fullName && columns.email && columns.employeeNumber && columns.department && columns.role) return columns
  return null
}

function headerKey(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function parseIdentity(value: string) {
  const raw = value.trim().toLowerCase()
  if (!raw) return { username: '', email: '', error: 'البريد مطلوب.' }
  const domain = COMPANY_DOMAIN.toLowerCase()
  const local = raw.includes('@') ? (raw.endsWith(domain) ? raw.slice(0, -domain.length) : '') : raw
  if (raw.includes('@') && !local) return { username: '', email: '', error: `البريد يجب أن ينتهي بـ ${COMPANY_DOMAIN}` }
  const username = local.trim()
  if (!username || !/^[a-z0-9._]+$/.test(username)) {
    return { username: '', email: '', error: 'البريد يقبل حروفاً إنجليزية وأرقاماً ونقطة وشرطة سفلية فقط.' }
  }
  return { username, email: username + COMPANY_DOMAIN, error: '' }
}

function rowError(row: ImportRow, roleCell: string) {
  if (!row.fullName) return 'الاسم الكامل مطلوب.'
  if (!row.employeeNumber || employeeNumberError(row.employeeNumber)) return employeeNumberError(row.employeeNumber) || 'رقم الموظف يجب أن يكون 4 أرقام على الأقل.'
  if (!roleCell.trim()) return 'الدور مطلوب.'
  if (!row.role) return 'الدور غير معروف. اكتب: موظف، أو رئيس قسم، أو فني دعم.'
  if (!row.department) return 'القسم مطلوب.'
  if (!row.password) return 'كلمة المرور مطلوبة في الملف، أو اكتب كلمة موحّدة قبل الرفع.'
  return ''
}

function markSheetDuplicates(rows: ImportRow[]) {
  const seenEmail = new Map<string, number>()
  const seenNumber = new Map<string, number>()
  for (const row of rows) {
    if (row.error) continue
    const emailLine = seenEmail.get(row.email)
    const numberLine = seenNumber.get(row.employeeNumber)
    if (emailLine) row.error = `البريد مكرر في الصف ${emailLine}.`
    else if (numberLine) row.error = `رقم الموظف مكرر في الصف ${numberLine}.`
    else {
      seenEmail.set(row.email, row.line)
      seenNumber.set(row.employeeNumber, row.line)
    }
  }
}

function cellText(value: ExcelJS.CellValue) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value).trim()
  if (value instanceof Date) return ''
  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') return value.text.trim()
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue)
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((item) => item.text || '').join('').trim()
    }
  }
  return ''
}
