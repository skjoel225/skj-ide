import React from 'react'
import Icon from './Icon'

/**
 * Icônes de fichiers façon éditeur de code : badge compact à code de type
 * (JS, TS, PY, {}) avec une couleur discrète et cohérente par langage, ou
 * pictogramme monochrome pour les dossiers et fichiers binaires.
 */
const FILE_TYPES = {
  js: { label: 'JS', color: '#d2b04c' },
  mjs: { label: 'JS', color: '#d2b04c' },
  cjs: { label: 'JS', color: '#d2b04c' },
  jsx: { label: 'JS', color: '#d2b04c' },
  ts: { label: 'TS', color: '#5b9bd5' },
  mts: { label: 'TS', color: '#5b9bd5' },
  cts: { label: 'TS', color: '#5b9bd5' },
  tsx: { label: 'TS', color: '#5b9bd5' },
  json: { label: '{}', color: '#d2b04c' },
  jsonc: { label: '{}', color: '#d2b04c' },
  html: { label: '<>', color: '#d0785f' },
  htm: { label: '<>', color: '#d0785f' },
  xml: { label: '<>', color: '#d0785f' },
  svg: { label: '<>', color: '#d0785f' },
  vue: { label: 'VU', color: '#63a97a' },
  svelte: { label: 'SV', color: '#d0785f' },
  css: { label: '#', color: '#5b9bd5' },
  scss: { label: '#', color: '#bf7bb3' },
  sass: { label: '#', color: '#bf7bb3' },
  less: { label: '#', color: '#5b9bd5' },
  md: { label: 'MD', color: '#7f9cc9' },
  mdx: { label: 'MD', color: '#7f9cc9' },
  txt: { label: 'TX', color: '#8b98a9' },
  py: { label: 'PY', color: '#6fa36b' },
  pyw: { label: 'PY', color: '#6fa36b' },
  rb: { label: 'RB', color: '#c96b74' },
  php: { label: 'PH', color: '#8d8fd6' },
  go: { label: 'GO', color: '#5aa9c4' },
  rs: { label: 'RS', color: '#cf8a5f' },
  java: { label: 'JV', color: '#d1836a' },
  kt: { label: 'KT', color: '#9a7dd6' },
  cs: { label: 'C#', color: '#8f9bd6' },
  c: { label: 'C', color: '#7f9fcc' },
  h: { label: 'C', color: '#7f9fcc' },
  cpp: { label: 'C+', color: '#7f9fcc' },
  cc: { label: 'C+', color: '#7f9fcc' },
  hpp: { label: 'C+', color: '#7f9fcc' },
  sh: { label: '>_', color: '#93a1b3' },
  bash: { label: '>_', color: '#93a1b3' },
  zsh: { label: '>_', color: '#93a1b3' },
  ps1: { label: 'PS', color: '#6fa3d6' },
  psm1: { label: 'PS', color: '#6fa3d6' },
  bat: { label: 'BA', color: '#93a1b3' },
  cmd: { label: 'BA', color: '#93a1b3' },
  sql: { label: 'DB', color: '#6fb0cc' },
  yml: { label: 'YM', color: '#b48ead' },
  yaml: { label: 'YM', color: '#b48ead' },
  toml: { label: 'TM', color: '#b48ead' },
  ini: { label: 'CF', color: '#93a1b3' },
  env: { label: 'EN', color: '#d2b04c' },
  pdf: { label: 'PD', color: '#d0785f' },
  zip: { label: 'ZP', color: '#c2a05c' },
  rar: { label: 'ZP', color: '#c2a05c' },
  '7z': { label: 'ZP', color: '#c2a05c' },
  tar: { label: 'ZP', color: '#c2a05c' },
  gz: { label: 'ZP', color: '#c2a05c' },
  dockerfile: { label: 'DK', color: '#5aa9c9' },
  gitignore: { label: 'GI', color: '#93a1b3' },
  gitattributes: { label: 'GI', color: '#93a1b3' },
  editorconfig: { label: 'EC', color: '#93a1b3' },
  eslintrc: { label: 'ES', color: '#9a7dd6' },
  babelrc: { label: 'BB', color: '#d2b04c' },
  lock: { label: 'LK', color: '#93a1b3' },
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'ico', 'webp', 'bmp', 'avif'])
const LOCK_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'composer.lock',
  'cargo.lock',
  'poetry.lock',
  '.gitignore',
  '.gitattributes',
  '.env',
  '.env.local',
  '.env.production',
])

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '')
  const value = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16)
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export default function FileTypeIcon({ name = '', isDir = false, isOpen = false, size = 15, className = '' }) {
  if (isDir) {
    return (
      <span className={`ft-icon ft-folder ${className}`.trim()} style={{ width: size, height: size }}>
        <Icon name={isOpen ? 'folderOpen' : 'folder'} size={size} strokeWidth={1.4} />
      </span>
    )
  }

  const lower = String(name).toLowerCase()
  if (LOCK_NAMES.has(lower)) {
    return (
      <span className={`ft-icon ft-glyph ${className}`.trim()} style={{ width: size, height: size }}>
        <Icon name="lock" size={13} strokeWidth={1.4} />
      </span>
    )
  }

  if (lower.startsWith('dockerfile')) {
    const t = FILE_TYPES.dockerfile
    return (
      <span
        className={`ft-icon ft-badge ${className}`.trim()}
        style={{ width: size, height: size, color: t.color, backgroundColor: hexToRgba(t.color, 0.15) }}
      >
        {t.label}
      </span>
    )
  }

  const ext = lower.includes('.') ? lower.split('.').pop() : lower

  if (IMAGE_EXTS.has(ext)) {
    return (
      <span className={`ft-icon ft-glyph ${className}`.trim()} style={{ width: size, height: size }}>
        <Icon name="image" size={14} strokeWidth={1.4} />
      </span>
    )
  }

  const type = FILE_TYPES[ext]
  if (!type) {
    return (
      <span className={`ft-icon ft-glyph ${className}`.trim()} style={{ width: size, height: size }}>
        <Icon name="file" size={14} strokeWidth={1.4} />
      </span>
    )
  }

  return (
    <span
      className={`ft-icon ft-badge ${className}`.trim()}
      style={{ width: size, height: size, color: type.color, backgroundColor: hexToRgba(type.color, 0.15) }}
    >
      {type.label}
    </span>
  )
}
