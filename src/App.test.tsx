import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { router } from './routes/router'
import { useThemeStore } from './shared/themeStore'
import { useAuthStore } from './shared/authStore'
import { useUndoStore } from './shared/undoStore'
import { makeElectronAPI } from './test/fakeElectron'

function noop() {}

function mockElectronWindowApi(): { onShow: (() => void) | undefined } {
  const handle: { onShow: (() => void) | undefined } = { onShow: undefined }
  window.electronAPI = {
    autolaunch: { get: () => Promise.resolve(false), set: () => Promise.resolve() },
    tray: {
      sync: noop,
      onStartSubtask: () => noop,
      onStopSubtask: () => noop,
      onTick: () => noop,
      onStopAll: () => noop,
      onStartWorkPeriod: () => noop,
      onTogglePresentingMode: () => noop,
    },
    hotkey: {
      onToggle: () => noop,
      onTogglePresenting: () => noop,
      setGlobal: () => Promise.resolve(true),
      setPresenting: () => Promise.resolve(true),
    },
    storage: { get: () => Promise.resolve(null), put: () => Promise.resolve(), delete: () => Promise.resolve() },
    localFolder: {
      pickFolder: () => Promise.resolve(null),
      get: () => Promise.resolve(null),
      put: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    },
    notify: { goalReached: noop, sprintExportDue: noop },
    away: { getPending: () => Promise.resolve(null), resolve: () => Promise.resolve(), onReturned: () => () => {} },
    log: { write: () => {}, read: () => Promise.resolve([]) },
    window: {
      onShow: (cb: () => void) => {
        handle.onShow = cb
        return noop
      },
      show: noop,
    },
  }
  return handle
}

function renderApp(path = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const memoryHistory = createMemoryHistory({ initialEntries: [path] })
  router.update({ history: memoryHistory })
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('App', () => {
  it('renders the app shell with navigation', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const memoryHistory = createMemoryHistory({ initialEntries: ['/'] })
    router.update({ history: memoryHistory })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Timetracker')).toBeInTheDocument()
    expect(screen.getByRole('navigation')).toBeInTheDocument()
  })

  it('renders all nav links', async () => {
    renderApp()
    expect(await screen.findByRole('link', { name: /month/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /table/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /day/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /sprint/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /settings/i })).toBeInTheDocument()
  })

  it('renders theme toggle button', async () => {
    renderApp()
    const btn = await screen.findByRole('button', { name: /switch to (light|dark) mode/i })
    expect(btn).toBeInTheDocument()
  })

  it('toggles theme when theme button is clicked', async () => {
    useThemeStore.setState({ theme: 'light' })
    renderApp()
    const btn = await screen.findByRole('button', { name: /switch to dark mode/i })
    await userEvent.click(btn)
    expect(useThemeStore.getState().theme).toBe('dark')
  })

  it('renders undo and redo buttons', async () => {
    renderApp()
    expect(await screen.findByRole('button', { name: /^undo$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^redo$/i })).toBeInTheDocument()
  })

  it('undo button is disabled when there is nothing to undo', async () => {
    useUndoStore.setState({ past: [], future: [], canUndo: false, canRedo: false })
    renderApp()
    const undoBtn = await screen.findByRole('button', { name: /^undo$/i })
    expect(undoBtn).toBeDisabled()
  })

  it('renders keyboard shortcuts button', async () => {
    renderApp()
    const btn = await screen.findByRole('button', { name: /keyboard shortcuts/i })
    expect(btn).toBeInTheDocument()
  })

  it('opens keyboard shortcut legend when shortcut button is clicked', async () => {
    renderApp()
    const btn = await screen.findByRole('button', { name: /keyboard shortcuts/i })
    await userEvent.click(btn)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('shows sync indicator when msalInstance is not configured', async () => {
    renderApp()
    const indicator = await screen.findByLabelText(/local only mode/i)
    expect(indicator).toBeInTheDocument()
  })

  it('shows local only sync indicator (no msal configured)', async () => {
    useAuthStore.setState({ isAuthenticated: false })
    renderApp()
    const indicator = await screen.findByLabelText(/local only mode/i)
    expect(indicator).toBeInTheDocument()
  })

  it('navigates to / when pressing the "d" hotkey', async () => {
    renderApp('/month')
    await screen.findByText('Timetracker')
    fireEvent.keyDown(document, { key: 'd' })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })

  it('navigates to /table when pressing the "g" hotkey', async () => {
    renderApp('/')
    await screen.findByText('Timetracker')
    fireEvent.keyDown(document, { key: 'g' })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/table')
    })
  })

  it('ignores hotkeys when focus is in an input', async () => {
    renderApp('/table')
    await screen.findByText('Timetracker')
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    // pressing 'm' (month hotkey) while inside an input should not navigate away
    fireEvent.keyDown(input, { key: 'm' })
    // pathname should remain on /grid, not have navigated to /
    await new Promise((r) => setTimeout(r, 50))
    expect(router.state.location.pathname).toBe('/table')
    document.body.removeChild(input)
  })

  it('navigates to /month when pressing the "m" hotkey', async () => {
    renderApp('/')
    await screen.findByText('Timetracker')
    fireEvent.keyDown(document, { key: 'm' })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/month')
    })
  })

  it('navigates to /sprint when pressing the "s" hotkey', async () => {
    renderApp('/')
    await screen.findByText('Timetracker')
    fireEvent.keyDown(document, { key: 's' })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sprint')
    })
  })

  it('Ctrl+Z triggers undo', async () => {
    const undo = vi.fn().mockResolvedValue(undefined)
    const cmd = { description: 'test', undo: vi.fn(), redo: vi.fn() }
    useUndoStore.setState({ past: [cmd], future: [], canUndo: true, canRedo: false, undo, redo: vi.fn() })
    renderApp('/')
    await screen.findByText('Timetracker')
    fireEvent.keyDown(document, { key: 'z', ctrlKey: true })
    await waitFor(() => {
      expect(undo).toHaveBeenCalled()
    })
  })

  it('Ctrl+Shift+Z triggers redo', async () => {
    const redo = vi.fn().mockResolvedValue(undefined)
    const cmd = { description: 'test', undo: vi.fn(), redo: vi.fn() }
    useUndoStore.setState({ past: [], future: [cmd], canUndo: false, canRedo: true, undo: vi.fn(), redo })
    renderApp('/')
    await screen.findByText('Timetracker')
    fireEvent.keyDown(document, { key: 'z', ctrlKey: true, shiftKey: true })
    await waitFor(() => {
      expect(redo).toHaveBeenCalled()
    })
  })

  it('re-syncs a stale day view to today when the window is restored from the tray', async () => {
    const electronApi = mockElectronWindowApi()

    renderApp('/?date=2000-01-01')
    // The router is a shared singleton that stays mounted across tests, so
    // swapping in a new memory history does not load it by itself. Load
    // explicitly so the assertions below observe the intended location.
    await router.load()
    await screen.findByText('Timetracker')
    // Overwrite what the mount's own location-save effect just wrote: this simulates
    // a window that has been sitting hidden in the tray since a genuine "today" visit,
    // with no navigation happening (and so no re-save) as the calendar day rolled over.
    localStorage.setItem('timetracker-last-view', '/')

    electronApi.onShow?.()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
    expect((router.state.location.search as { date: string }).date).not.toBe('2000-01-01')

    delete window.electronAPI
  })

  it('leaves a deliberately-navigated past date alone when the window is restored from the tray', async () => {
    const electronApi = mockElectronWindowApi()

    renderApp('/?date=2000-01-01')
    await screen.findByText('Timetracker')
    // Same shared-singleton race as above: wait for the new history to load
    // before seeding last-view and firing onShow.
    await router.load()
    localStorage.setItem('timetracker-last-view', '/?date=2000-01-01')

    electronApi.onShow?.()

    await new Promise((r) => setTimeout(r, 50))
    expect((router.state.location.search as { date: string }).date).toBe('2000-01-01')

    delete window.electronAPI
  })

  it('removes its window:show listener when unmounted', async () => {
    const ipc = await makeElectronAPI()
    window.electronAPI = ipc.api

    const { unmount } = renderApp()
    await screen.findByText('Timetracker')
    expect(ipc.listenerCount('window:show')).toBe(1)
    unmount()
    expect(ipc.listenerCount('window:show')).toBe(0)

    delete window.electronAPI
  })

  it('opens keyboard shortcut legend with "?" key', async () => {
    renderApp('/')
    await screen.findByText('Timetracker')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(document, { key: '?' })
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
  })

  it('closes keyboard shortcut legend with Escape', async () => {
    renderApp('/')
    await screen.findByText('Timetracker')
    fireEvent.keyDown(document, { key: '?' })
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })
})

describe('HeaderControls overflow dropdown', () => {
  const FULL_ORDER = ['remainingHours', 'officeStats', 'sync', 'timeFormat', 'undo', 'shortcuts', 'theme']

  beforeEach(() => {
    localStorage.removeItem('header-layout:v1')
  })

  it('renders actual item component in overflow dropdown', async () => {
    localStorage.setItem('header-layout:v1', JSON.stringify({ order: FULL_ORDER, hidden: ['theme'] }))
    renderApp()
    await screen.findByText('Timetracker')

    await userEvent.click(screen.getByRole('button', { name: /hidden header items/i }))

    expect(screen.getByRole('button', { name: /switch to (light|dark) mode/i })).toBeInTheDocument()
  })

  it('hidden item in dropdown remains interactive', async () => {
    useThemeStore.setState({ theme: 'light' })
    localStorage.setItem('header-layout:v1', JSON.stringify({ order: FULL_ORDER, hidden: ['theme'] }))
    renderApp()
    await screen.findByText('Timetracker')

    await userEvent.click(screen.getByRole('button', { name: /hidden header items/i }))
    await userEvent.click(screen.getByRole('button', { name: /switch to dark mode/i }))

    expect(useThemeStore.getState().theme).toBe('dark')
  })
})
