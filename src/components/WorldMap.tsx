import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { geoEqualEarth, geoPath, type GeoPermissibleObjects } from 'd3-geo'
import { feature } from 'topojson-client'
import type { FeatureCollection, Geometry } from 'geojson'
import type { GeometryCollection, Topology } from 'topojson-specification'
import atlas from 'world-atlas/countries-110m.json'
import { BINS, fillFor } from '../lib/mapScale'
import { DUR, reducedMotion } from '../lib/motion'

const WIDTH = 960
const ANTARCTICA = '010'

interface Country {
  id: string
  name: string
  d: string
}

// The atlas is the same for everyone: project it once.
let projected: { countries: Country[]; height: number; europe: string } | null = null
function project() {
  if (projected) return projected
  const topology = atlas as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>
  const all = feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>
  const land: FeatureCollection<Geometry, { name: string }> = { ...all, features: all.features.filter((f) => f.id !== ANTARCTICA) }
  const projection = geoEqualEarth().fitWidth(WIDTH, land as GeoPermissibleObjects)
  const path = geoPath(projection)
  const [[, y0], [, y1]] = path.bounds(land as GeoPermissibleObjects)
  projection.translate([projection.translate()[0], projection.translate()[1] - y0])
  const countries = land.features
    .filter((f) => f.id !== undefined)
    .map((f) => ({ id: String(f.id), name: f.properties.name, d: path(f as GeoPermissibleObjects) ?? '' }))
  // Europe's small countries need a closer look on a phone.
  const box: [number, number][] = []
  for (let lon = -11; lon <= 34; lon += 1) box.push([lon, 35], [lon, 62])
  const pts = box.map((p) => projection(p)!).filter(Boolean)
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const europe = `${Math.min(...xs)} ${Math.min(...ys)} ${Math.max(...xs) - Math.min(...xs)} ${Math.max(...ys) - Math.min(...ys)}`
  projected = { countries, height: Math.ceil(y1 - y0), europe }
  return projected
}

export interface MapCountry {
  code: string
  name: string
  count: number
}

/**
 * A choropleth of where the books' authors come from. Hover (with a mouse) for a
 * tooltip; tap a country to select it.
 */
export function WorldMap({
  data,
  selected,
  onSelect,
  zoom,
  label,
}: {
  data: MapCountry[]
  selected: string | null
  onSelect: (code: string | null) => void
  zoom: 'world' | 'europe'
  label: string
}) {
  const { countries, height, europe } = useMemo(() => project(), [])
  const byCode = useMemo(() => new Map(data.map((c) => [c.code, c])), [data])
  const box = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<{ x: number; y: number; name: string; count: number } | null>(null)
  const chosen = selected ? countries.find((c) => c.id === selected) : undefined
  const svg = useRef<SVGSVGElement>(null)
  const viewBox = zoom === 'europe' ? europe : `0 0 ${WIDTH} ${height}`
  useGlide(svg, viewBox)

  const showTip = (e: React.PointerEvent, c: Country) => {
    if (e.pointerType !== 'mouse' || !box.current) return
    const r = box.current.getBoundingClientRect()
    const known = byCode.get(c.id)
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, name: known?.name ?? c.name, count: known?.count ?? 0 })
  }

  return (
    <div ref={box} className="anim-fade relative [animation-duration:var(--dur-long)]" onPointerLeave={() => setTip(null)}>
      <svg
        ref={svg}
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="block h-auto w-full"
        style={{ aspectRatio: `${WIDTH} / ${height}` }}
        role="img"
        aria-label={label}
        onClick={(e) => e.target === e.currentTarget && onSelect(null)}
      >
        {countries.map((c) => {
          const count = byCode.get(c.id)?.count ?? 0
          return (
            <path
              key={c.id}
              d={c.d}
              fill={fillFor(count)}
              stroke="var(--paper)"
              strokeWidth={0.6}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              className="cursor-pointer transition-[fill] duration-300"
              onPointerMove={(e) => showTip(e, c)}
              onClick={() => onSelect(selected === c.id ? null : c.id)}
            />
          )
        })}
        {chosen && <path key={chosen.id} className="anim-fade" d={chosen.d} fill="none" stroke="var(--ink)" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" pointerEvents="none" />}
      </svg>
      {tip && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-lg bg-ink px-2.5 py-1.5 text-[13px] whitespace-nowrap text-paper shadow-float"
          style={{ left: tip.x, top: tip.y }}
          role="status"
        >
          <span className="font-semibold">{tip.name}</span>
          <span className="opacity-75"> · {tip.count === 0 ? 'no books yet' : tip.count === 1 ? '1 book' : `${tip.count} books`}</span>
        </div>
      )}
    </div>
  )
}

/**
 * Moves the map's viewBox to a new one over a moment (zooming to Europe and back), rather
 * than jumping. It writes the attribute straight to the svg, so the countries aren't redrawn
 * every frame; React has already set the target, and this starts it from where it was.
 */
function useGlide(svg: React.RefObject<SVGSVGElement | null>, target: string) {
  const from = useRef(target)
  useLayoutEffect(() => {
    const el = svg.current
    const a = from.current.split(' ').map(Number)
    const b = target.split(' ').map(Number)
    if (!el || from.current === target || reducedMotion()) {
      from.current = target
      return
    }
    const start = performance.now()
    let raf = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / DUR.long)
      const e = 1 - Math.pow(1 - t, 3)
      // Remembered as it goes, so a tap mid-glide turns round from where it is.
      from.current = a.map((v, i) => v + (b[i]! - v) * e).join(' ')
      el.setAttribute('viewBox', from.current)
      if (t < 1) raf = requestAnimationFrame(step)
    }
    el.setAttribute('viewBox', from.current)
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [svg, target])
}

/** The key: one swatch per bin, plus "none yet". */
export function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-ink-muted" aria-label="Books per country">
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded-[3px] ring-1 ring-line" style={{ background: 'var(--map-empty)' }} />
        None
      </span>
      {BINS.map((b, i) => (
        <span key={b.label} className="flex items-center gap-1.5">
          <span className="size-3 rounded-[3px]" style={{ background: `var(--map-${i + 1})` }} />
          {b.label}
        </span>
      ))}
    </div>
  )
}
