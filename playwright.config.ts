import { defineConfig, devices } from '@playwright/test'

/**
 * يفتح البوابات الأربع عند توفر بيانات الدخول في البيئة.
 * لا يطبع الأسرار. إن غابت البيانات يتخطى الاختبار ولا يفشل البناء.
 *
 * PLAYWRIGHT_BASE_URL  الافتراضي http://127.0.0.1:3000
 * SANAD_EMPLOYEE_NUMBER / SANAD_EMPLOYEE_PASSWORD
 * SANAD_HEAD_NUMBER / SANAD_HEAD_PASSWORD
 * SANAD_TECH_NUMBER / SANAD_TECH_PASSWORD
 * SANAD_ADMIN_NUMBER / SANAD_ADMIN_PASSWORD
 *
 * المتصفح مرة واحدة: npx playwright install chromium
 * التشغيل: npm run test:e2e
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL,
    locale: 'ar-SA',
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
})
