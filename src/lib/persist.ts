import { openDB } from 'idb'
import type { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'

type Storage = NonNullable<Parameters<typeof createAsyncStoragePersister>[0]['storage']>

/**
 * IndexedDB storage for the offline copy of what you've looked at: your library,
 * book details, Up Next and wishlist. One entry per signed-in user; wiped on sign-out
 * (see clearOfflineData) so the next person to use the phone can't read it.
 */
const dbPromise = typeof indexedDB === 'undefined' ? null : openDB('folio', 1, { upgrade: (db) => db.createObjectStore('kv') })

export const idbStorage: Storage = {
  getItem: async (key) => ((await (await dbPromise)?.get('kv', key)) as string | undefined) ?? null,
  setItem: async (key, value) => {
    await (await dbPromise)?.put('kv', value, key)
  },
  removeItem: async (key) => {
    await (await dbPromise)?.delete('kv', key)
  },
}

export const cacheKeyFor = (userId: string) => `query-cache:${userId}`

export async function clearOfflineData(): Promise<void> {
  const db = await dbPromise
  await db?.clear('kv')
}
