import { defineConfig, devices } from '@playwright/test'

// Entirely routed synthetic HTTPS origins; no app, auth, environment file, or provider.
export default defineConfig({
  testDir: './e2e',
  testMatch: ['website-receptionist.spec.ts', 'website-receptionist-feedback.spec.ts', 'website-callback-time.spec.ts', 'website-calendar-exceptions.spec.ts'],
  outputDir: 'test-results/widget',
  forbidOnly: true,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { ...devices['Desktop Chrome'], serviceWorkers: 'block' },
})
