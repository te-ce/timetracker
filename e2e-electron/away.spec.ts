import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

declare global {
  // eslint-disable-next-line no-var
  var __e2eClickTrayStopAll: (() => void) | undefined
}

/**
 * Drives the real main process: an absence saved before a quit is picked up on
 * the next launch, and the answer is written to the day the user left.
 */

const DEV_URL = 'http://timetracker.localhost:5173'
const CATEGORY = '_COREMEDIA'

const BASE_CONFIG = {
  sollstunden: 8,
  autoCategory: null,
  federalState: null,
  sprintLengthDays: 14,
  sprintStartDate: null,
  customCategories: [],
  sharepointUrl: null,
  targetSheet: null,
  categoryMapping: {},
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function waitForDevServer(): Promise<void> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(DEV_URL)
      if (res.ok) return
    } catch {
      // server not up yet
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Dev server at ${DEV_URL} did not start in time`)
}

let devServer: ChildProcess
let userDataDir: string

test.beforeAll(async () => {
  devServer = spawn('pnpm', ['dev', '--host', 'timetracker.localhost', '--port', '5173', '--strictPort'], {
    cwd: join(import.meta.dirname, '..'),
    stdio: 'ignore',
  })
  await waitForDevServer()
})

test.afterAll(() => {
  devServer.kill()
})

test.beforeEach(() => {
  userDataDir = mkdtempSync(join(tmpdir(), 'timetracker-e2e-'))
})

test.afterEach(() => {
  rmSync(userDataDir, { recursive: true, force: true })
})

function seedForgottenStop(leftAt: Date): string {
  const date = isoDate(leftAt)
  const storageDir = join(userDataDir, 'storage')
  const monthFile = join(storageDir, `months/${date.slice(0, 7)}.json`)
  mkdirSync(join(storageDir, 'months'), { recursive: true })
  writeFileSync(join(storageDir, 'config.json'), JSON.stringify(BASE_CONFIG))
  writeFileSync(
    monthFile,
    JSON.stringify({
      [date]: { windows: [{ id: 'forgotten', start: '09:00', end: null, category: CATEGORY, subtasks: [] }] },
    }),
  )
  writeFileSync(join(userDataDir, 'away.json'), JSON.stringify({ leftAt: leftAt.getTime() }))
  return monthFile
}

async function launchApp(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    cwd: join(import.meta.dirname, '..'),
    env: { ...process.env, NODE_ENV: 'development', E2E_ELECTRON_TEST: 'true' },
  })
  // isDev also opens a DevTools window; find the app's own window by URL
  // rather than assuming firstWindow() is it.
  let page = app.windows().find((p) => p.url().startsWith(DEV_URL))
  if (!page) page = await app.waitForEvent('window', { predicate: (p) => p.url().startsWith(DEV_URL) })
  await page.waitForLoadState()
  // needsSetup is computed once at module load from localStorage — seed and
  // reload so Root.tsx picks it up rather than showing the setup wizard.
  await page.evaluate(() => localStorage.setItem('msal-bootstrap-skipped', 'true'))
  await page.reload()
  await page.waitForLoadState()
  return { app, page }
}

test('asks about a stop forgotten yesterday and writes it to yesterday', async () => {
  const leftAt = new Date()
  leftAt.setDate(leftAt.getDate() - 1)
  leftAt.setHours(17, 30, 0, 0)
  const monthFile = seedForgottenStop(leftAt)
  const { app, page } = await launchApp()

  try {
    // Launch counts as the return, unless this machine's screen is locked: then the unlock does.
    await app.evaluate(({ powerMonitor }) => powerMonitor.emit('unlock-screen'))

    const dialog = page.getByRole('dialog', { name: 'Did you stop working?' })
    await dialog.getByRole('button', { name: 'Stop at 17:30' }).click()
    await expect(dialog).toBeHidden()

    const stored = JSON.parse(readFileSync(monthFile, 'utf8'))
    expect(stored[isoDate(leftAt)].windows).toMatchObject([{ id: 'forgotten', start: '09:00', end: '17:30' }])
    await expect.poll(() => JSON.parse(readFileSync(join(userDataDir, 'away.json'), 'utf8'))).toEqual({})
  } finally {
    await app.close()
  }
})
