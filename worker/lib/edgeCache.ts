/**
 * Caches public, non-personal JSON (Open Library search results, bestseller
 * lists) in Cloudflare's edge cache. Never use it for anything user-specific.
 */
export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const cache = (caches as unknown as { default: Cache }).default
  const request = new Request(`https://folio-cache.internal/${key}`)
  const hit = await cache.match(request)
  if (hit) return (await hit.json()) as T
  const value = await load()
  await cache.put(request, Response.json(value, { headers: { 'Cache-Control': `public, max-age=${ttlSeconds}` } }))
  return value
}
