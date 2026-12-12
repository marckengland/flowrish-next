'use client'

import { MessagesSquare } from 'lucide-react'

import { useLayoutStore } from '@/stores/layout'

// Mobile uses the header toggle so this shortcut never covers form actions.
export function ChatbotToggle(): React.JSX.Element | null {
  const open = useLayoutStore((s) => s.chatOpen)
  const setOpen = useLayoutStore((s) => s.setChatOpen)

  if (open) return null

  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      title="Open Airish"
      aria-label="Open Airish"
      className="fixed bottom-6 right-6 z-40 hidden size-12 sm:flex items-center justify-center rounded-full bg-brand text-brand-foreground shadow-lg transition-all hover:scale-105 hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <MessagesSquare className="size-5" aria-hidden="true" />
    </button>
  )
}
