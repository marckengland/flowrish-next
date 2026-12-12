import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect as playwrightExpect } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { stopChildren } from './rehearsal-safety.mjs'

// First navigation in a cold Next development server compiles the route.
const expect = playwrightExpect.configure({ timeout: 30000 })

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

// Only the identity provider is simulated. The application exchanges its
// magic link, writes the session cookie and resolves permissions normally.
function identityProvider(user) {
  const token = randomUUID()
  return createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/auth/v1/verify' && request.method === 'POST') {
      response.end(JSON.stringify({
        access_token: token, refresh_token: randomUUID(),
        expires_in: 3600, token_type: 'bearer', user,
      }))
    } else if (request.url === '/auth/v1/user' && request.headers.authorization === `Bearer ${token}`) {
      response.end(JSON.stringify(user))
    } else {
      response.writeHead(401).end('{}')
    }
  })
}

async function seed(db, user) {
  const org = await db.organization.create({ data: { name: 'Synthetic CRM', slug: randomUUID() } })
  const organizationId = org.id
  const team = await db.team.create({ data: { name: 'Sales', organizationId } })
  const role = await db.role.create({ data: {
    name: 'OWNER', hierarchy: 0, organizationId,
    permissions: { create: ['leads:read', 'leads:write', 'contacts:read', 'contacts:write'].map(key => ({ key })) },
  } })
  await db.user.create({ data: {
    authId: user.id, name: 'Synthetic Owner', email: user.email,
    organizationMemberships: { create: { organizationId, isDefault: true } },
    teamMemberships: { create: { teamId: team.id, roleId: role.id } },
  } })
  return organizationId
}

async function exercise(browser, baseURL, db, organizationId) {
  const signIn = async (destination) => {
    const page = await browser.newPage({ baseURL, timezoneId: 'Asia/Manila', serviceWorkers: 'block' })
    page.setDefaultTimeout(60000)
    await page.route('**/*', route => new URL(route.request().url()).origin === baseURL
      ? route.continue() : route.abort())
    console.log('Signing into', destination)
    await page.goto('/auth/confirm?type=magiclink&token_hash=synthetic&next=' + destination)
    await expect(page).toHaveURL(baseURL + destination)
    return page
  }

  const page = await signIn('/csv')
  const csv = 'First Name,Last Name,Title,Company Name,Email\r\nJamie,Example,"Sales\nManager",Original Company,jamie@example.test'
  const form = page.getByRole('region', { name: 'Import your CSV' })
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    form.getByRole('button', { name: 'Choose CSV file' }).click(),
  ])
  await chooser.setFiles({
    name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  })
  await form.getByRole('button', { name: 'Preview' }).click()
  await expect(form.getByRole('table').locator('tbody tr')).toHaveCount(1)
  await expect(form.getByRole('table')).toContainText('jamie@example.test')
  const importButton = form.getByRole('button', { name: 'Import 1 row', exact: true })
  await db.$executeRaw`ALTER TABLE "StageTransition" ADD CONSTRAINT fail_import CHECK (false) NOT VALID`
  const sendImport = () => page.request.post('/api/csv/import', { data: {
    csvContent: csv, mapping: { 'First Name': 'firstName', 'Last Name': 'lastName', 'Company Name': 'companyName', Email: 'email' },
  } })
  const failed = await sendImport()
  expect((await failed.json()).data.skipCount).toBe(1)
  expect(await db.lead.count()).toBe(0)
  expect(await db.company.count()).toBe(0)
  await db.$executeRaw`ALTER TABLE "StageTransition" DROP CONSTRAINT fail_import`
  await importButton.click()
  await expect(form.getByText('Import complete')).toBeVisible()
  const lead = await db.lead.findFirstOrThrow({ where: { organizationId } })
  expect(lead.title).toBe('Sales\nManager')
  expect(await db.stageTransition.count({ where: { leadId: lead.id } })).toBe(1)
  expect(await db.leadContact.count({ where: { leadId: lead.id } })).toBe(1)

  // Push both records past the first page of their respective pickers.
  const rows = Array.from({ length: 100 }, (_, i) => String(i))
  await db.lead.createMany({ data: rows.map(lastName => ({
    firstName: 'Other', lastName, organizationId, stageId: lead.stageId,
  })) })
  await db.company.createMany({ data: rows.map(name => ({ name, organizationId })) })
  console.log('CSV rollback and retry verified')
  await page.goto('/contacts')
  await page.getByRole('button', { name: 'New contact' }).click()
  await expect(page.locator('select[name=companyId] option', { hasText: 'Original Company' })).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Search by company name' }).fill('Original')
  await page.locator('select[name=companyId]').selectOption({ label: 'Original Company' })
  await expect(page.locator('select[name=companyId]')).toHaveValue(lead.companyId)

  console.log('Company lookup verified')
  await page.goto('/tasks')
  const search = page.getByRole('searchbox', { name: 'Search by lead name' })
  await expect(page.locator('select[name=leadId] option', { hasText: 'Jamie' })).toHaveCount(0)
  await search.fill('Other')
  const options = page.locator('select[name=leadId] option:not([value=""])')
  await expect(options).toHaveCount(25)
  const firstPage = await options.allTextContents()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Page 2 of 4', { exact: true })).toBeVisible()
  expect(new Set([...firstPage, ...await options.allTextContents()]).size).toBe(50)
  await search.fill('Jamie')
  await page.locator('select[name=leadId]').selectOption(lead.id)
  await page.locator('input[name=title]').fill('Call Jamie')
  await page.locator('input[name=dueDate]').fill('2099-01-15T09:00')
  await page.getByRole('button', { name: 'Create Task', exact: true }).click()
  const complete = page.getByRole('button', { name: 'Mark "Call Jamie" complete' })
  await expect(complete).toBeVisible({ timeout: 60000 })
  console.log('Task created')
  await page.reload()
  await expect(complete).toBeVisible()
  await expect(page.getByRole('list', { name: 'Task list' }).locator('time')).toHaveAttribute('datetime', '2099-01-15T01:00:00.000Z')
  const task = await db.task.findFirstOrThrow({ where: { leadId: lead.id } })
  const finish = () => page.request.patch('/api/tasks/' + task.id, { data: { isComplete: true } })
  await db.$executeRaw`ALTER TABLE "Activity" ADD CONSTRAINT fail_note CHECK (false) NOT VALID`
  expect((await finish()).status()).toBe(500)
  expect((await db.task.findUniqueOrThrow({ where: { id: task.id } })).isComplete).toBe(false)
  await db.$executeRaw`ALTER TABLE "Activity" DROP CONSTRAINT fail_note`
  await Promise.all([complete.click(), finish().then(response => expect(response.ok()).toBe(true))])
  await expect(page.getByText('Done', { exact: true })).toBeVisible()
  await page.close()
  const fresh = await signIn('/tasks')
  await expect(fresh.getByText('Done', { exact: true })).toBeVisible()
  const detail = await fresh.request.get('/api/leads/' + lead.id)
  const { data } = await detail.json()
  expect(data.activities.map(activity => activity.notes)).toEqual(['Task completed: Call Jamie'])
  expect(data.lastActivityAt).toBeTruthy()
}

export async function runCrmJourney({ root, port, env }) {
  assert.match(port, /^\d+$/)
  const database = `postgresql://postgres:mock-only@127.0.0.1:${port}/postgres`
  const db = new PrismaClient({ datasourceUrl: database })
  const user = { id: randomUUID(), email: 'owner@example.test', aud: 'authenticated', role: 'authenticated' }
  const auth = identityProvider(user)
  // Resolve Next from the same parent dependency tree as the application.
  // A symlinked node_modules can duplicate Next's request context.
  const output = join(root, 'build')
  mkdirSync(output, { recursive: true })
  const cwd = mkdtempSync(join(output, 'crm-'))
  const children = new Set()
  let diagnostics = ''
  let browser
  try {
    const organizationId = await seed(db, user)
    const authPort = await listen(auth)
    const reservation = createServer()
    const appPort = await listen(reservation)
    const baseURL = 'http://localhost:' + appPort
    reservation.close()
    for (const entry of ['src', 'public', 'package.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs']) {
      cpSync(join(root, entry), join(cwd, entry), { recursive: true })
    }
    const server = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', String(appPort)], {
      cwd, stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        ...env, TZ: 'UTC', DATABASE_URL: database, DIRECT_URL: database,
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:' + authPort,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'synthetic', SUPABASE_SECRET_KEY: 'synthetic',
        UPSTASH_REDIS_REST_URL: 'http://127.0.0.1:1', UPSTASH_REDIS_REST_TOKEN: 'synthetic',
        INNGEST_SIGNING_KEY: 'synthetic', INNGEST_EVENT_KEY: 'synthetic',
        GOOGLE_CLIENT_ID: 'synthetic', GOOGLE_CLIENT_SECRET: 'synthetic',
        EMAIL_ENCRYPTION_KEY: '0'.repeat(64),
      },
    })
    children.add(server)
    // The forced rollback deliberately produces an app error. Keep the tail
    // for diagnosis if an assertion fails instead of logging it on success.
    server.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-8000) })
    for (let attempt = 0; ; attempt++) {
      if (server.exitCode !== null || attempt === 120) throw new Error('CRM app failed to start')
      const response = await fetch('http://127.0.0.1:' + appPort + '/login', { signal: AbortSignal.timeout(60000) }).catch(() => null)
      if (response?.ok) break
      if (response) throw new Error('Login page failed: ' + response.status)
      await delay(250)
    }
    browser = await chromium.launch({ env })
    await exercise(browser, baseURL, db, organizationId)
    console.log('Signed-in CRM journey passed with local identity and disposable PostgreSQL.')
  } catch (error) {
    if (diagnostics) console.error(diagnostics)
    throw error
  } finally {
    await browser?.close()
    await stopChildren(children)
    auth.closeAllConnections()
    auth.close()
    await db.$disconnect()
    rmSync(cwd, { recursive: true, force: true })
  }
}
