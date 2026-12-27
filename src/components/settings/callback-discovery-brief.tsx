import { preferredTimeLabel } from '@/lib/callback-time'
import type { CallbackOutcomeDetail } from '@/lib/callback-outcomes'

const prompts = [
  { label: 'Goal', question: 'What would you like to achieve?' },
  { label: 'Current process', question: 'How do you handle this today, and how often?' },
  { label: 'Requirements', question: 'Are there any deadlines or requirements?' },
]

// The widget appends optional answers to free text in this order. Keep ambiguous
// submissions intact. These labels organize visitor text, never trusted CRM data.
function readAnswers(reason: string) {
  const lines = reason.split('\n')
  const answers = new Map<string, string>()
  let previous = -1
  let request = lines[0]
  for (const line of lines.slice(1)) {
    const index = prompts.findIndex(({ label }) => line.startsWith(label + ': '))
    if (index === -1) {
      if (previous === -1) request += '\n' + line
      else {
        const label = prompts[previous].label
        answers.set(label, answers.get(label) + '\n' + line)
      }
      continue
    }
    const label = prompts[index].label
    const answer = line.slice(label.length + 2)
    if (index <= previous || !answer.trim()) return { request: reason, answers: new Map<string, string>() }
    answers.set(label, answer)
    previous = index
  }
  return { request, answers }
}

export function CallbackTiming({ detail }: { detail: CallbackOutcomeDetail }) {
  const { preferredTime, task, callbackHours, calendarReviewRequired } = detail
  if (!preferredTime) return null
  const timeZone = callbackHours?.timeZone ?? preferredTime.timeZone
  return (
    <div className="space-y-1 [overflow-wrap:anywhere]">
      <p>Requested callback time: {preferredTimeLabel(preferredTime)}</p>
      {task && <p className="font-medium">Confirmed callback time: {new Date(task.dueDate).toLocaleString('en-US', { timeZone })} ({timeZone})</p>}
      {calendarReviewRequired && <p role="status" aria-label="Callback calendar review" className="rounded-md border p-3 text-sm">Review this callback against the current business calendar. Its confirmed time is outside the saved hours. The task time is unchanged; agree a new time before previewing a reschedule.</p>}
    </div>
  )
}

export function CallbackDiscoveryBrief({ detail }: { detail: CallbackOutcomeDetail }) {
  const { source, closed, canEdit } = detail
  const brief = source && readAnswers(source.reason)
  const questions = prompts.filter(({ label }) => !brief?.answers.has(label))
  return (
    <section aria-label="Discovery brief" className="min-w-0 space-y-3 rounded-lg border bg-card p-4 text-sm [overflow-wrap:anywhere]">
      <h3 className="text-base font-semibold">Discovery brief</h3>
      {!source || !brief ? (
        <p>The source callback has been removed. No visitor brief is available.</p>
      ) : (
        <>
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Request from {source.fullName}</p>
            <p className="whitespace-pre-wrap">{brief.request}</p>
          </div>
          <CallbackTiming detail={detail} />
          {brief.answers.size > 0 && (
            <dl className="grid gap-3 rounded-md bg-muted/50 p-3 sm:grid-cols-3">
              {Array.from(brief.answers, ([label, answer]) => (
                <div key={label}>
                  <dt className="mb-1 text-xs font-semibold text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-wrap">{answer}</dd>
                </div>
              ))}
            </dl>
          )}
          {closed || !canEdit ? (
            <p className="text-muted-foreground">{closed ? 'Request closed' : 'Callback work is unavailable.'}</p>
          ) : (
            <div className="space-y-2 border-t pt-3">
              <h4 className="font-semibold">{questions.length ? 'Clarify if needed' : 'Confirm on the call'}</h4>
              <ul className="list-disc space-y-1 pl-5">
                {questions.map(({ label, question }) => <li key={label}>{question}</li>)}
                {!questions.length && <li>How will you know the change is working?</li>}
                <li>What should happen next, and who needs to be involved?</li>
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}
