import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { AwayDialog } from './AwayDialog'
import { RepositoryProvider } from '../../infra/repositories/RepositoryContext'
import { InMemoryMonthRepository } from '../../infra/repositories/in-memory/month-repository'
import { InMemoryConfigRepository } from '../../infra/repositories/in-memory/config-repository'
import { InMemorySprintExportRepository } from '../../infra/repositories/in-memory/sprint-export-repository'
import { InMemoryTrashRepository } from '../../infra/repositories/in-memory/trash-repository'
import { DEFAULT_APP_CONFIG } from '../../shared/appConfigDefaults'
import { useSprintEndReminderStore } from '../../shared/sprintEndReminderStore'
import type { WorkPeriod } from '../../infra/repositories/types'

const OPEN: WorkPeriod = { id: 'w', start: '09:00', end: null, category: '_INFRA', subtasks: [] }
const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute).getTime()
const LUNCH = { leftAt: at(9, 12, 19), returnedAt: at(9, 13, 39) }

describe('AwayDialog', () => {
  const show = vi.fn()
  let pending: { leftAt: number; returnedAt: number } | null
  let announceReturn: () => void

  const resolve = vi.fn(() => {
    pending = null
    return Promise.resolve()
  })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 9, 13, 40))
    show.mockClear()
    resolve.mockClear()
    pending = LUNCH
    announceReturn = () => {}
    useSprintEndReminderStore.setState({ requested: false })
    vi.stubGlobal('electronAPI', {
      window: { show },
      log: { write: () => {} },
      away: {
        getPending: () => Promise.resolve(pending),
        resolve,
        onReturned: (cb: () => void) => {
          announceReturn = cb
          return () => {}
        },
      },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    onlineManager.setOnline(true)
    vi.unstubAllGlobals()
  })

  function renderDialog(windows: WorkPeriod[] = [OPEN], date = '2026-06-09') {
    const monthRepo = new InMemoryMonthRepository({ '2026-06': { [date]: { windows } } })
    const repos = {
      monthRepo,
      configRepo: new InMemoryConfigRepository(DEFAULT_APP_CONFIG),
      sprintExportRepo: new InMemorySprintExportRepository(),
      trashRepo: new InMemoryTrashRepository(monthRepo),
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RepositoryProvider repos={repos}>
          <AwayDialog />
        </RepositoryProvider>
      </QueryClientProvider>,
    )
    const windowsOn = async (day: string) => (await monthRepo.getMonth(2026, 6))[day]?.windows ?? []
    return { monthRepo, windowsOn }
  }

  const click = async (name: RegExp) => userEvent.click(await screen.findByRole('button', { name }))
  const expectClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

  it('shows the window and says when the user left and for how long', async () => {
    renderDialog()
    expect(await screen.findByText(/You left at 12:19 and were away for 1:20 h/)).toBeInTheDocument()
    expect(show).toHaveBeenCalled()
  })

  it('stops the work period at the time the user left', async () => {
    const { windowsOn } = renderDialog()
    await click(/stop at 12:19/i)
    await expectClosed()
    expect(await windowsOn('2026-06-09')).toEqual([{ ...OPEN, end: '12:19' }])
    expect(resolve).toHaveBeenCalledWith(LUNCH.leftAt)
    expect(useSprintEndReminderStore.getState().requested).toBe(true)
  })

  it('turns the absence into a break and continues in the same category', async () => {
    const { windowsOn } = renderDialog()
    await click(/it was a break/i)
    await expectClosed()
    expect(await windowsOn('2026-06-09')).toEqual([
      { ...OPEN, end: '12:19' },
      expect.objectContaining({ start: '13:39', end: null, category: '_INFRA' }),
    ])
    expect(useSprintEndReminderStore.getState().requested).toBe(false)
  })

  it('changes nothing when the user was working', async () => {
    const { windowsOn } = renderDialog()
    await click(/i was working/i)
    await expectClosed()
    expect(await windowsOn('2026-06-09')).toEqual([OPEN])
    expect(resolve).toHaveBeenCalledWith(LUNCH.leftAt)
  })

  it('treats Escape as "I was working" and ignores a stray Enter', async () => {
    const { windowsOn } = renderDialog()
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expectClosed()
    expect(await windowsOn('2026-06-09')).toEqual([OPEN])
  })

  it('stops on the day the user left when they return the next day', async () => {
    pending = { leftAt: at(8, 17, 30), returnedAt: at(9, 8, 0) }
    const { windowsOn } = renderDialog([OPEN], '2026-06-08')
    expect(await screen.findByText(/17:30 on Monday/)).toBeInTheDocument()
    await click(/stop at 17:30/i)
    await expectClosed()
    expect(await windowsOn('2026-06-08')).toEqual([{ ...OPEN, end: '17:30' }])
    expect(await windowsOn('2026-06-09')).toEqual([])
  })

  it('stays hidden when the work period was already stopped', async () => {
    const { monthRepo } = renderDialog([{ ...OPEN, end: '12:30' }])
    const getMonth = vi.spyOn(monthRepo, 'getMonth')
    await waitFor(() => expect(getMonth).toHaveBeenCalled())
    await act(async () => {
      await Promise.all(getMonth.mock.results.map((r) => r.value))
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(show).not.toHaveBeenCalled()
  })

  it('appears when the user returns while the app is running', async () => {
    pending = null
    renderDialog()
    pending = LUNCH
    act(() => announceReturn())
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('asks and saves while offline', async () => {
    onlineManager.setOnline(false)
    const { windowsOn } = renderDialog()
    await click(/stop at 12:19/i)
    await expectClosed()
    expect(await windowsOn('2026-06-09')).toEqual([{ ...OPEN, end: '12:19' }])
  })

  it('keeps asking when saving fails, and a retry finishes the break', async () => {
    const { monthRepo, windowsOn } = renderDialog()
    vi.spyOn(monthRepo, 'openWorkPeriod').mockRejectedValueOnce(new Error('disk full'))
    await click(/it was a break/i)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save')
    expect(resolve).not.toHaveBeenCalled()
    await click(/it was a break/i)
    await expectClosed()
    expect((await windowsOn('2026-06-09')).map((w) => [w.start, w.end])).toEqual([
      ['09:00', '12:19'],
      ['13:39', null],
    ])
  })
})
