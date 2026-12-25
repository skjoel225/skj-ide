/**
 * imageUtils.js
 * Détection des fichiers image et types MIME associés (côté renderer).
 */

const IMAGE_MIME = {
  png: 'image/png',
  apng: 'image/apng',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
}

const IMAGE_FORMAT_LABELS = {
  png: 'PNG',
  apng: 'APNG',
  jpg: 'JPEG',
  jpeg: 'JPEG',
  jfif: 'JPEG',
  gif: 'GIF',
  webp: 'WebP',
  bmp: 'BMP',
  ico: 'ICO',
  svg: 'SVG',
  avif: 'AVIF',
  tif: 'TIFF',
  tiff: 'TIFF',
}

export function imageExtension(filePath) {
  const name = String(filePath || '').split(/[\\/]/).pop() || ''
  const idx = name.lastIndexOf('.')
  if (idx <= 0 || idx === name.length - 1) return ''
  return name.slice(idx + 1).toLowerCase()
}

export function imageMimeFor(filePath) {
  return IMAGE_MIME[imageExtension(filePath)] || ''
}

export function imageFormatLabel(filePath) {
  const ext = imageExtension(filePath)
  return IMAGE_FORMAT_LABELS[ext] || (ext ? ext.toUpperCase() : 'Image')
}

export function isImageFile(filePath) {
  return Boolean(imageMimeFor(filePath))
}
