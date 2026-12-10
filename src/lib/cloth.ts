// Bookcloth colours for covers we don't have: muted, warm, and pleasant in a grid.
export const CLOTH = [
  ['#2F4A3A', '#E9DFC8'],
  ['#6B2E2A', '#F1E3D0'],
  ['#28374F', '#E6DECB'],
  ['#5A4A2C', '#F3E8CF'],
  ['#3D3550', '#EADFD0'],
  ['#7A5634', '#F6EBD9'],
  ['#2B4F52', '#E7E0CC'],
  ['#4A2F3C', '#F0E2D6'],
]

export function hash(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
  return Math.abs(h)
}
