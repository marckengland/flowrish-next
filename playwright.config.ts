import { defineConfig, devices } from '@playwright/test'

/**
 * Load `.env` into the Playwright *runner* process. The webServer child
 * (`npm run dev`) loads `.env` itself, but the test runner does not — so specs
 * like `auth.setup.ts` that read Supabase creds from `process.env` would see
 * `undefined` under a plain `playwright test`. Guarded with try/catch so CI
 * environments that inject env vars directly (no `.env` file) keep working.
 */
// Capture whether the *ambient* environment already selected a deployed
// target BEFORE we read `.env`. The `test:e2e:prod` script injects
// `PLAYWRIGHT_BASE_URL` via `node --env-file=.env …`, so it's present here;
// the plain `test:e2e` run has no ambient value.
const ambientBaseUrl = process.env.PLAYWRIGHT_BASE_URL

try {
  ;(process as unknown as { loadEnvFile?: (path: string) => void }).loadEnvFile?.(
    '.env',
  )
} catch {
  // No .env file present — rely on the ambient environment.
}

// `.env` may define `PLAYWRIGHT_BASE_URL` for the prod script's benefit, but a
// value that only appeared because we just loaded `.env` must NOT silently
// redirect the default local `test:e2e` run at production. Only an ambient
// value (set by the prod script or an explicit `PLAYWRIGHT_BASE_URL=… npx
// playwright test`) counts as opting into a deployed target.
if (!ambientBaseUrl && process.env.PLAYWRIGHT_BASE_URL) {
  delete process.env.PLAYWRIGHT_BASE_URL
}

/**
 * Dedicated port for the Playwright-managed local dev server. Kept off the
 * default :3000 so a fresh server (with up-to-date middleware) is always
 * started for the test run, independent of any dev server the user is running.
 */
const LOCAL_E2E_PORT = 3100

/**
 * Playwright config for end-to-end smoke tests.
 *
 * Runs in two phases:
 *   1. `setup` project — signs in once and persists the auth state to
 *      `e2e/.auth/user.json` (a Supabase admin-minted magic link is
 *      followed in `e2e/auth.setup.ts`).
 *   2. `chromium` project — replays the saved storage state and runs
 *      the actual smoke tests against the authed dashboard.
 *
 * Required env vars (read from `.env`):
 *   - NEXT_PUBLIC_SUPABASE_URL
 *   - SUPABASE_SECRET_KEY (service role key)
 *   - E2E_TEST_USER_EMAIL (an existing user in the org you want to test)
 *
 * Run with:
 *   npm run test:e2e          # local dev server (auto-started)
 *   npm run test:e2e:prod     # against a deployed URL (read-only smoke)
 *
 * ── Prod profile ────────────────────────────────────────────────────────────
 * A "prod" run is any run pointed at a deployed URL, detected by the presence
 * of `PLAYWRIGHT_BASE_URL`. Because Playwright's `workers`/`fullyParallel`/
 * `retries` are GLOBAL (not per-project), the profile is env-driven here rather
 * than expressed as an extra project. Against prod we serialize and slow down
 * so we don't burst past the app's Upstash rate limiter (sliding window), and
 * we skip any `@write` specs unless `E2E_ALLOW_WRITES=1` is set — so a prod run
 * never mutates the live database by accident.
 */
const isProd = Boolean(process.env.PLAYWRIGHT_BASE_URL)

export default defineConfig({
  testDir: './e2e',
  // Serialize against prod (one worker, no intra-file parallelism) to respect
  // the rate limiter. Locally we still parallelize for speed.
  fullyParallel: !isProd,
  forbidOnly: !!process.env.CI,
  retries: isProd ? 2 : process.env.CI ? 1 : 0,
  workers: isProd || process.env.CI ? 1 : undefined,
  // Real network + cold serverless need more headroom than localhost.
  timeout: isProd ? 60_000 : 30_000,
  expect: { timeout: isProd ? 15_000 : 5_000 },
  // Guard: don't run write/destructive specs against a deployed environment
  // unless explicitly opted in. Read-only smoke tests always run.
  grepInvert: [
    /@rehearsal/,
    ...(isProd && process.env.E2E_ALLOW_WRITES !== '1' ? [/@write/] : []),
  ],
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${LOCAL_E2E_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // Optional rate-limit bypass for CI/repeated prod runs. Only sent when
    // E2E_BYPASS_TOKEN is set; the app must validate it server-side (not
    // wired by default — see the PR discussion on prod-security tradeoffs).
    extraHTTPHeaders: process.env.E2E_BYPASS_TOKEN
      ? { 'x-e2e-bypass': process.env.E2E_BYPASS_TOKEN }
      : {},
  },
  projects: [
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: 'chromium',
      testMatch: [
        'ai-provider-model-label.spec.ts',
        'ai-provider-settings.spec.ts',
        'business-calendar-exceptions.spec.ts',
        'cadence-flow.spec.ts',
        'callback-notifications-smoke.spec.ts',
        'callback-notifications.spec.ts',
        'callback-performance-smoke.spec.ts',
        'callback-performance.spec.ts',
        'callback-response-smoke.spec.ts',
        'callback-response.spec.ts',
        'conversation-drafts.spec.ts',
        'follow-ups.spec.ts',
        'forms.spec.ts',
        'knowledge-gaps.spec.ts',
        'knowledge.spec.ts',
        'mailbox-sync.spec.ts',
        'preferred-callback-time.spec.ts',
        'public-site-address.spec.ts',
        'receptionist-callback-inbox-smoke.spec.ts',
        'receptionist-callback-inbox.spec.ts',
        'receptionist-home-smoke.spec.ts',
        'receptionist-home.spec.ts',
        'receptionist-installation-smoke.spec.ts',
        'receptionist-installation.spec.ts',
        'receptionist-microphone.spec.ts',
        'receptionist-preview.spec.ts',
        'receptionist-readiness.spec.ts',
        'receptionist-rehearsals.spec.ts',
        'receptionist-setup-smoke.spec.ts',
        'receptionist-setup.spec.ts',
        'receptionist.spec.ts',
        'rehearsal-faq.spec.ts',
        'smoke.spec.ts',
        'visitor-feedback-admin.spec.ts',
        'visitor-feedback-smoke.spec.ts',
        'website-receptionist-admin.spec.ts',
      ],
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'e2e/.auth/user.json',
      },
      dependencies: ['setup'],
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        // Fail on a busy port. Only Playwright may stop the server it starts.
        command: `npm run dev -- --port ${LOCAL_E2E_PORT}`,
        url: `http://localhost:${LOCAL_E2E_PORT}`,
        reuseExistingServer: false,
        timeout: 120_000,
      },
})
