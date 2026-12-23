import { useEffect, useEffectEvent, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { AbsenceAnswer } from './absence'

interface PromptProps {
  leftLabel: string
  leftTime: string
  returnedTime: string
  duration: string
  isSaving: boolean
  hasFailed: boolean
  onAnswer: (choice: AbsenceAnswer) => void
}

const SECONDARY_BUTTON =
  'rounded-lg border px-4 py-1.5 text-sm font-medium hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-700'

export function AwayPrompt({
  leftLabel,
  leftTime,
  returnedTime,
  duration,
  isSaving,
  hasFailed,
  onAnswer,
}: PromptProps) {
  const ref = useRef<HTMLDivElement>(null)

  // Unlike ConfirmDialog there is no Enter shortcut and no focused button: this appears
  // right after the unlock, where a stray Enter would rewrite the user's hours.
  const handleKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && !isSaving) onAnswer('working')
  })

  useEffect(() => {
    window.electronAPI?.window.show()
    ref.current?.focus()
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [])

  return createPortal(
    <>
      <div className="fixed inset-0 z-[100] bg-black/30" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="away-dialog-title"
        aria-describedby="away-dialog-message"
        tabIndex={-1}
        className="fixed left-1/2 top-1/2 z-[200] flex w-full max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl border bg-white p-6 shadow-xl outline-none dark:border-gray-700 dark:bg-gray-800"
      >
        <div className="flex flex-col gap-1">
          <h2 id="away-dialog-title" className="text-base font-semibold dark:text-gray-100">
            Did you stop working?
          </h2>
          <p id="away-dialog-message" className="text-sm text-gray-500 dark:text-gray-400">
            You left at {leftLabel} and were away for {duration} h. Your work period kept running.
          </p>
          {hasFailed && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              Could not save. Please try again.
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => onAnswer('stopped')}
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            Stop at {leftTime}
          </button>
          <button type="button" disabled={isSaving} onClick={() => onAnswer('break')} className={SECONDARY_BUTTON}>
            It was a break, continue from {returnedTime}
          </button>
          <button type="button" disabled={isSaving} onClick={() => onAnswer('working')} className={SECONDARY_BUTTON}>
            I was working
          </button>
        </div>
      </div>
    </>,
    document.body,
  )
}
