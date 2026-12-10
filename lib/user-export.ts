import ExcelJS from 'exceljs'
import { departmentLabel, roleLabel } from '@/lib/display'

export type UserExportRow = {
  fullName: string
  email: string
  employeeNumber: string
  department: string
  role: string
  approved: boolean
}

const HEADERS = ['الاسم الكامل', 'البريد', 'رقم الموظف', 'القسم', 'الدور', 'الحالة'] as const

export async function buildUsersWorkbook(people: UserExportRow[]) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'سند'
  workbook.created = new Date()
  const sheet = workbook.addWorksheet('المستخدمون', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
    properties: { defaultRowHeight: 22 }
  })
  const header = sheet.addRow([...HEADERS])
  header.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Calibri' }
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E1B4B' } }
  header.alignment = { horizontal: 'right', vertical: 'middle' }
  header.height = 26

  const sorted = [...people].sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'ar'))
  for (const person of sorted) {
    const department = departmentLabel(person.department)
    const row = sheet.addRow([
      person.fullName || '',
      person.email || '',
      person.employeeNumber || '',
      department === 'غير محدد' ? '' : department,
      roleLabel(person.role),
      person.approved ? 'معتمد' : 'بانتظار الاعتماد'
    ])
    row.getCell(3).numFmt = '@'
    row.alignment = { horizontal: 'right', vertical: 'middle' }
  }

  ;[28, 34, 16, 24, 16, 20].forEach((width, index) => {
    sheet.getColumn(index + 1).width = width
  })
  sheet.getColumn(3).numFmt = '@'
  return workbook.xlsx.writeBuffer()
}
