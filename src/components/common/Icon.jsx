import React from 'react'

/**
 * Jeu d'icônes vectorielles monochromes (grille 16×16, trait 1.5).
 * Elles héritent de la couleur du texte (currentColor) et sont rendues de
 * façon identique sur tous les systèmes, contrairement aux emojis.
 */
const ICONS = {
  // ─── Navigation / activités ────────────────────────────────────────
  files: (
    <>
      <rect x="2" y="2" width="8.4" height="10.6" rx="1.2" />
      <path d="M5.8 14.6h6.6a1.6 1.6 0 0 0 1.6-1.6V5.4" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.6" />
      <path d="M10.5 10.5L14 14" />
    </>
  ),
  gitBranch: (
    <>
      <circle cx="4.5" cy="3" r="1.5" />
      <circle cx="4.5" cy="13" r="1.5" />
      <circle cx="11.5" cy="5" r="1.5" />
      <path d="M4.5 4.5v7" />
      <path d="M11.5 6.5c0 2.8-2.5 3.5-7 3.5" />
    </>
  ),
  bug: (
    <>
      <rect x="5" y="5.6" width="6" height="7.4" rx="3" />
      <path d="M6.3 5.6V4.6a1.7 1.7 0 0 1 3.4 0v1" />
      <path d="M5 8.2H2.5M11 8.2h2.5M5.2 10.9l-2.4 1.4M10.8 10.9l2.4 1.4M5.8 6.3L4.1 4.7M10.2 6.3l1.7-1.6" />
    </>
  ),
  extensions: (
    <>
      <rect x="2" y="2" width="4.6" height="4.6" rx="1" />
      <rect x="9.4" y="2" width="4.6" height="4.6" rx="1" />
      <rect x="2" y="9.4" width="4.6" height="4.6" rx="1" />
      <path d="M11.7 9.3v5.4M9 12h5.4" />
    </>
  ),
  sparkle: (
    <path d="M8 1.4l1.55 5.05L14.6 8l-5.05 1.55L8 14.6l-1.55-5.05L1.4 8l5.05-1.55z" />
  ),
  settings: (
    <>
      <circle cx="8" cy="8" r="2.1" />
      <path d="M8 1.6v1.9M8 12.5v1.9M1.6 8h1.9M12.5 8h1.9M3.47 3.47l1.35 1.35M11.18 11.18l1.35 1.35M12.53 3.47l-1.35 1.35M4.82 11.18l-1.35 1.35" />
    </>
  ),

  // ─── Explorateur / fichiers ────────────────────────────────────────
  folder: (
    <path d="M1.5 4L2.8 2.8h3.4l1.4 1.4h5.1L14.5 5.5v7L13.2 13.7H2.8L1.5 12.4z" />
  ),
  folderOpen: (
    <>
      <path d="M1.5 12.6V4L2.8 2.8h3.4l1.4 1.4h4.6L13.5 5.5v1.3" />
      <path d="M1.6 12.6l1.9-5.3h10.9l-1.9 5.3z" />
    </>
  ),
  folderPlus: (
    <>
      <path d="M8 6.6v4.8M5.6 9h4.8" />
      <path d="M1.5 4L2.8 2.8h3.4l1.4 1.4h5.1L14.5 5.5v7L13.2 13.7H2.8L1.5 12.4z" />
    </>
  ),
  file: (
    <>
      <path d="M9 1.6H4.3L2.8 3.1v9.8l1.5 1.5h7.4l1.5-1.5V5z" />
      <path d="M9 1.6V5h4.2" />
    </>
  ),
  filePlus: (
    <>
      <path d="M8.8 1.6H4.3L2.8 3.1v9.8l1.5 1.5h4.2" />
      <path d="M8.8 1.6v3.4h3.4" />
      <path d="M8.8 1.6l3.4 3.4v2.4" />
      <path d="M11.9 9.5v5.2M9.3 12.1h5.2" />
    </>
  ),
  image: (
    <>
      <rect x="2" y="2.6" width="12" height="10.8" rx="1.4" />
      <circle cx="5.6" cy="6.1" r="1.1" />
      <path d="M2.3 11.3l3.3-3 2.6 2.4 2-1.8 3.5 3.2" />
    </>
  ),
  lock: (
    <>
      <rect x="3.4" y="7" width="9.2" height="6.8" rx="1.3" />
      <path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" />
    </>
  ),
  chevronRight: <path d="M6 3.2L10.8 8 6 12.8" />,
  chevronDown: <path d="M3.2 6L8 10.8 12.8 6" />,
  chevronUp: <path d="M3.2 10L8 5.2 12.8 10" />,

  // ─── Actions ───────────────────────────────────────────────────────
  plus: <path d="M8 2.8v10.4M2.8 8h10.4" />,
  minus: <path d="M2.8 8h10.4" />,
  close: <path d="M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8" />,
  check: <path d="M3 8.4l3.3 3.1L13 4.6" />,
  refresh: (
    <>
      <path d="M13.4 8a5.4 5.4 0 1 1-1.58-3.82" />
      <path d="M13.4 1.8v3.4H10" />
    </>
  ),
  edit: (
    <>
      <path d="M9.8 2.8l3.4 3.4-7.4 7.4H2.4V10.2z" />
      <path d="M8.4 4.2l3.4 3.4" />
    </>
  ),
  trash: (
    <>
      <path d="M2.5 4.3h11M6 4.3V2.8h4v1.5" />
      <path d="M3.8 4.3l.7 8.5 1.1 1.3h4.8l1.1-1.3.7-8.5M6.6 6.8v4.5M9.4 6.8v4.5" />
    </>
  ),
  copy: (
    <>
      <rect x="5.3" y="5.3" width="8.2" height="8.2" rx="1.2" />
      <path d="M3.2 10.7l-1.5-1.5V3.2L3.2 1.7h6L10.7 3.2" />
    </>
  ),
  openExternal: (
    <>
      <path d="M7.5 3.2H3.4L2.2 4.4v8.2l1.2 1.2h8.2l1.2-1.2V9.5" />
      <path d="M9.2 2.2h4.6v4.6" />
      <path d="M13.8 2.2L7.6 8.4" />
    </>
  ),
  download: (
    <>
      <path d="M8 2.2v8" />
      <path d="M4.8 7L8 10.2 11.2 7" />
      <path d="M2.6 10.8v1.8l1.2 1.2h8.4l1.2-1.2v-1.8" />
    </>
  ),
  arrowUp: (
    <>
      <path d="M8 13V3" />
      <path d="M4.2 6.8L8 3l3.8 3.8" />
    </>
  ),
  arrowDown: (
    <>
      <path d="M8 3v10" />
      <path d="M4.2 9.2L8 13l3.8-3.8" />
    </>
  ),
  star: <path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" />,
  diff: (
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M8 2.5v11" />
    </>
  ),
  package: (
    <>
      <path d="M8 1.6l5.6 3v6.8L8 14.4l-5.6-3V4.6z" />
      <path d="M2.6 4.8L8 7.8l5.4-3M8 7.8v6.4" />
    </>
  ),

  // ─── Terminal / problèmes ──────────────────────────────────────────
  terminal: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
      <path d="M4.3 6l2.4 2-2.4 2M8.4 10.2h3.2" />
    </>
  ),
  split: (
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M8 2.5v11" />
    </>
  ),
  history: (
    <>
      <path d="M2.5 8a5.5 5.5 0 1 0 1.7-4" />
      <path d="M2.5 2.5V5h2.6" />
      <path d="M8 5v3.2l2.3 1.4" />
    </>
  ),
  eye: (
    <>
      <path d="M1.5 8s2.3-4.2 6.5-4.2S14.5 8 14.5 8s-2.3 4.2-6.5 4.2S1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  chat: (
    <path d="M2 3.4h12v7.2H8.4L4.9 13.2v-2.6H2z" />
  ),
  send: (
    <>
      <path d="M14.2 1.8L1.8 6.5l4.7 2.1 2 4.7z" />
      <path d="M6.5 8.6l7.7-6.8" />
    </>
  ),
  trash2: (
    <>
      <path d="M2.5 4.3h11M6 4.3V2.8h4v1.5" />
      <path d="M3.8 4.3l.7 8.5 1.1 1.3h4.8l1.1-1.3.7-8.5" />
    </>
  ),
  tag: (
    <>
      <path d="M2 2.5h5.2l6.8 6.8-5.2 5.2L2 7.7z" />
      <circle cx="5" cy="5.5" r=".8" fill="currentColor" stroke="none" />
    </>
  ),
  stash: (
    <>
      <path d="M2 5.5h12v7.5l-1.2 1.2H3.2L2 13z" />
      <path d="M2 5.5L3.5 2.8h9L14 5.5M5 8.5h6" />
    </>
  ),
  github: (
    <path d="M8 1.4a6.6 6.6 0 0 0-2.1 12.9c.33.06.45-.14.45-.32v-1.2c-1.83.4-2.22-.8-2.22-.8-.3-.76-.73-.96-.73-.96-.6-.41.05-.4.05-.4.66.05 1 .68 1 .68.58 1 1.53.7 1.9.54.06-.42.23-.7.42-.86-1.46-.17-3-.73-3-3.25 0-.72.26-1.3.68-1.76-.07-.17-.3-.84.06-1.75 0 0 .55-.18 1.8.67a6.2 6.2 0 0 1 3.28 0c1.25-.85 1.8-.67 1.8-.67.36.91.13 1.58.06 1.75.42.46.68 1.04.68 1.76 0 2.53-1.55 3.08-3.02 3.24.24.2.45.6.45 1.22v1.82c0 .18.12.38.46.32A6.6 6.6 0 0 0 8 1.4z" />
  ),
  list: (
    <>
      <path d="M5.5 4h8M5.5 8h8M5.5 12h8" />
      <circle cx="2.6" cy="4" r=".7" fill="currentColor" stroke="none" />
      <circle cx="2.6" cy="8" r=".7" fill="currentColor" stroke="none" />
      <circle cx="2.6" cy="12" r=".7" fill="currentColor" stroke="none" />
    </>
  ),
  warning: (
    <>
      <path d="M8 2.2l6.3 11.1H1.7z" />
      <path d="M8 6.4v3.4" />
      <circle cx="8" cy="11.6" r=".55" fill="currentColor" stroke="none" />
    </>
  ),
  error: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M5.9 5.9l4.2 4.2M10.1 5.9l-4.2 4.2" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 7.3v3.5" />
      <circle cx="8" cy="4.9" r=".55" fill="currentColor" stroke="none" />
    </>
  ),
  hint: (
    <>
      <path d="M5.6 10.4a4.4 4.4 0 1 1 4.8 0v1.2H5.6z" />
      <path d="M6.4 13.6h3.2" />
    </>
  ),

  // ─── Débogage ──────────────────────────────────────────────────────
  play: <path d="M4.8 2.6l8.2 5.4-8.2 5.4z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="4" y="2.8" width="2.8" height="10.4" rx=".6" fill="currentColor" stroke="none" />
      <rect x="9.2" y="2.8" width="2.8" height="10.4" rx=".6" fill="currentColor" stroke="none" />
    </>
  ),
  stop: <rect x="3.5" y="3.5" width="9" height="9" rx="1.2" fill="currentColor" stroke="none" />,
  stepOver: (
    <>
      <path d="M2.8 11.2a5.4 5.4 0 0 1 9.6-3" />
      <path d="M12.6 5.2v3.2h-3.2" />
      <circle cx="8" cy="12.2" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  stepInto: (
    <>
      <path d="M8 2v6.8" />
      <path d="M5 6l3 3 3-3" />
      <circle cx="8" cy="12.8" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  stepOut: (
    <>
      <path d="M8 8.8V2" />
      <path d="M5 4.8l3-3 3 3" />
      <circle cx="8" cy="12.6" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),

  // ─── Collaboration / divers ────────────────────────────────────────
  phone: (
    <path d="M5.6 2.2l1.6 2.6-1.3 1.5a9.5 9.5 0 0 0 4.2 4.2l1.5-1.3 2.6 1.6-.3 1.8-1.3.7A11.8 11.8 0 0 1 1.5 4.3l.7-1.3 1.8-.3z" />
  ),
  mic: (
    <>
      <rect x="6" y="1.8" width="4" height="7" rx="2" />
      <path d="M3.6 7.6a4.4 4.4 0 0 0 8.8 0M8 12v2.2M5.5 14.2h5" />
    </>
  ),
  micOff: (
    <>
      <rect x="6" y="1.8" width="4" height="7" rx="2" />
      <path d="M3.6 7.6a4.4 4.4 0 0 0 8.8 0M8 12v2.2M5.5 14.2h5M2.5 2.5l11 11" />
    </>
  ),
}

export default function Icon({ name, size = 16, strokeWidth = 1.5, className = '', ...props }) {
  const content = ICONS[name]
  if (!content) return null
  return (
    <svg
      className={`ui-icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {content}
    </svg>
  )
}
