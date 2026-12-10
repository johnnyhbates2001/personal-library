import { useEffect, useState } from 'react'
import { colourSourceUrl, dominantColour, spineColours } from './spine'

type Colours = { cloth: string; foil: string }

const STORE_KEY = 'folio-spine-colours'
const MAX_STORED = 1000

// Worked out once per cover and remembered on this phone. Covers can't be read
// (Google Books, or offline) just keep their bookcloth colour this session.
let cache: Map<string, Colours | null> | null = null
const pending = new Map<string, Promise<Colours | null>>()

function load(): Map<string, Colours | null> {
  if (cache) return cache
  try {
    cache = new Map(Object.entries(JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, Colours>))
  } catch {
    cache = new Map()
  }
  return cache
}

function save() {
  try {
    const entries = [...load()].filter((e): e is [string, Colours] => e[1] !== null).slice(-MAX_STORED)
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // Private browsing or full storage: work them out again next time.
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined

function measure(url: string): Promise<Colours | null> {
  const existing = pending.get(url)
  if (existing) return existing
  const job = new Promise<Colours | null>((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 16
        canvas.height = 24
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, 16, 24)
        const colour = dominantColour(ctx.getImageData(0, 0, 16, 24).data)
        resolve(colour ? spineColours(colour) : null)
      } catch {
        resolve(null) // the image couldn't be read (no CORS)
      }
    }
    img.onerror = () => resolve(null)
    // No placeholder for missing covers: a 404 instead.
    img.src = `${url}?default=false`
  }).then((colours) => {
    load().set(url, colours)
    pending.delete(url)
    if (colours) {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(save, 1000)
    }
    return colours
  })
  pending.set(url, job)
  return job
}

/** A spine colour taken from the book's cover, or null to use bookcloth. */
export function useSpineColour(coverUrl: string | null): Colours | null {
  const url = colourSourceUrl(coverUrl)
  const [colours, setColours] = useState<Colours | null>(() => (url ? (load().get(url) ?? null) : null))
  useEffect(() => {
    if (!url || load().has(url)) return
    let live = true
    void measure(url).then((c) => live && setColours(c))
    return () => {
      live = false
    }
  }, [url])
  return url ? (load().get(url) ?? colours) : null
}
