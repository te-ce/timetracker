// @vitest-environment node
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createAwayTracker } = require('./away-tracker.cjs')

const MIN = 60_000
const T0 = new Date(2026, 5, 9, 12, 0).getTime()

describe('createAwayTracker', () => {
  let dir, clock, idle, tracking, onReturn
  const create = () =>
    createAwayTracker({
      file: path.join(dir, 'away.json'),
      isTracking: () => tracking,
      idleSeconds: () => idle,
      onReturn,
      log: () => {},
      now: () => clock,
    })

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-away-'))
    clock = T0
    idle = 0
    tracking = true
    onReturn = vi.fn()
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('asks after an absence of 15 minutes', () => {
    const away = create()
    away.lock()
    clock += 15 * MIN
    away.unlock()
    expect(away.getPending()).toEqual({ leftAt: T0, returnedAt: T0 + 15 * MIN })
    expect(onReturn).toHaveBeenCalledTimes(1)
  })

  it('ignores a shorter absence', () => {
    const away = create()
    away.lock()
    clock += 14 * MIN
    away.unlock()
    expect(away.getPending()).toBeNull()
    expect(onReturn).not.toHaveBeenCalled()
  })

  it('ignores an absence while nothing is tracked', () => {
    tracking = false
    const away = create()
    away.lock()
    clock += 60 * MIN
    away.unlock()
    expect(away.getPending()).toBeNull()
  })

  it('counts from the last input when the screen locked by itself', () => {
    idle = 10 * 60
    const away = create()
    away.lock()
    clock += 5 * MIN
    away.unlock()
    expect(away.getPending()).toEqual({ leftAt: T0 - 10 * MIN, returnedAt: T0 + 5 * MIN })
  })

  it('stays away through a wake behind the lock screen, from the first signal until the unlock', () => {
    const away = create()
    away.lock()
    clock += 5 * MIN
    away.suspend()
    clock += 20 * MIN
    away.resume()
    expect(onReturn).not.toHaveBeenCalled()
    clock += 20 * MIN
    away.unlock()
    expect(away.getPending()).toEqual({ leftAt: T0, returnedAt: T0 + 45 * MIN })
  })

  it('treats a wake as the return when the screen never locked', () => {
    const away = create()
    away.suspend()
    clock += 30 * MIN
    away.resume()
    expect(away.getPending()).toEqual({ leftAt: T0, returnedAt: T0 + 30 * MIN })
  })

  it('survives a restart, waiting for the unlock if the app starts behind the lock screen', () => {
    create().shutdown()
    clock += 60 * MIN
    const restarted = create()
    restarted.start(true)
    expect(restarted.getPending()).toBeNull()
    restarted.unlock()
    expect(restarted.getPending()).toEqual({ leftAt: T0, returnedAt: T0 + 60 * MIN })
    expect(create().getPending()).toEqual({ leftAt: T0, returnedAt: T0 + 60 * MIN })
  })

  it('keeps an unanswered absence through a short one, and replaces it with a newer long one', () => {
    const away = create()
    away.lock()
    clock += 30 * MIN
    away.unlock()
    away.lock()
    clock += MIN
    away.unlock()
    expect(away.getPending()?.leftAt).toBe(T0)

    const secondLeave = clock
    away.lock()
    clock += 30 * MIN
    away.unlock()
    expect(away.getPending()?.leftAt).toBe(secondLeave)
  })

  it('forgets only the absence that was answered', () => {
    const away = create()
    away.lock()
    clock += 30 * MIN
    away.unlock()
    away.resolve(T0 - 1)
    expect(away.getPending()).not.toBeNull()
    away.resolve(T0)
    expect(away.getPending()).toBeNull()
  })

  it('recovers from a corrupt file', () => {
    fs.writeFileSync(path.join(dir, 'away.json'), '{')
    const away = create()
    expect(away.getPending()).toBeNull()
    away.lock()
    clock += 30 * MIN
    away.unlock()
    expect(away.getPending()).not.toBeNull()
  })
})
