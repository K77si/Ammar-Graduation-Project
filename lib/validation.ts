import { z } from 'zod'
import { ADMIN_CLOSE_REASONS } from '@/lib/workflow'

/** Caller normalizes Arabic/Persian digits before this schema. */
export const employeeNumberSchema = z
  .string()
  .regex(/^\d{4,}$/, 'رقم الموظف يجب أن يكون 4 أرقام على الأقل.')

const PASSWORD_MIN = 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.'
const PASSWORD_BANNED = 'كلمة المرور 123456 غير مسموحة. اختر كلمة أخرى.'
const PASSWORD_STRICT = 'المصادقة الصارمة تتطلب 8 أحرف على الأقل، وفيها حرف ورقم.'
const PASSWORD_LETTER = /[A-Za-z\u0600-\u06FF]/

export function passwordSchema(strict = false) {
  return z.string().superRefine((password, ctx) => {
    if (password.length < 6) {
      ctx.addIssue({ code: 'custom', message: PASSWORD_MIN })
      return
    }
    if (password === '123456') {
      ctx.addIssue({ code: 'custom', message: PASSWORD_BANNED })
      return
    }
    if (strict && (password.length < 8 || !PASSWORD_LETTER.test(password) || !/\d/.test(password))) {
      ctx.addIssue({ code: 'custom', message: PASSWORD_STRICT })
    }
  })
}

const CLOSE_REASON_ERROR = 'اختر سبب الإغلاق.'

/** Built at call time so the workflow constant is initialized. */
export function adminCloseReasonSchema() {
  return z.enum(ADMIN_CLOSE_REASONS, { error: CLOSE_REASON_ERROR })
}

export const outageVoteSchema = z.enum(['yes', 'no'])
