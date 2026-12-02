const ExcelJS = require('exceljs')
const path = require('path')

const password = 'Sanad2026'
const headers = ['الاسم الكامل', 'البريد', 'رقم الموظف', 'كلمة المرور', 'القسم', 'الدور']

const batches = [
  {
    file: 'users-batch-1.xlsx',
    rows: [
      ['نورة الحربي', 'nora.harbi', '880100001', password, 'الموارد البشرية', 'موظف'],
      ['فهد العتيبي', 'fahad.otaibi', '880100002', password, 'المالية', 'موظف'],
      ['ريم القحطاني', 'reem.qahtani', '880100003', password, 'الإدارة', 'رئيس قسم'],
      ['سلطان الدوسري', 'sultan.dosari', '880100004', password, 'العمليات', 'موظف'],
      ['لين الشمري', 'leen.shamri', '880100005', password, 'التسويق', 'موظف'],
      ['ماجد السبيعي', 'majed.subaie', '880100006', password, 'الدعم التقني', 'فني دعم'],
      ['هند المالكي', 'hind.malki', '880100007', password, 'الموارد البشرية', 'موظف'],
      ['عبدالرحمن الغامدي', 'abdulrahman.ghamdi', '880100008', password, 'المالية', 'موظف'],
      ['جود العنزي', 'joud.anzi', '880100009', password, 'الإدارة', 'موظف'],
      ['تركي الشهري', 'turki.shehri', '880100010', password, 'العمليات', 'رئيس قسم']
    ]
  },
  {
    file: 'users-batch-2.xlsx',
    rows: [
      ['سارة الزهراني', 'sara.zahrani', '880200001', password, 'التسويق', 'موظف'],
      ['خالد المطيري', 'khaled.mutairi', '880200002', password, 'الموارد البشرية', 'موظف'],
      ['دانة البلوي', 'dana.balawi', '880200003', password, 'المالية', 'رئيس قسم'],
      ['ياسر الحارثي', 'yasser.harithi', '880200004', password, 'الدعم التقني', 'فني دعم'],
      ['مشاعل الرشيد', 'mashael.rasheed', '880200005', password, 'الإدارة', 'موظف'],
      ['بدر العمري', 'bader.omari', '880200006', password, 'العمليات', 'موظف'],
      ['أمل السلمي', 'amal.sulami', '880200007', password, 'التسويق', 'موظف'],
      ['نايف القرني', 'nayef.qarni', '880200008', password, 'الموارد البشرية', 'موظف'],
      ['لمى الجهني', 'lama.juhani', '880200009', password, 'المالية', 'موظف'],
      ['حصة العجلان', 'hissa.ajlan', '880200010', password, 'الإدارة', 'موظف']
    ]
  }
]

const note = [
  'تعليمات',
  'البريد: اكتب الجزء الإنجليزي فقط، مثل nora.harbi، أو البريد كاملاً nora.harbi@company.com',
  'رقم الموظف: 9 أرقام، ولا يتكرر.',
  'الدور: موظف، أو رئيس قسم، أو فني دعم. فني الدعم قسمه الدعم التقني.',
  'مدير النظام لا يُستورد من الإكسل.',
  'كلمة المرور في الملفين: Sanad2026 ويغيّرها الموظف عند أول دخول إذا كان الإعداد مفعّلاً.',
  'القسم يجب أن يطابق اسماً موجوداً في إعدادات سند.'
]

async function writeBook(batch) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('المستخدمون', { views: [{ rightToLeft: true }] })
  sheet.addRow(headers)
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } }
  batch.rows.forEach((values) => {
    const row = sheet.addRow(values)
    row.getCell(2).numFmt = '@'
    row.getCell(3).numFmt = '@'
    row.getCell(4).numFmt = '@'
  })
  sheet.columns = [
    { width: 24 },
    { width: 24 },
    { width: 16 },
    { width: 16 },
    { width: 20 },
    { width: 14 }
  ]
  const help = workbook.addWorksheet('تعليمات', { views: [{ rightToLeft: true }] })
  note.forEach((line) => help.addRow([line]))
  help.getColumn(1).width = 110
  const target = path.join(__dirname, '..', 'public', 'samples', batch.file)
  await workbook.xlsx.writeFile(target)
}

async function main() {
  for (const batch of batches) await writeBook(batch)
}

main()
