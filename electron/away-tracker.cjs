const { readJsonFile, writeJsonFileAtomic } = require('./json-files.cjs')

const AWAY_THRESHOLD_MS = 15 * 60_000

/**
 * Remembers when the user left the computer while tracking, on disk so it survives a quit or reboot.
 * State: `leftAt` while they are gone, `pending` ({ leftAt, returnedAt }) until they answer the dialog.
 */
function createAwayTracker({ file, isTracking, idleSeconds, onReturn, log, now = Date.now }) {
  let locked = false

  function load() {
    try {
      return readJsonFile(file) ?? {}
    } catch (e) {
      log('error', 'away:readFailed', e)
      return {}
    }
  }

  function save(state) {
    try {
      writeJsonFileAtomic(file, JSON.stringify(state))
    } catch (e) {
      log('error', 'away:writeFailed', e)
    }
  }

  function leave(reason) {
    const state = load()
    // Lock is usually followed by sleep; the first signal is when they left.
    if (state.leftAt || !isTracking()) return
    // An automatic lock fires minutes after the last input, which is when they really left.
    const idle = idleSeconds()
    const leftAt = now() - idle * 1000
    log('info', 'away:left', { reason, leftAt: new Date(leftAt).toISOString(), idleSeconds: idle })
    save({ ...state, leftAt })
  }

  function comeBack(reason) {
    const { leftAt, pending } = load()
    if (!leftAt) return
    const returnedAt = now()
    const minutes = Math.round((returnedAt - leftAt) / 60_000)
    const ask = returnedAt - leftAt >= AWAY_THRESHOLD_MS
    log('info', 'away:returned', { reason, minutes, ask })
    // A short absence must not drop an earlier one that is still unanswered.
    save({ pending: ask ? { leftAt, returnedAt } : pending })
    if (ask) onReturn()
  }

  return {
    lock() {
      locked = true
      leave('lock')
    },
    suspend: () => leave('suspend'),
    shutdown: () => leave('shutdown'),
    unlock() {
      locked = false
      comeBack('unlock')
    },
    // A Mac also wakes behind the lock screen with nobody there; the unlock follows when they are back.
    resume() {
      if (!locked) comeBack('resume')
    },
    start(isLocked) {
      locked = isLocked
      if (!isLocked) comeBack('start')
    },
    getPending: () => load().pending ?? null,
    /** `leftAt` names the answered absence, so a newer one is kept. */
    resolve(leftAt) {
      const state = load()
      if (state.pending?.leftAt === leftAt) save({ ...state, pending: undefined })
    },
  }
}

module.exports = { createAwayTracker }
