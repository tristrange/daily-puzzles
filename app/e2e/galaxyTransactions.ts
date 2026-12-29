import type { Page } from '@playwright/test'
import { DAILY_ID } from './galaxyDaily'
import type { GalaxySave } from '../src/lib/galaxySnapshot'

// Hold a real conflicting transaction on another connection until the writer
// document is gone. Never rely on a timeout to establish transaction order.
export async function holdAttempts(page: Page) {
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

export function currentRow(page: Page, id = DAILY_ID) {
  return page.evaluate(id => new Promise<{ generation: string; progress: GalaxySave | null }>((resolve, reject) => {
    const db = indexedDB.open('daily-puzzles.galaxies')
    db.onupgradeneeded = () => db.transaction!.abort()
    db.onerror = () => reject(Error('Missing Galaxies database'))
    db.onsuccess = () => {
      const row = db.result.transaction('attempts').objectStore('attempts').get(id)
      row.onsuccess = () => row.result ? resolve(row.result) : reject(Error('Missing Galaxies row'))
      row.onerror = () => reject(row.error)
      db.result.close()
    }
  }), id)
}

// A successful put is still uncommitted. Keep the transaction alive until
// Playwright closes the document, then inspect the database before recovery.
export async function holdRotation(writer: Page) {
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
  })
}
