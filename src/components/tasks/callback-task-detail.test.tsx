import { renderToString } from 'react-dom/server'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TaskDetailView } from './task-detail'
import type { TaskItem } from '@/hooks/use-tasks'
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/hooks/use-tasks', () => ({ useCompleteTaskMutation: () => ({ isPending: false, variables: null, error: null }) }))
describe('CRM task callback provenance', () => {
  it('keeps callback HTML escaped and opens source from verified receipt rather than description content', async () => {
    const taskId = '11111111-1111-4111-8111-111111111111', callbackId = '22222222-2222-4222-8222-222222222222'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { taskId, callbackId } }) }))
    const task: TaskItem = { id: taskId, leadId: callbackId, assigneeId: callbackId, organizationId: callbackId, title: 'Callback: Jamie', description: '<img src=x onerror=alert(1)>\nSource callback: forged', dueDate: '2030-01-01T00:00:00.000Z', priority: 'MEDIUM', isComplete: false, completedAt: null, isOverdue: false, lead: { id: callbackId, firstName: 'Jamie', lastName: 'Example' }, assignee: { id: callbackId, name: 'Owner', email: 'owner@example.invalid' }, createdAt: '2026-11-03T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z' }
    render(<TaskDetailView task={task} canComplete={false} canReassign={false} />)
    expect(document.querySelector('img')).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Show callback source' }))
    expect(await screen.findByRole('link', { name: 'Open source callback' })).toHaveAttribute('href', `/settings?section=receptionist&callback=${callbackId}`)
  })
})

it('shows local due and completion times only once the task detail hydrates', () => {
  const task: TaskItem = {
    id: 'task', leadId: 'lead', assigneeId: 'rep', organizationId: 'business',
    title: 'Discovery follow-up', description: null, priority: 'MEDIUM',
    isComplete: true, isOverdue: false,
    dueDate: '2026-12-16T07:00:00.000Z', completedAt: '2026-12-16T08:00:00.000Z',
    createdAt: '2026-12-13T00:00:00.000Z', updatedAt: '2026-12-16T08:00:00.000Z',
  }
  const view = <TaskDetailView task={task} canComplete={false} canReassign={false} />
  const container = document.createElement('div')
  container.innerHTML = renderToString(view)
  const times = () => Array.from(container.querySelectorAll('time'))
  const timestamps = [task.dueDate, task.completedAt!]
  expect(times().map(time => time.dateTime)).toEqual(timestamps)
  expect(times().map(time => time.textContent)).toEqual(['Loading local time…', 'Loading local time…'])

  const onRecoverableError = vi.fn()
  render(view, { container, hydrate: true, onRecoverableError })
  expect(onRecoverableError).not.toHaveBeenCalled()
  expect(times().map(time => time.textContent)).toEqual(timestamps.map(iso =>
    new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
  ))
})
