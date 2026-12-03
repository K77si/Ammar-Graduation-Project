import { expect, test } from '@playwright/test'

/**
 * سقالة فتح الأدوار الأربعة. ليست فحص «اسأل سند».
 * تتخطى الدور إذا لم تُضبط متغيرات البيئة، دون طباعة القيم.
 */

type RoleCase = {
  title: string
  numberEnv: string
  passwordEnv: string
  path: string
  marker: string
}

const roles: RoleCase[] = [
  {
    title: 'الموظف',
    numberEnv: 'SANAD_EMPLOYEE_NUMBER',
    passwordEnv: 'SANAD_EMPLOYEE_PASSWORD',
    path: '/employee',
    marker: 'بوابة الموظف',
  },
  {
    title: 'رئيس القسم',
    numberEnv: 'SANAD_HEAD_NUMBER',
    passwordEnv: 'SANAD_HEAD_PASSWORD',
    path: '/employee',
    marker: 'بوابة رئيس القسم',
  },
  {
    title: 'الفني',
    numberEnv: 'SANAD_TECH_NUMBER',
    passwordEnv: 'SANAD_TECH_PASSWORD',
    path: '/technician',
    marker: 'بوابة فني الدعم',
  },
  {
    title: 'مدير النظام',
    numberEnv: 'SANAD_ADMIN_NUMBER',
    passwordEnv: 'SANAD_ADMIN_PASSWORD',
    path: '/',
    marker: 'بوابة مدير النظام',
  },
]

for (const role of roles) {
  test(`يفتح بوابة ${role.title}`, async ({ page }) => {
    const identifier = process.env[role.numberEnv]
    const password = process.env[role.passwordEnv]
    test.skip(
      !identifier || !password,
      `تخطّي ${role.title}: عيّن ${role.numberEnv} و ${role.passwordEnv}. الموقع من PLAYWRIGHT_BASE_URL.`
    )
    if (!identifier || !password) return

    await page.goto('/login')
    await page.locator('#login-identifier').waitFor({ state: 'visible' })
    await page.locator('#login-identifier').fill(identifier)
    await page.locator('#login-password').fill(password)
    await page.getByRole('button', { name: 'دخول سند' }).click()

    await page.waitForURL((url) => url.pathname === role.path, { timeout: 20_000 })
    await expect(page.getByText(role.marker).first()).toBeVisible()
  })
}
