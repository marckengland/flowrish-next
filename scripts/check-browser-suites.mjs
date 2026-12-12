import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { cleanEnvironment } from './rehearsal-safety.mjs'

function collect(config, writes = '') {
  // Discovery only. No server, login or browser is started.
  const listing = execFileSync(process.execPath, [
    'node_modules/@playwright/test/cli.js', 'test', '--list',
    '--config', config, '--reporter=json',
  ], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...cleanEnvironment(process.env),
      PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:1',
      REHEARSAL_BASE_URL: 'http://127.0.0.1:1',
      REHEARSAL_PROXY_URL: 'http://127.0.0.1:2',
      E2E_ALLOW_WRITES: writes,
    },
  })
  function specs(suite) {
    return [...suite.specs, ...(suite.suites ?? []).flatMap(specs)]
  }
  return JSON.parse(listing).suites.flatMap(specs)
}

const identity = spec => [spec.file, spec.line, spec.title].join(' ')
const readOnly = collect('playwright.config.ts')
const zero = collect('playwright.config.ts', '0')
const enabled = collect('playwright.config.ts', '1')
const rehearsal = collect('playwright.rehearsal.config.ts')
const widget = collect('playwright.website-receptionist.config.ts')
const isolated = new Set([...rehearsal, ...widget].map(identity))
const writes = enabled.filter(spec => spec.tags.includes('write'))
assert.ok(writes.length >= 5 && writes.every(spec => spec.file === 'forms.spec.ts'))
assert.deepEqual(zero.map(identity), readOnly.map(identity))
assert.deepEqual(readOnly.map(identity), enabled.filter(spec => !writes.includes(spec)).map(identity))
assert.ok(readOnly.some(spec => spec.file === 'smoke.spec.ts'))
assert.deepEqual(enabled.filter(spec => isolated.has(identity(spec))).map(identity), [])
const covered = new Set([...enabled, ...rehearsal, ...widget].map(spec => spec.file))
assert.deepEqual(readdirSync('e2e').filter(file => file.endsWith('.spec.ts') && !covered.has(file)), [])
console.log('Browser suite membership and deployed write opt-in verified.')
