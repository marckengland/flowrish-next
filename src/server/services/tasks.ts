import { createTenantPrisma } from '@/server/db/middleware'
import { tenantData } from '@/server/db/types'
import { prisma } from '@/server/db/client'
import { taskCreateSchema } from '@/lib/validators/tasks'
import { AppError } from '@/lib/errors'

/**
 * Filter parameters for task listing.
 */
export interface TaskFilters {
  leadId?: string
  isComplete?: boolean
  priority?: 'LOW' | 'MEDIUM' | 'HIGH'
  assigneeId?: string
}

/**
 * A task with a computed `isOverdue` field.
 */
export interface TaskWithOverdue {
  id: string
  title: string
  description: string | null
  priority: 'LOW' | 'MEDIUM' | 'HIGH'
  dueDate: Date
  isComplete: boolean
  completedAt: Date | null
  leadId: string
  assigneeId: string
  organizationId: string
  createdAt: Date
  updatedAt: Date
  isOverdue: boolean
  [key: string]: unknown
}

/**
 * Creates a new task within an organization.
 *
 * - Validates input with Zod (requires title, dueDate, leadId, assigneeId)
 * - Verifies the lead exists within the organization
 * - Verifies the assignee exists
 * - Persists with auto-injected organizationId via tenant middleware
 *
 * Validates: Requirements 18.1, 18.2
 */
export async function createTask(
  data: unknown,
  userId: string,
  orgId: string,
  leadAccessFilter: Record<string, unknown> = {},
) {
  // Validate input
  const validated = taskCreateSchema.parse(data)

  const db = createTenantPrisma(orgId)

  // Verify the lead exists within the organization
  const lead = await db.lead.findFirst({
    where: { ...leadAccessFilter, id: validated.leadId, deletedAt: null },
  })

  if (!lead) {
    throw new AppError(
      'LEAD_NOT_FOUND',
      'The specified lead does not exist',
      404,
    )
  }

  // Verify the assignee exists (User is not tenant-scoped, use global prisma)
  const assignee = await prisma.user.findUnique({
    where: { id: validated.assigneeId },
  })

  if (!assignee) {
    throw new AppError(
      'ASSIGNEE_NOT_FOUND',
      'The specified assignee does not exist',
      404,
    )
  }

  // Create the task
  // Note: organizationId is auto-injected by the tenant middleware at runtime
  const task = await db.task.create({
    data: tenantData({
      title: validated.title,
      description: validated.description ?? null,
      priority: validated.priority,
      dueDate: validated.dueDate,
      leadId: validated.leadId,
      assigneeId: validated.assigneeId,
    }),
  })

  return task
}

/**
 * Marks a task as complete.
 *
 * - Sets isComplete=true and completedAt=now()
 * - Creates an Activity of type NOTE on the associated lead with notes "Task completed: {title}"
 *
 * Validates: Requirements 18.3
 */
export async function completeTask(
  id: string,
  userId: string,
  orgId: string,
  accessWhere: Record<string, unknown> = {},
) {
  const db = createTenantPrisma(orgId)

  // Find the task
  const task = await db.task.findFirst({
    where: { ...accessWhere, id },
  })

  if (!task) {
    throw new AppError('TASK_NOT_FOUND', 'Task not found', 404)
  }

  // If already complete, return as-is (idempotent)
  if (task.isComplete) {
    return task
  }

  const now = new Date()

  try {
    return await db.$transaction(async (tx) => {
      const completed = await tx.task.update({
        where: { ...accessWhere, id, isComplete: false },
        data: { isComplete: true, completedAt: now },
      })
      await tx.activity.create({
        data: tenantData({
          type: 'NOTE',
          leadId: completed.leadId,
          createdById: userId,
          notes: `Task completed: ${completed.title}`,
        }),
      })
      await tx.lead.update({
        where: { id: completed.leadId },
        data: { lastActivityAt: now },
      })
      return completed
    })
  } catch (error) {
    // A concurrent completion may have won the conditional update.
    if (error instanceof Error && 'code' in error && error.code === 'P2025') {
      const completed = await db.task.findFirst({
        where: { ...accessWhere, id, isComplete: true },
      })
      if (completed) return completed
    }
    throw error
  }
}

/**
 * Reassigns a task to a new assignee.
 *
 * - Validates the new assignee exists
 * - Updates the task's assigneeId
 *
 * Validates: Requirements 18.6
 */
export async function reassignTask(
  id: string,
  newAssigneeId: string,
  orgId: string,
  accessWhere: Record<string, unknown> = {},
) {
  const db = createTenantPrisma(orgId)

  // Verify the task exists
  const task = await db.task.findFirst({
    where: { ...accessWhere, id },
  })

  if (!task) {
    throw new AppError('TASK_NOT_FOUND', 'Task not found', 404)
  }

  // Verify the new assignee exists (User is not tenant-scoped, use global prisma)
  const assignee = await prisma.user.findUnique({
    where: { id: newAssigneeId },
  })

  if (!assignee) {
    throw new AppError(
      'ASSIGNEE_NOT_FOUND',
      'The specified assignee does not exist',
      404,
    )
  }

  // Update the task's assignee
  const updatedTask = await db.task.update({
    where: { ...accessWhere, id },
    data: { assigneeId: newAssigneeId },
  })

  return updatedTask
}

/**
 * Retrieves tasks for a user with filters, sorted by dueDate ascending.
 *
 * - Returns tasks with a computed `isOverdue` field (dueDate < now and !isComplete)
 * - Sorted by dueDate ascending to surface urgent tasks first
 *
 * Validates: Requirements 18.4, 18.5
 */
export async function getTasks(
  userId: string,
  filters: TaskFilters,
  orgId: string,
): Promise<TaskWithOverdue[]> {
  const db = createTenantPrisma(orgId)

  // Build where clause
  const where: Record<string, unknown> = {}

  if (filters.leadId) {
    where.leadId = filters.leadId
  }

  if (filters.isComplete !== undefined) {
    where.isComplete = filters.isComplete
  }

  if (filters.priority) {
    where.priority = filters.priority
  }

  if (filters.assigneeId) {
    where.assigneeId = filters.assigneeId
  }

  const tasks = await db.task.findMany({
    where,
    orderBy: { dueDate: 'asc' },
    include: {
      lead: { select: { id: true, firstName: true, lastName: true } },
      assignee: { select: { id: true, name: true, email: true } },
    },
  })

  const now = new Date()

  // Add computed isOverdue field
  return tasks.map((task) => ({
    ...task,
    isOverdue: !task.isComplete && task.dueDate < now,
  })) as TaskWithOverdue[]
}

/**
 * Retrieves a single task by id within an organization.
 *
 * - Returns the task with its lead and assignee included so the detail
 *   page can render names without a second round-trip.
 * - Computes the same `isOverdue` flag the list endpoint exposes so
 *   detail and list views stay in sync.
 *
 * Throws `AppError('TASK_NOT_FOUND')` if the task does not exist (or is
 * scoped to a different organization, which the tenant middleware
 * already prevents from returning).
 */
export async function getTaskById(
  id: string,
  orgId: string,
  accessWhere: Record<string, unknown> = {},
): Promise<TaskWithOverdue> {
  const db = createTenantPrisma(orgId)
  const task = await db.task.findFirst({
    where: { ...accessWhere, id },
    include: {
      lead: { select: { id: true, firstName: true, lastName: true } },
      assignee: { select: { id: true, name: true, email: true } },
    },
  })

  if (!task) {
    throw new AppError('TASK_NOT_FOUND', 'Task not found', 404)
  }

  const now = new Date()
  return {
    ...task,
    isOverdue: !task.isComplete && task.dueDate < now,
  } as TaskWithOverdue
}
