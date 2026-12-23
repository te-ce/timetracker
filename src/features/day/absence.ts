import type { Day, WorkPeriod } from '../../infra/repositories/types'
import { endsAfterStart } from '../../shared/worktime'
import { withPeriodTimes } from '../../shared/periodTimes'

export type AbsenceAnswer = 'stopped' | 'break' | 'working'

const wasLeftOpen = (period: WorkPeriod, leftAt: string) => period.end === null && endsAfterStart(period.start, leftAt)

/** The WorkPeriods that were running when the user left at `leftAt` ("HH:MM") and never got a stop time. */
export function findPeriodsLeftOpen(windows: WorkPeriod[], leftAt: string): WorkPeriod[] {
  return windows.filter((w) => wasLeftOpen(w, leftAt))
}

export function stopPeriodsAt(day: Day, leftAt: string): Day {
  return {
    ...day,
    windows: day.windows.map((w) => (wasLeftOpen(w, leftAt) ? withPeriodTimes(w, w.start, leftAt) : w)),
  }
}
