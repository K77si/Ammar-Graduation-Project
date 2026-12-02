import ExcelJS from 'exceljs'

export type PerformanceExport = {
  period: string
  total: number
  finished: number
  cards: Array<[string, string, string]>
  technicians: Array<{
    name: string
    done: number
    active: number
    resolve: string
    rating: string
    rated: number
  }>
  reviews: Array<{
    technician: string
    ticket: string
    rater: string
    score: number
    level: string
    comment: string
  }>
}

const TITLE = 'FF1E1B4B'

export async function buildPerformanceWorkbook(input: PerformanceExport) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'سند'
  workbook.created = new Date()

  addTableSheet(workbook, 'ملخص الأداء', 'PerformanceSummary', 'تقرير الأداء والتقييمات', `الفترة: ${input.period}`, [
    'البند',
    'القيمة',
    'التوضيح'
  ], [
    ['الفترة', input.period, 'الفترة المختارة في صفحة التحليلات'],
    ['البلاغات في الفترة', input.total, 'البلاغات التي فُتحت خلال الفترة'],
    ['المنجز أو المغلق', input.finished, 'البلاغات المنجزة أو المغلقة من بلاغات الفترة'],
    ...input.cards
  ], [28, 22, 46])

  addTableSheet(workbook, 'أداء الفنيين', 'TechnicianPerformance', 'أداء الفنيين', `الفترة: ${input.period}. «يعمل عليها الآن» هو العمل الحالي غير المنتهي، ولا يتبع الفترة.`, [
    'الفني',
    'أنجز في الفترة',
    'يعمل عليها الآن',
    'متوسط وقت الحل',
    'متوسط التقييم',
    'عدد التقييمات'
  ], input.technicians.map((tech) => [
    tech.name,
    tech.done,
    tech.active,
    tech.resolve,
    tech.rating,
    tech.rated
  ]), [26, 18, 18, 20, 18, 16])

  addTableSheet(workbook, 'التقييمات', 'TechnicianReviews', 'تقييمات الفنيين', `كل صف تقييم واحد على بلاغ منجز أو مغلق ضمن الفترة: ${input.period}.`, [
    'الفني',
    'رقم البلاغ',
    'المقيّم',
    'الدرجة من 5',
    'المستوى',
    'التعليق'
  ], input.reviews.map((review) => [
    review.technician,
    review.ticket,
    review.rater,
    review.score,
    review.level,
    review.comment || '—'
  ]), [24, 16, 22, 14, 14, 48])

  return workbook.xlsx.writeBuffer()
}

function addTableSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  tableName: string,
  title: string,
  note: string,
  columns: string[],
  rows: Array<Array<string | number>>,
  widths: number[]
) {
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
    properties: { defaultRowHeight: 22 }
  })
  sheet.mergeCells(1, 1, 1, columns.length)
  const titleCell = sheet.getCell(1, 1)
  titleCell.value = title
  titleCell.font = { bold: true, size: 16, color: { argb: TITLE }, name: 'Calibri' }
  titleCell.alignment = { horizontal: 'right', vertical: 'middle' }
  sheet.getRow(1).height = 28

  sheet.mergeCells(2, 1, 2, columns.length)
  const noteCell = sheet.getCell(2, 1)
  noteCell.value = note
  noteCell.font = { size: 11, color: { argb: 'FF475569' }, name: 'Calibri' }
  noteCell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true }
  sheet.getRow(2).height = 32

  const body = rows.length ? rows : [columns.map((_, index) => (index === 0 ? 'لا توجد بيانات في هذه الفترة' : '—'))]
  sheet.addTable({
    name: tableName,
    ref: 'A3',
    headerRow: true,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: columns.map((name) => ({ name, filterButton: true })),
    rows: body
  })
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width })
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true }
    })
  })
  if (sheetName === 'ملخص الأداء') sheet.getCell(4, 2).numFmt = '@'
  if (sheetName === 'التقييمات') {
    for (let index = 4; index <= sheet.rowCount; index += 1) sheet.getCell(index, 2).numFmt = '@'
  }
}
