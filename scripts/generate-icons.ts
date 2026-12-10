/**
 * Generates the app icons and iOS launch screens from the SVG below.
 *   npm run gen:icons
 * The PNGs are committed; run this only after changing the design.
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const GREEN = '#2E5141'
const CREAM = '#F3EBDA'
const BRASS = '#C0924A'
const PAPER = '#F6F2EA'

/** Three cloth spines, one leaning, on a shelf. `pad` shrinks the mark for maskable icons. */
function mark(size: number, pad = 0): string {
  const s = (size - pad * 2) / 64
  const t = (x: number) => pad + x * s
  return `
    <rect x="${t(15)}" y="${t(17)}" width="${8 * s}" height="${31 * s}" rx="${1.6 * s}" fill="${CREAM}"/>
    <rect x="${t(25.5)}" y="${t(13)}" width="${8 * s}" height="${35 * s}" rx="${1.6 * s}" fill="${CREAM}" opacity="0.82"/>
    <rect x="${t(40.5)}" y="${t(18)}" width="${8 * s}" height="${30 * s}" rx="${1.6 * s}" fill="${BRASS}" transform="rotate(-12 ${t(40.5)} ${t(48)})"/>
    <rect x="${t(12)}" y="${t(48)}" width="${40 * s}" height="${2.6 * s}" rx="${1.3 * s}" fill="${CREAM}" opacity="0.55"/>`
}

function icon(size: number, { rounded = false, pad = 0 } = {}): string {
  const r = rounded ? size * 0.225 : 0
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" rx="${r}" fill="${GREEN}"/>${mark(size, pad)}</svg>`
}

function splash(width: number, height: number): string {
  const size = Math.round(Math.min(width, height) * 0.26)
  const x = (width - size) / 2
  const y = (height - size) / 2 - height * 0.04
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="${PAPER}"/>
    <g transform="translate(${x} ${y})"><rect width="${size}" height="${size}" rx="${size * 0.225}" fill="${GREEN}"/>${mark(size)}</g></svg>`
}

function png(svg: string, path: string) {
  writeFileSync(path, new Resvg(svg).render().asPng())
  console.log('wrote', path)
}

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/favicon.svg', icon(64, { rounded: true }))
png(icon(180), 'public/icons/apple-touch-icon.png') // iOS rounds the corners itself
png(icon(192, { rounded: true }), 'public/icons/icon-192.png')
png(icon(512, { rounded: true }), 'public/icons/icon-512.png')
png(icon(512, { pad: 72 }), 'public/icons/icon-512-maskable.png') // safe zone for Android masks

// Must match the <link rel="apple-touch-startup-image"> tags in index.html.
const SPLASH_SIZES: [number, number][] = [
  [750, 1334], [1242, 2208], [1125, 2436], [828, 1792], [1242, 2688], [1170, 2532],
  [1179, 2556], [1284, 2778], [1290, 2796], [1206, 2622], [1320, 2868],
]
for (const [w, h] of SPLASH_SIZES) png(splash(w, h), `public/icons/splash-${w}x${h}.png`)
