import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReceptionistHome } from './receptionist-home'
import { homeFixture } from './home-fixture.test-data'
const fetch = vi.fn(), ok = (data = homeFixture()) => ({ ok: true, status: 200, json: async () => ({ data }) })
beforeEach(() => { fetch.mockReset(); vi.stubGlobal('fetch', fetch) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
describe('read-only Receptionist home', () => {
  it('links open work to the matching queue and offers practice before the metrics', async () => {
    fetch.mockResolvedValueOnce(ok())
    render(<ReceptionistHome />)
    const link = await screen.findByRole('link', { name: /Open CRM callbacks/ })
    expect(link).toHaveAttribute('href', '/tasks?callbacks=open#callback-work')
    expect(screen.getByRole('link', { name: 'Demo mode' }).compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it('shows organization readiness, scoped work and links while making only a snapshot GET', async () => {
    fetch.mockResolvedValueOnce(ok()); render(<ReceptionistHome />); await screen.findByRole('heading', { name: 'Sample Repairs' }); expect(screen.getByText('Saved setup prerequisites complete')).toBeInTheDocument(); expect(screen.getByText('Website switch: Off')).toBeInTheDocument(); expect(screen.getByRole('link', { name: 'Check website installation' })).toHaveAttribute('href', '/receptionist/setup?step=installation'); expect(screen.getByRole('link', { name: 'Callback work queue' })).toHaveAttribute('href', '/tasks#callback-work'); expect(screen.getByRole('link', { name: 'Receptionist performance' })).toHaveAttribute('href', '/callbacks/performance'); expect(fetch).toHaveBeenCalledOnce(); expect(fetch.mock.calls[0][0]).toBe('/api/receptionist/home'); expect(fetch.mock.calls[0][1].method).toBeUndefined(); expect(screen.queryByRole('button', { name: /Enable|Send|Confirm|Test connection/ })).toBeNull()
  })
  it('hides administrator-only details and links from staff, and CRM-only tools from Settings-only users', async () => {
    fetch.mockResolvedValueOnce(ok(homeFixture(false, true))); const view = render(<ReceptionistHome />); await screen.findByRole('heading', { name: 'Sample Organization' }); expect(screen.getByText('Your assigned callback work')).toBeInTheDocument(); expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull(); expect(screen.queryByRole('link', { name: 'Business knowledge library' })).toBeNull(); expect(screen.queryByRole('link', { name: 'Receptionist performance' })).toBeNull(); expect(screen.queryByText('Pending CRM handoffs')).toBeNull(); view.unmount(); fetch.mockResolvedValueOnce(ok(homeFixture(true, false))); render(<ReceptionistHome />); await screen.findByRole('heading', { name: 'Sample Repairs' }); expect(screen.queryByRole('link', { name: 'Callback work queue' })).toBeNull(); expect(screen.queryByRole('link', { name: 'Receptionist performance' })).toBeNull(); expect(screen.getByRole('link', { name: 'Continue setup' })).toBeInTheDocument()
  })
  it('keeps paused/first-check states and empty work distinct from successful verification', async () => {
    const paused = homeFixture(); paused.targets = { enabled: false, checkedAt: null }; paused.counts = { pendingHandoffs: 0, openCallbacks: 0, overdueCallbacks: 0, missedHandoffs: 0, missedContacts: 0 }; fetch.mockResolvedValueOnce(ok(paused)); render(<ReceptionistHome />); await screen.findByText(/Response targets are paused/); expect(screen.getByText('No callback work in this view.')).toBeInTheDocument(); expect(screen.getByText(/not test AI connectivity or installation/)).toBeInTheDocument(); const initial = { ...paused, targets: { enabled: true, checkedAt: null } }; fetch.mockResolvedValueOnce(ok(initial)); fireEvent.click(screen.getByRole('button', { name: 'Refresh receptionist home' })); await screen.findByText(/awaiting their first successful check/)
  })
  it('clears previous data on permission/errors and never displays server or JSON diagnostics', async () => {
    fetch.mockResolvedValueOnce(ok()); render(<ReceptionistHome />); await screen.findByRole('heading', { name: 'Sample Repairs' }); fetch.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ error: { message: 'PRIVATE API KEY' } }) }); fireEvent.click(screen.getByRole('button', { name: 'Refresh receptionist home' })); expect(await screen.findByRole('alert')).toHaveTextContent('current organization'); expect(screen.queryByRole('heading', { name: 'Sample Repairs' })).toBeNull(); expect(screen.queryByText('PRIVATE API KEY')).toBeNull(); fetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => { throw new SyntaxError('PRIVATE JSON BODY') } }); fireEvent.click(screen.getByRole('button', { name: 'Refresh receptionist home' })); await screen.findByRole('alert'); expect(screen.queryByText('PRIVATE JSON BODY')).toBeNull()
  })
  it('ignores aborted late responses and unmounts safely', async () => {
    let resolve: (value: ReturnType<typeof ok>) => void = () => {}; fetch.mockImplementationOnce(() => new Promise(done => { resolve = done })); const view = render(<ReceptionistHome />); const signal = fetch.mock.calls[0][1].signal; view.unmount(); expect(signal.aborted).toBe(true); fetch.mockResolvedValueOnce(ok(homeFixture(false, true))); render(<ReceptionistHome />); await screen.findByRole('heading', { name: 'Sample Organization' }); await act(async () => { resolve(ok()) }); expect(screen.queryByRole('heading', { name: 'Sample Repairs' })).toBeNull()
  })
  it('rejects malformed/unavailable totals and treats business names as text', async () => {
    const unsafe = homeFixture(); unsafe.canManage = false; fetch.mockResolvedValueOnce(ok(unsafe)); render(<ReceptionistHome />); await screen.findByRole('alert'); expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull(); const safe = homeFixture(); safe.businessName = '<img src=x>'; fetch.mockResolvedValueOnce(ok(safe)); fireEvent.click(screen.getByRole('button', { name: 'Refresh receptionist home' })); await screen.findByRole('heading', { name: '<img src=x>' }); expect(document.querySelector('img')).toBeNull()
  })
})
