import React from 'react'

/**
 * Marque SKJ : hexagone fin avec noyau plein. Monochrome, elle hérite de la
 * couleur du texte (currentColor).
 */
export default function BrandMark({ size = 18, className = '', ...props }) {
  return (
    <svg
      className={`brand-mark ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M12 2.2l8.4 4.9v9.8L12 21.8l-8.4-4.9V7.1z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M12 7.2l4.5 2.6v4.4L12 16.8l-4.5-2.6V9.8z" fill="currentColor" />
    </svg>
  )
}
