import { expect, test, type Page } from '@playwright/test'
import { buildGalaxyFixture } from './buildGalaxyFixture'
import { PROGRESS_KEY } from './galaxyDaily'

let script: string
test.beforeAll(async () => {
  script = await buildGalaxyFixture()
})

test.beforeEach(async ({ context }) => {
  await context.route('**/*', route => route.abort())
  await context.routeWebSocket('**/*', socket => socket.close())
})

// No test API in the app bundle. These are separate pages and IDB connections
// on the same disposable origin, using the real repository and published board.
async function install(page: Page) {
  await page.route('**/repository-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto('/repository-fixture')
  await page.addScriptTag({ content: script })
}
async function open(page: Page) {
  await install(page)
  await page.evaluate(() => window.openGalaxy())
}
const read = (page: Page) => page.evaluate(() => window.galaxy.read())
const history = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('daily-puzzles:stats') ?? '[]'))

test('two simultaneous opens claim a legacy save once and ignore old-build writes', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await Promise.all([install(a), install(b)])
  await a.evaluate(key => localStorage.setItem(key, JSON.stringify({
    ...window.legacy, notes: { cells: [[0, 1], [70, 1]], edges: ['0:1', '5:6'] },
  })), PROGRESS_KEY)
  await Promise.all([a, b].map(p => p.evaluate(() => window.openGalaxy())))
  const row = await read(a)
  expect(row?.progress).toMatchObject({ walls: ['0:1'], hints: 2, elapsedMs: 1900, notes: { cells: [[0, 1]], edges: ['5:6'] } })
  expect(await b.evaluate(() => window.galaxy.visit.generation)).toBe(row?.generation)
  await b.evaluate(key => localStorage.setItem(key, JSON.stringify({ ...window.legacy, walls: ['4:5'] })), PROGRESS_KEY)
  const fresh = await context.newPage()
  await open(fresh)
  expect(await read(fresh)).toEqual(row)
})

test('queued edit and stale counters keep notes, maximum counters and revision-specific attempt time', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  const old = await a.evaluate(async () => {
    const edit = window.galaxy.edit('0:1', 500, 3)
    await edit.committed
    return edit.revision
  })
  await open(b)
  const revision = await b.evaluate(async () => {
    const { edit, repository, visit } = window.galaxy
    const action = edit('4:5')
    const time = { elapsedMs: 200, attemptElapsedMs: 100 }
    const flushed = repository.flush(visit, action.revision, time, 2)
    time.attemptElapsedMs = 180
    await Promise.all([action.committed, flushed])
    return action.revision
  })
  await a.evaluate(rev => window.galaxy.repository.flush(window.galaxy.visit, rev, { elapsedMs: 900, attemptElapsedMs: 700 }, 1), old)
  expect((await read(b))?.progress).toMatchObject({
    walls: ['4:5'], notes: { edges: ['5:6'] }, elapsedMs: 900, attemptElapsedMs: 100, hints: 3, revision,
  })
})

test('delayed timer, edit and solve cannot touch an ended generation or its replay', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  await open(b)
  await b.evaluate(() => window.galaxy.edit('0:1').committed)
  const before = await read(b)
  expect(before?.progress?.walls).toEqual(['0:1'])
  expect(await b.evaluate(async () => (await window.galaxy.solve()).status)).toBe('saved')
  const ended = await read(a)
  expect(ended?.generation).not.toBe(before?.generation)
  expect(ended?.progress).toBeNull()
  const first = await history(b)
  expect(first).toHaveLength(1)
  const stale = () => a.evaluate(async () => {
    const { repository, visit, solve, edit } = window.galaxy
    return [
      await repository.flush(visit, null, { elapsedMs: 6000 }, 5),
      await edit('2:3').committed,
      (await solve()).status,
    ]
  })
  expect(await stale()).toEqual(['superseded', 'superseded', 'superseded'])
  expect(await read(b)).toEqual(ended)
  const replay = await context.newPage()
  await open(replay)
  expect(await replay.evaluate(() => window.galaxy.progress)).toBeNull()
  await replay.evaluate(() => window.galaxy.edit('4:5').committed)
  const active = await read(replay)
  expect(active?.progress).toMatchObject({ walls: ['4:5'], elapsedMs: 100 })
  expect(await stale()).toEqual(['superseded', 'superseded', 'superseded'])
  expect(await read(replay)).toEqual(active)
  expect(await replay.evaluate(async () => (await window.galaxy.solve()).history?.firstSolve)).toEqual(first[0])
  expect(await history(replay)).toEqual(first)
  expect((await read(b))?.progress).toBeNull()
})

// Abort *after* a successful request. Reporting success in onsuccess instead
// of oncomplete would silently acknowledge a rolled-back save.
async function abortNext(page: Page, operation: 'add' | 'put') {
  await page.evaluate(op => {
    const original = IDBObjectStore.prototype[op]
    IDBObjectStore.prototype[op] = function (value) {
      IDBObjectStore.prototype[op] = original
      const request = original.call(this, value)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  }, operation)
}

test('migration abort keeps v1 recoverable and an aborted restore retains the prior generation', async ({ page }) => {
  await install(page)
  const raw = await page.evaluate(key => {
    const value = JSON.stringify(window.legacy)
    localStorage.setItem(key, value)
    return value
  }, PROGRESS_KEY)
  await abortNext(page, 'add')
  await expect(page.evaluate(() => window.openGalaxy())).rejects.toThrow(/aborted/i)
  expect(await page.evaluate(key => localStorage.getItem(key), PROGRESS_KEY)).toBe(raw)
  await page.evaluate(() => window.openGalaxy())
  const before = await read(page)
  expect(before?.progress?.walls).toEqual(['0:1'])
  await abortNext(page, 'put')
  await expect(page.evaluate(value => window.galaxy.repository.restore(window.galaxy.board, value), raw)).rejects.toThrow(/aborted/i)
  expect(await read(page)).toEqual(before)
})

test('rejected history keeps progress, and late Retry cannot remove an imported replay', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  await a.evaluate(() => window.galaxy.edit('0:1').committed)
  await open(b)
  const before = await read(a)
  const denied = await a.evaluate(async () => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'daily-puzzles:stats') throw new DOMException('Denied', 'QuotaExceededError')
      original.call(this, key, value)
    }
    try { return (await window.galaxy.solve()).status }
    finally { Storage.prototype.setItem = original }
  })
  expect(denied).toBe('unsaved')
  expect(await read(b)).toEqual(before)
  expect(await history(b)).toEqual([])
  expect(await b.evaluate(async () => (await window.galaxy.solve()).status)).toBe('saved')
  const first = await history(b)
  await b.evaluate(generation => window.galaxy.repository.restore(window.galaxy.board,
    JSON.stringify({ ...window.legacy, walls: ['4:5'], generation })), before!.generation)
  const imported = await read(b)
  expect(imported?.progress?.walls).toEqual(['4:5'])
  expect(imported?.generation).not.toBe(before!.generation)
  expect(await a.evaluate(async () => (await window.galaxy.solve()).status)).toBe('superseded')
  expect(await history(b)).toEqual(first)
  expect(await read(b)).toEqual(imported)
})

test('a backup recovers confirmed history after abort, and late cleanup cannot erase a replay', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  await a.evaluate(() => window.galaxy.edit('0:1').committed)
  await open(b)
  const before = await read(a)
  await abortNext(a, 'put')
  const result = await a.evaluateHandle(() => window.galaxy.solve())
  expect(await result.evaluate(value => value.status)).toBe('cleanup-pending')
  const first = await history(b)
  expect(first).toHaveLength(1)
  const backup = await b.evaluate(async () => JSON.parse(await window.galaxy.backup()).keys)
  expect(backup[PROGRESS_KEY]).toBeUndefined()
  expect(JSON.parse(backup['daily-puzzles:stats'])).toEqual(first)
  const ended = await read(b)
  expect(ended?.generation).not.toBe(before?.generation)
  expect(ended?.progress).toBeNull()
  await b.evaluate(() => window.openGalaxy())
  await b.evaluate(() => window.galaxy.edit('4:5').committed)
  const replay = await read(b)
  expect(replay?.progress?.walls).toEqual(['4:5'])
  expect(await result.evaluate(async value => value.status === 'cleanup-pending' ? await value.cleanup() : 'unexpected')).toBe('committed')
  expect(await read(b)).toEqual(replay)
  expect(await history(b)).toEqual(first)
})

test('concurrent finishes record one solve and advance exactly once', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  await open(b)
  const outcomes = await Promise.all([a, b].map(p => p.evaluate(async () => (await window.galaxy.solve()).status)))
  expect(outcomes.sort()).toEqual(['saved', 'superseded'])
  expect(await history(b)).toHaveLength(1)
  expect((await read(b))?.progress).toBeNull()
})

test('blocked storage, lock denial and invalid saves never fall back to unguarded writes', async ({ page }) => {
  await install(page)
  await page.evaluate(() => Object.defineProperty(window, 'localStorage', {
    configurable: true, get() { throw Error('Storage blocked') },
  }))
  await expect(page.evaluate(() => window.openGalaxy())).rejects.toThrow(/Storage blocked/)
  await open(page)
  await page.evaluate(() => Object.defineProperty(navigator, 'locks', {
    value: { request: () => Promise.reject(Error('Lock denied')) },
  }))
  await expect(page.evaluate(() => window.galaxy.solve())).rejects.toThrow(/Lock denied/)
  expect(await history(page)).toEqual([])
  const before = await read(page)
  await expect(page.evaluate(() => window.galaxy.repository.restore(window.galaxy.board,
    JSON.stringify({ ...window.legacy, board: 'wrong' })))).rejects.toThrow(/Invalid Galaxies save/)
  await expect(page.evaluate(() => {
    const { visit, repository, walls } = window.galaxy
    repository.edit(visit, { walls, notes: { cells: new Map(), edges: new Set() } }, { elapsedMs: 1 }, 0)
  })).rejects.toThrow(/Invalid unfinished edit/)
  expect(await read(page)).toEqual(before)
})

test('database loss cannot silently re-adopt an obsolete localStorage value', async ({ page }) => {
  await open(page)
  await page.evaluate(key => {
    localStorage.setItem(key, JSON.stringify(window.legacy))
    window.galaxy.repository.close()
    return new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('daily-puzzles.galaxies')
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
  }, PROGRESS_KEY)
  const connected = await page.evaluateHandle(() => window.connectGalaxy())
  await expect(connected.evaluate(db => db.read())).rejects.toThrow(/recovery required/)
  await expect(connected.evaluate(db => db.backup())).rejects.toThrow(/recovery required/)
  await expect(page.evaluate(() => window.openGalaxy())).rejects.toThrow(/recovery required/)
  await connected.evaluate(db => db.repository.restore(db.board, JSON.stringify({ ...window.legacy, walls: ['2:3'] })))
  expect((await connected.evaluate(db => db.read()))?.progress?.walls).toEqual(['2:3'])
  const keys = await connected.evaluate(async db => JSON.parse(await db.backup()).keys)
  expect(JSON.parse(keys[PROGRESS_KEY]).walls).toEqual(['2:3'])
})

test('v1 export and import preserve active replay, omitted keys, unrelated games and first history', async ({ context }) => {
  const page = await context.newPage()
  await open(page)
  await page.evaluate(() => window.galaxy.edit('0:1').committed)
  const backup = () => page.evaluate(async () => JSON.parse(await window.galaxy.backup()))
  const original = await backup()
  expect(original.version).toBe(1)
  expect(Object.keys(original.keys)).toEqual([PROGRESS_KEY])
  expect(JSON.parse(original.keys[PROGRESS_KEY])).toMatchObject({ walls: ['0:1'], hints: 1, notes: { edges: ['5:6'] } })
  expect(JSON.parse(original.keys[PROGRESS_KEY])).not.toHaveProperty('generation')

  await page.evaluate(() => window.galaxy.solve())
  const first = await history(page)
  expect(first).toHaveLength(1)
  const ended = await backup()
  expect(ended.keys[PROGRESS_KEY]).toBeUndefined()
  const fresh = await context.newPage()
  await open(fresh)
  await fresh.evaluate(() => window.galaxy.edit('4:5').committed)
  const replay = await read(fresh)
  const restore = (file: unknown) => page.evaluate(raw => window.galaxy.restore(raw), JSON.stringify(file))
  expect(await restore(ended)).toMatchObject({ persisted: true, imported: 1, restored: 0 })
  expect(await restore(first)).toMatchObject({ persisted: true, legacy: true })
  expect(await read(fresh)).toEqual(replay)

  const unrelated = 'daily-puzzles.tents.v1.2026-09-26-tents'
  original.keys[unrelated] = 'unchanged'
  original.keys['daily-puzzles.galaxies.claimed.fake'] = '1'
  expect(await restore(original)).toMatchObject({ persisted: true, restored: 2 })
  expect(await fresh.evaluate(() => window.galaxy.edit('2:3').committed)).toBe('superseded')
  const after = await backup()
  expect(after.keys[unrelated]).toBe('unchanged')
  expect(after.keys[PROGRESS_KEY]).toEqual(original.keys[PROGRESS_KEY])
  expect(await history(page)).toEqual(first)
  const imported = await read(page)
  await abortNext(page, 'put')
  expect(await restore(original)).toMatchObject({ persisted: false, restored: 1 })
  expect(await read(fresh)).toEqual(imported)
})

// Hold a real conflicting transaction on another connection until the writer
// document is gone. Never rely on a timeout to establish transaction order.
async function holdAttempts(page: Page) {
  return page.evaluateHandle(() => new Promise<() => boolean>((resolve, reject) => {
    const db = indexedDB.open('daily-puzzles.galaxies', 1)
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const tx = db.result.transaction('attempts', 'readwrite')
      const store = tx.objectStore('attempts')
      const deadline = performance.now() + 8000
      let holding = true
      tx.oncomplete = tx.onabort = () => { holding = false; db.result.close() }
      const hold = () => {
        if (holding && performance.now() < deadline) store.get('busy').onsuccess = hold
        else holding = false
      }
      store.get('busy').onsuccess = () => {
        hold()
        resolve(() => {
          const active = holding
          holding = false
          return active
        })
      }
    }
  }))
}

for (const command of ['edit', 'flush'] as const) {
  test(`navigation recovers queued ${command} after writer termination`, async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage()
    await open(a)
    await open(b)
    await a.evaluate(() => window.galaxy.edit('0:1', 123, 1).committed)
    const first = await read(b)
    expect(first?.progress?.walls).toEqual(['0:1'])
    const release = await holdAttempts(b)
    try {
      await a.evaluate(({ command, revision }) => {
        const { repository, edit, visit } = window.galaxy
        window.addEventListener('pagehide', () => {
          if (command === 'flush') void repository.flush(visit, revision, { elapsedMs: 5555, attemptElapsedMs: 555 }, 3)
          localStorage.setItem('proof-pagehide', command)
        })
        if (command === 'edit') void edit('4:5', 5555, 3).committed
      }, { command, revision: first!.progress!.revision })
      await a.route('**/away', route => route.fulfill({ contentType: 'text/html', body: 'away' }))
      await a.goto('/away')
      expect(await b.evaluate(() => localStorage.getItem('proof-pagehide'))).toBe(command)
      await a.close()
    } finally {
      expect(await release.evaluate(resume => resume())).toBe(true)
    }
    const expected = {
      walls: command === 'edit' ? ['4:5'] : ['0:1'], hints: 3, elapsedMs: 5555,
      attemptElapsedMs: command === 'edit' ? 5 : 555, notes: { edges: ['5:6'] },
    }
    // Exercise both orders: a backup can be the first reader after termination.
    const exported = () => b.evaluate(async key => JSON.parse(JSON.parse(await window.galaxy.backup()).keys[key]), PROGRESS_KEY)
    if (command === 'flush') expect(await exported()).toMatchObject(expected)
    const fresh = await context.newPage()
    await open(fresh)
    expect(await fresh.evaluate(() => window.galaxy.progress)).toMatchObject(expected)
    const row = await read(fresh)
    expect(row?.progress).toMatchObject(expected)
    expect(await exported()).toEqual(row?.progress)
  })
}

test('a stale visit cannot replace an acknowledged edit even with a newer wall timestamp', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  await open(b)
  await b.evaluate(() => window.galaxy.edit('4:5', 500, 2).committed)
  const current = await read(b)
  expect(await a.evaluate(() => window.galaxy.edit('0:1', 900, 3).committed)).toBe('conflict')
  expect((await read(b))?.progress).toEqual({ ...current!.progress, elapsedMs: 900, hints: 3 })
})

test('aborted edit remains recoverable and a delayed duplicate cannot undo a later move or import', async ({ page }) => {
  await open(page)
  await abortNext(page, 'put')
  await expect(page.evaluate(() => window.galaxy.edit('0:1', 800, 4).committed)).rejects.toThrow(/aborted/i)
  const saved = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('galaxy-local/command/'))!
    return { key, value: localStorage.getItem(key)! }
  })
  const recovered = await read(page)
  expect(recovered?.progress).toMatchObject({ walls: ['0:1'], hints: 4 })
  expect(await page.evaluate(key => localStorage.getItem(key), saved.key)).toBeNull()
  await page.evaluate(() => window.galaxy.edit('4:5').committed)
  const next = await read(page)
  expect(next?.progress?.walls).toEqual(['4:5'])
  const redeliver = () => page.evaluate(({ key, value }) => localStorage.setItem(key, value), saved)
  await redeliver()
  expect(await read(page)).toEqual(next)
  await page.evaluate(() => window.galaxy.repository.restore(window.galaxy.board, JSON.stringify({
    ...window.legacy, elapsedMs: 10, hints: 0, walls: ['2:3'],
  })))
  await redeliver()
  expect((await read(page))?.progress).toMatchObject({ walls: ['2:3'], elapsedMs: 10, hints: 0 })
  expect(await page.evaluate(key => localStorage.getItem(key), saved.key)).toBeNull()
})

test('refused outbox write reports failure without advancing the visit cursor', async ({ page }) => {
  await open(page)
  const prior = await read(page)
  await expect(page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = () => { throw Error('Storage full') }
    try { window.galaxy.edit('0:1') }
    finally { Storage.prototype.setItem = original }
  })).rejects.toThrow(/Storage full/)
  expect(await read(page)).toEqual(prior)
  expect(await page.evaluate(() => window.galaxy.edit('4:5').committed)).toBe('committed')
  expect((await read(page))?.progress?.walls).toEqual(['4:5'])
})

async function interruptReceipt(page: Page) {
  // History writes succeed. Terminate after the intent is durable but prevent
  // recording the confirmation, simulating death between the two native calls.
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('galaxy-local/finish/') && JSON.parse(value).confirmed) throw Error('Interrupted receipt')
      original.call(this, key, value)
    }
  })
}

for (const replay of [false, true]) {
  test(`unreceipted ${replay ? 'replay stays playable' : 'first solve recovers from exact history'} after termination`, async ({ context }) => {
    const writer = await context.newPage()
    await open(writer)
    if (replay) {
      expect(await writer.evaluate(async () => (await window.galaxy.solve()).status)).toBe('saved')
      await writer.evaluate(() => window.openGalaxy())
    }
    await writer.evaluate(() => window.galaxy.edit('0:1').committed)
    const before = await read(writer)
    await interruptReceipt(writer)
    expect(await writer.evaluate(async () => (await window.galaxy.solve()).status)).toBe('cleanup-pending')
    const first = await history(writer)
    expect(first).toHaveLength(1)
    await writer.close()
    const fresh = await context.newPage()
    await open(fresh)
    const row = await read(fresh)
    if (replay) {
      expect(row?.generation).toBe(before?.generation)
      expect(row?.unconfirmedSolve).toBe(true)
      expect(row?.progress).toEqual(before?.progress)
      expect(await fresh.evaluate(() => window.galaxy.edit('4:5').committed)).toBe('committed')
      expect((await read(fresh))?.unconfirmedSolve).toBeUndefined()
    } else {
      expect(row?.generation).not.toBe(before?.generation)
      expect(row?.progress).toBeNull()
    }
    expect(await history(fresh)).toEqual(first)
    expect(await fresh.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('galaxy-local/')))).toBe(false)
  })
}

test('replay receipt recovers after renderer loss, without rewriting the original score', async ({ context }) => {
  const a = await context.newPage()
  await open(a)
  await a.evaluate(() => window.galaxy.solve())
  const first = await history(a)
  await a.evaluate(() => window.openGalaxy())
  await a.evaluate(() => window.galaxy.edit('4:5').committed)
  const replay = await read(a)
  await abortNext(a, 'put')
  expect(await a.evaluate(async () => (await window.galaxy.solve()).status)).toBe('cleanup-pending')
  await a.close()
  const b = await context.newPage()
  await open(b)
  const ended = await read(b)
  expect(ended?.generation).not.toBe(replay?.generation)
  expect(ended?.progress).toBeNull()
  expect(await history(b)).toEqual(first)
})

test('changed history after abort cannot retire the attempt even with a receipt', async ({ context }) => {
  const a = await context.newPage()
  await open(a)
  await a.evaluate(() => window.galaxy.edit('4:5').committed)
  const prior = await read(a)
  await abortNext(a, 'put')
  expect(await a.evaluate(async () => (await window.galaxy.solve()).status)).toBe('cleanup-pending')
  const first = await history(a)
  await a.evaluate(() => {
    const key = 'daily-puzzles:stats'
    const records = JSON.parse(localStorage.getItem(key)!)
    records[0].elapsedMs++
    localStorage.setItem(key, JSON.stringify(records))
  })
  await a.close()
  const b = await context.newPage()
  await install(b)
  await b.evaluate(() => {
    Storage.prototype.removeItem = () => { throw Error('Cleanup refused') }
  })
  await b.evaluate(() => window.openGalaxy())
  expect(await read(b)).toMatchObject({ generation: prior?.generation, progress: prior?.progress, unconfirmedSolve: true })
  await b.evaluate(records => localStorage.setItem('daily-puzzles:stats', JSON.stringify(records)), first)
  const c = await context.newPage()
  await open(c)
  expect(await read(c)).toMatchObject({ generation: prior?.generation, progress: prior?.progress, unconfirmedSolve: true })
})

test('stale same-generation solve cannot clear a newer acknowledged edit', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  await open(b)
  await b.evaluate(() => window.galaxy.edit('4:5').committed)
  const before = await read(b)
  expect(await a.evaluate(async () => (await window.galaxy.solve()).status)).toBe('superseded')
  expect(await history(a)).toEqual([])
  expect(await read(a)).toEqual(before)
})

test('closing a writer during rotation recovers the last queued move and its confirmed solve', async ({ context }) => {
  const writer = await context.newPage()
  await open(writer)
  const generation = await writer.evaluate(() => window.galaxy.visit.generation)
  // The solve may have to drain a previously aborted edit. That edit must
  // become durable before history, or rollback also undoes its parent revision.
  await abortNext(writer, 'put')
  await expect(writer.evaluate(() => window.galaxy.edit('4:5').committed)).rejects.toThrow(/aborted/i)
  await writer.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value) {
      const request = put.call(this, value)
      if (value.progress === null) {
        const deadline = performance.now() + 8000
        const hold = () => {
          if (performance.now() < deadline) this.get('hold').onsuccess = hold
          else this.transaction.abort()
        }
        request.onsuccess = () => {
          hold()
          document.title = 'rotation held'
        }
      }
      return request
    }
    void window.galaxy.solve()
  })
  await expect(writer).toHaveTitle('rotation held')
  const first = await history(writer)
  expect(first).toHaveLength(1)
  await writer.close()
  const fresh = await context.newPage()
  await install(fresh)
  // Inspect the persisted row before the repository has a chance to repair it.
  const interrupted = await fresh.evaluate(() => new Promise<unknown>((resolve, reject) => {
    const db = indexedDB.open('daily-puzzles.galaxies')
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const rows = db.result.transaction('attempts').objectStore('attempts').getAll()
      rows.onsuccess = () => { resolve(rows.result[0]); db.result.close() }
      rows.onerror = () => reject(rows.error)
    }
  }))
  expect(interrupted).toMatchObject({ generation, progress: { walls: ['4:5'] } })
  await fresh.evaluate(() => window.openGalaxy())
  const ended = await read(fresh)
  expect(ended?.generation).not.toBe(generation)
  expect(ended?.progress).toBeNull()
  expect(await history(fresh)).toEqual(first)
  expect(await fresh.evaluate(async key => JSON.parse(await window.galaxy.backup()).keys[key], PROGRESS_KEY)).toBeUndefined()
})

test('missing Web Locks disables history mutation, preserving playable progress and export', async ({ page }) => {
  await open(page)
  await page.evaluate(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await page.evaluate(() => window.galaxy.edit('4:5').committed)
  const prior = await read(page)
  await expect(page.evaluate(() => window.galaxy.solve())).rejects.toThrow(/requires Web Locks/)
  await expect(page.evaluate(() => window.galaxy.restore('[]'))).rejects.toThrow(/requires Web Locks/)
  expect(await read(page)).toEqual(prior)
  expect(await history(page)).toEqual([])
  const backup = await page.evaluate(async () => JSON.parse(await window.galaxy.backup()).keys)
  expect(JSON.parse(backup[PROGRESS_KEY])).toEqual(prior?.progress)
})

test('failed intent and missing first-write evidence preserve progress, denied replay rewrite keeps first solve', async ({ page }) => {
  await open(page)
  await page.evaluate(() => window.galaxy.edit('0:1').committed)
  const before = await read(page)
  const attempt = (failure: 'intent' | 'silent' | 'denied') => page.evaluate(async failure => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (failure === 'intent' && key.startsWith('galaxy-local/finish/')) throw Error('No intent storage')
      if (key === 'daily-puzzles:stats') {
        if (failure === 'silent') return
        if (failure === 'denied') throw Error('No history storage')
      }
      original.call(this, key, value)
    }
    try { return await window.galaxy.solve() }
    finally { Storage.prototype.setItem = original }
  }, failure)
  await expect(attempt('intent')).rejects.toThrow(/No intent storage/)
  expect(await attempt('silent')).toMatchObject({ status: 'unsaved', history: { persisted: false } })
  expect(await read(page)).toEqual(before)
  expect(await history(page)).toEqual([])
  await page.evaluate(() => window.galaxy.solve())
  const first = await history(page)
  await page.evaluate(() => window.openGalaxy())
  await page.evaluate(() => window.galaxy.edit('4:5').committed)
  expect(await attempt('denied')).toMatchObject({ status: 'saved', history: { persisted: true, firstSolve: first[0] } })
  expect(await history(page)).toEqual(first)
  expect((await read(page))?.progress).toBeNull()
})

test('an import overtakes interrupted rotation and late cleanup cannot retire the restored attempt', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await open(a)
  await open(b)
  await a.evaluate(() => window.galaxy.edit('0:1').committed)
  const file = await a.evaluate(() => window.galaxy.backup())
  await abortNext(a, 'put')
  const solve = await a.evaluateHandle(() => window.galaxy.solve())
  expect(await solve.evaluate(result => result.status)).toBe('cleanup-pending')
  expect(await b.evaluate(raw => window.galaxy.restore(raw), file)).toMatchObject({ restored: 1, persisted: true })
  const imported = await read(b)
  expect(imported?.progress?.walls).toEqual(['0:1'])
  expect(await solve.evaluate(value => value.status === 'cleanup-pending' ? value.cleanup() : 'unexpected')).toBe('superseded')
  expect(await a.evaluate(() => window.galaxy.edit('4:5', 9999, 8).committed)).toBe('superseded')
  expect(await read(a)).toEqual(imported)
  const keys = await b.evaluate(async () => JSON.parse(await window.galaxy.backup()).keys)
  expect(JSON.parse(keys[PROGRESS_KEY])).toEqual(imported?.progress)
  expect(JSON.parse(keys['daily-puzzles:stats'])).toHaveLength(1)
})

test('termination before history keeps the whole edit chain and stopped clock without inventing a solve', async ({ context }) => {
  const writer = await context.newPage(), reader = await context.newPage()
  await open(writer)
  await open(reader)
  const release = await holdAttempts(reader)
  let revision: string
  try {
    revision = await writer.evaluate(() => {
      const { edit, repository, visit, solve } = window.galaxy
      void edit('0:1', 400, 2).committed
      const last = edit('4:5', 500, 1)
      void last.committed
      void repository.flush(visit, last.revision, { elapsedMs: 2000, attemptElapsedMs: 600 }, 1)
      void solve()
      return last.revision
    })
    expect(await reader.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('galaxy-local/command/')))).toHaveLength(3)
    await writer.close()
  } finally {
    expect(await release.evaluate(resume => resume())).toBe(true)
  }
  const row = await read(reader)
  expect(row?.progress).toMatchObject({
    walls: ['4:5'], notes: { edges: ['5:6'] }, elapsedMs: 2000, hints: 2, attemptElapsedMs: 600, revision,
  })
  expect(await history(reader)).toEqual([])
  expect(await reader.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('galaxy-local/')))).toBe(false)
  const backup = await reader.evaluate(async () => JSON.parse(await window.galaxy.backup()).keys)
  expect(JSON.parse(backup[PROGRESS_KEY])).toEqual(row?.progress)
})

test('a full visit queue rejects further edits while preserving admitted commands and sequence', async ({ context }) => {
  const writer = await context.newPage(), reader = await context.newPage()
  await open(writer)
  await open(reader)
  const release = await holdAttempts(reader)
  try {
    await writer.evaluate(() => {
      const { repository, visit } = window.galaxy
      for (let elapsedMs = 1; elapsedMs <= 64; elapsedMs++) void repository.flush(visit, null, { elapsedMs }, 0)
    })
    await expect(writer.evaluate(() => window.galaxy.edit('0:1').committed)).rejects.toThrow(/queue full/)
  } finally {
    expect(await release.evaluate(resume => resume())).toBe(true)
  }
  expect((await read(reader))?.progress).toMatchObject({ elapsedMs: 64, walls: [] })
  expect(await writer.evaluate(() => window.galaxy.edit('4:5').committed)).toBe('committed')
  expect((await read(reader))?.progress?.walls).toEqual(['4:5'])
})

test('blocked IndexedDB leaves an unclaimed legacy save intact', async ({ page }) => {
  await install(page)
  const raw = await page.evaluate(key => {
    const raw = JSON.stringify(window.legacy)
    localStorage.setItem(key, raw)
    Object.defineProperty(window, 'indexedDB', { get() { throw Error('Database blocked') } })
    return raw
  }, PROGRESS_KEY)
  await expect(page.evaluate(() => window.openGalaxy())).rejects.toThrow(/Database blocked/)
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([PROGRESS_KEY])
  expect(await page.evaluate(key => localStorage.getItem(key), PROGRESS_KEY)).toBe(raw)
  await open(page)
  expect((await read(page))?.progress?.walls).toEqual(['0:1'])
})
