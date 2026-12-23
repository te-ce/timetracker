import type { WorkPeriod, WorkPeriodSubtask } from '../infra/repositories/types'
import { BREAK_CATEGORY } from '../infra/repositories/types'

export function hasOpenPeriod(windows: WorkPeriod[]): boolean {
  return windows.some((w) => w.end === null)
}

export function findOpenPeriod(windows: WorkPeriod[]): WorkPeriod | undefined {
  return windows.findLast((w) => w.end === null)
}

export function parseMinutes(time: string): number {
  const parts = time.split(':').map(Number)
  const h = parts[0] ?? 0
  const m = parts[1] ?? 0
  return h * 60 + m
}

export function toHHMM(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function nowHHMM(): string {
  return toHHMM(new Date())
}

/**
 * Minutes between `start` and `end` (both "HH:MM"), in hours. A WorkPeriod
 * never crosses midnight, so an `end` at or before `start` is 0 — that also
 * absorbs a minute tick landing just before a freshly created period.
 */
export function elapsedHours(start: string, end: string): number {
  return Math.max(0, parseMinutes(end) - parseMinutes(start)) / 60
}

/**
 * Why a finished day's WorkPeriods can't be measured, or null. Such a period
 * counts 0 hours until the user fixes it, and the day needs review.
 */
export function periodReviewReason(windows: WorkPeriod[]): string | null {
  if (windows.some((w) => w.end === null)) return 'Work period never stopped'
  if (windows.some((w) => w.end !== null && !endsAfterStart(w.start, w.end))) return 'Work period ends before it starts'
  return null
}

/** A WorkPeriod or subtask range is only valid when it ends strictly after it starts. */
export function endsAfterStart(start: string, end: string): boolean {
  return parseMinutes(end) > parseMinutes(start)
}

/**
 * Hours between `since` ("HH:MM") and a wall-clock Date, sub-minute precision
 * included. Used for a live elapsed display that ticks faster than the
 * app's minute-grained `now`, so it needs real seconds rather than a second
 * HH:MM string to diff against.
 */
export function elapsedHoursSince(since: string, at: Date): number {
  const sinceMinutes = parseMinutes(since)
  const atMinutes = at.getHours() * 60 + at.getMinutes() + at.getSeconds() / 60 + at.getMilliseconds() / 60_000
  const dayMinutes = 24 * 60
  const diff = (((atMinutes - sinceMinutes) % dayMinutes) + dayMinutes) % dayMinutes
  return diff / 60
}

export function parseDurationInput(raw: string): number | null {
  const trimmed = raw.trim()
  const hhmmMatch = /^(\d{1,2}):([0-5]\d)$/.exec(trimmed)
  const hours = hhmmMatch
    ? Number(hhmmMatch[1]) + Number(hhmmMatch[2]) / 60
    : /^(\d+([.,]\d*)?|[.,]\d+)$/.test(trimmed)
      ? Number(trimmed.replace(',', '.'))
      : NaN
  return hours > 0 ? hours : null
}

/**
 * Returns true when the period has a non-null end that is still in the future
 * relative to nowHHMM (i.e. the period is a Planned-Stop WorkPeriod).
 */
export function isPlannedStop(period: WorkPeriod, nowHHMM: string): boolean {
  if (period.end === null) return false
  return parseMinutes(period.end) > parseMinutes(nowHHMM)
}

/**
 * Returns the earliest-starting WorkPeriod whose end is a future time (Planned-Stop WorkPeriod).
 */
export function findPlannedStopPeriod(windows: WorkPeriod[], nowHHMM: string): WorkPeriod | undefined {
  return windows
    .filter((w) => isPlannedStop(w, nowHHMM))
    .toSorted((a, b) => parseMinutes(a.start) - parseMinutes(b.start))[0]
}

/**
 * Returns the WorkPeriod that is currently live-tracked — either fully open
 * (end: null) or a Planned-Stop WorkPeriod whose declared end hasn't passed yet.
 * Both are "still running" from the user's perspective; callers that ask
 * "is tracking active right now" should use this rather than `end === null`.
 */
export function findActivePeriod(windows: WorkPeriod[], nowHHMM: string): WorkPeriod | undefined {
  return findOpenPeriod(windows) ?? findPlannedStopPeriod(windows, nowHHMM)
}

/**
 * Calculates projected total worked hours for today.
 * Planned-Stop periods contribute their full planned duration (end − start).
 * Open periods (end: null) contribute live elapsed (now − start).
 * Closed past periods contribute their fixed duration.
 */
export function calculateProjectedWorkedHours(windows: WorkPeriod[], nowHHMM: string): number {
  return windows.reduce(
    (total, w) => total + Math.max(0, elapsedHours(w.start, w.end ?? nowHHMM) - breakSubtaskHours(w)),
    0,
  )
}

export function isBreakSubtask(subtask: WorkPeriodSubtask): boolean {
  return subtask.category === BREAK_CATEGORY
}

function breakSubtaskHours(period: WorkPeriod): number {
  return period.subtasks.filter(isBreakSubtask).reduce((sum, s) => sum + s.hours, 0)
}

/** Hours of the subtasks that book work, i.e. all but logged breaks. */
export function bookedSubtaskHours(period: WorkPeriod): number {
  return period.subtasks.filter((s) => !isBreakSubtask(s)).reduce((sum, s) => sum + s.hours, 0)
}

/** Elapsed period time minus logged break subtasks. */
export function calculateWorkedHours(windows: WorkPeriod[], now?: string): number {
  return windows.reduce((total, w) => {
    // When now is provided, treat a future end as live (accrue up to now).
    const isFutureEnd = now !== undefined && w.end !== null && parseMinutes(w.end) > parseMinutes(now)
    const endTime = isFutureEnd ? now : (w.end ?? now)
    if (endTime === undefined) return total
    return total + Math.max(0, elapsedHours(w.start, endTime) - breakSubtaskHours(w))
  }, 0)
}

export interface PlannedStopState {
  isPlannedStopMode: boolean
  plannedStopTime: string | null
  countdownHours: number
}

/**
 * Derives whether "remaining" should count down to a planned-stop period's end
 * rather than the usual target/overtime subtraction. Shared by useRemainingHours
 * (badge/tray) and DayView (overtime bar) so all three stay in sync.
 */
export function derivePlannedStopState(
  windows: WorkPeriod[],
  nowHHMM: string,
  remainingTimeReference: 'planned-stop' | 'target-hours',
): PlannedStopState {
  const plannedStopPeriod = findPlannedStopPeriod(windows, nowHHMM)
  const isPlannedStopMode = !!plannedStopPeriod && remainingTimeReference !== 'target-hours'
  const plannedStopTime = plannedStopPeriod?.end ?? null
  const plannedStopEnd = plannedStopPeriod?.end
  const countdownHours = plannedStopEnd ? (parseMinutes(plannedStopEnd) - parseMinutes(nowHHMM)) / 60 : 0
  return { isPlannedStopMode, plannedStopTime, countdownHours }
}

export function calcSubtaskHours(startedAt: string, stoppedAt: string): number {
  return elapsedHours(startedAt, stoppedAt)
}

/**
 * Wall-clock time `hours` after `time` ("HH:MM"), wrapping past midnight.
 * Used to project when a countdown (e.g. remaining hours) will hit zero.
 */
export function addHoursToTime(time: string, hours: number): string {
  const dayMinutes = 24 * 60
  const total = (((parseMinutes(time) + Math.round(hours * 60)) % dayMinutes) + dayMinutes) % dayMinutes
  const h = Math.floor(total / 60)
  const m = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}
