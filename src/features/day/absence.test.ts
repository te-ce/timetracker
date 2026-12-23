import { describe, it, expect } from 'vitest'
import { findPeriodsLeftOpen, stopPeriodsAt } from './absence'
import type { WorkPeriod } from '../../infra/repositories/types'

const period = (overrides: Partial<WorkPeriod>): WorkPeriod => ({
  id: 'w',
  start: '09:00',
  end: null,
  category: '_INFRA',
  subtasks: [],
  ...overrides,
})

describe('findPeriodsLeftOpen', () => {
  it('finds only open periods that started before the user left', () => {
    const windows = [
      period({ id: 'closed', start: '08:00', end: '09:00' }),
      period({ id: 'planned', end: '18:00' }),
      period({ id: 'open' }),
      period({ id: 'same-minute', start: '12:00' }),
      period({ id: 'later', start: '13:00' }),
    ]
    expect(findPeriodsLeftOpen(windows, '12:00').map((w) => w.id)).toEqual(['open'])
  })
})

describe('stopPeriodsAt', () => {
  it('ends the open period and its live subtask at the given time, leaving others alone', () => {
    const closed = period({ id: 'closed', start: '08:00', end: '09:00' })
    const later = period({ id: 'later', start: '13:00' })
    const open = period({ id: 'open', subtasks: [{ id: 's', category: '_MAINT', hours: 0, startedAt: '11:00' }] })

    expect(stopPeriodsAt({ windows: [closed, open, later], note: 'n' }, '12:00')).toEqual({
      note: 'n',
      windows: [
        closed,
        {
          ...open,
          end: '12:00',
          subtasks: [{ id: 's', category: '_MAINT', hours: 1, startedAt: '11:00', stoppedAt: '12:00' }],
        },
        later,
      ],
    })
  })
})
