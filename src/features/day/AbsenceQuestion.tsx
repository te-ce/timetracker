import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRepositories } from '../../infra/repositories/repositories-context'
import { toLocalIso } from '../../shared/dateUtils'
import { formatHours } from '../../shared/formatHours'
import { log } from '../../shared/log'
import { QUERY_KEYS, invalidateMonth } from '../../shared/queryKeys'
import { requestSprintEndReminder } from '../../shared/sprintEndReminderStore'
import { useTodayIso } from '../../shared/useTodayIso'
import { toHHMM } from '../../shared/worktime'
import { findPeriodsLeftOpen, stopPeriodsAt, type AbsenceAnswer } from './absence'
import { AwayPrompt } from './AwayPrompt'
import { formatDate } from './formatDate'

interface Absence {
  leftAt: number
  returnedAt: number
}

export function AbsenceQuestion({ absence }: { absence: Absence }) {
  const { monthRepo } = useRepositories()
  const queryClient = useQueryClient()
  const todayIso = useTodayIso()
  const left = new Date(absence.leftAt)
  const returned = new Date(absence.returnedAt)
  const leftDate = toLocalIso(left)
  const leftTime = toHHMM(left)
  const returnedDate = toLocalIso(returned)
  const returnedTime = toHHMM(returned)

  const { data: month } = useQuery({
    queryKey: QUERY_KEYS.month(left.getFullYear(), left.getMonth() + 1),
    networkMode: 'always',
    queryFn: () => monthRepo.getMonth(left.getFullYear(), left.getMonth() + 1),
  })
  const category = findPeriodsLeftOpen(month?.[leftDate]?.windows ?? [], leftTime).at(-1)?.category

  const answer = useMutation({
    networkMode: 'always',
    mutationFn: async (choice: AbsenceAnswer) => {
      log.info('away:answered', { choice, leftDate, leftTime, returnedDate, returnedTime })
      if (choice !== 'working') await monthRepo.updateDay(leftDate, (day) => stopPeriodsAt(day, leftTime))
      if (choice === 'break' && category) await monthRepo.openWorkPeriod(returnedDate, category, returnedTime)
      await window.electronAPI?.away.resolve(absence.leftAt)
    },
    onSuccess: (_, choice) => {
      queryClient.setQueryData(QUERY_KEYS.pendingAbsence, null)
      if (choice === 'stopped') requestSprintEndReminder()
      // Not on failure: a half-saved break would no longer show as left open, closing the dialog before a retry.
      invalidateMonth(queryClient, leftDate)
      invalidateMonth(queryClient, returnedDate)
    },
  })

  if (category === undefined) return null
  return (
    <AwayPrompt
      leftLabel={leftDate === todayIso ? leftTime : `${leftTime} on ${formatDate(leftDate)}`}
      leftTime={leftTime}
      returnedTime={returnedTime}
      duration={formatHours((absence.returnedAt - absence.leftAt) / 3_600_000, 'hhmm')}
      isSaving={answer.isPending}
      hasFailed={answer.isError}
      onAnswer={(choice) => answer.mutate(choice)}
    />
  )
}
