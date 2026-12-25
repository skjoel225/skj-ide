import React, { useEffect, useRef, useState } from 'react'
import Icon from '../common/Icon'
import { basename } from '../../utils/pathUtils'
import { imageFormatLabel, imageMimeFor } from '../../utils/imageUtils'
import './ImagePreview.css'

function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} o`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} Ko`
  return `${(n / (1024 * 1024)).toFixed(1)} Mo`
}

const MIN_ZOOM = 0.05
const MAX_ZOOM = 8

export default function ImagePreview({ tab, remote = false }) {
  const [dimensions, setDimensions] = useState(null)
  const [zoomMode, setZoomMode] = useState('fit') // 'fit' ou facteur numérique
  const [error, setError] = useState(false)
  const stageRef = useRef(null)
  const imgRef = useRef(null)

  const filePath = tab?.path || ''
  const name = tab?.name || basename(filePath)
  const dataUrl = tab?.content || ''
  const format = imageFormatLabel(filePath)
  const mime = tab?.mime || imageMimeFor(filePath)
  const size = Number(tab?.size) || 0

  useEffect(() => {
    setDimensions(null)
    setError(false)
    setZoomMode('fit')
  }, [filePath])

  // Une data URL peut être chargée avant l'attachement de onLoad (cache
  // immédiat) : on récupère alors les dimensions directement depuis l'image.
  useEffect(() => {
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      setDimensions({ width: img.naturalWidth, height: img.naturalHeight })
    }
  }, [filePath, dataUrl])

  const fitScale = () => {
    const stage = stageRef.current
    if (!stage || !dimensions) return 1
    const availableW = Math.max(40, stage.clientWidth - 48)
    const availableH = Math.max(40, stage.clientHeight - 48)
    return Math.min(1, availableW / dimensions.width, availableH / dimensions.height)
  }

  const currentScale = () => (zoomMode === 'fit' ? fitScale() : zoomMode)

  const zoomBy = (factor) => {
    setZoomMode((prev) => {
      const base = typeof prev === 'number' ? prev : fitScale()
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, base * factor))
      return Math.round(next * 1000) / 1000
    })
  }

  const zoomPercent = typeof zoomMode === 'number' ? `${Math.round(zoomMode * 100)} %` : 'Auto'
  const isFit = zoomMode === 'fit'
  const zoomedStyle = !isFit && dimensions
    ? {
        width: `${Math.max(1, Math.round(dimensions.width * zoomMode))}px`,
        height: `${Math.max(1, Math.round(dimensions.height * zoomMode))}px`,
      }
    : undefined

  return (
    <div className="image-preview" data-image-preview={filePath}>
      <div className="image-preview-bar">
        <div className="image-preview-title">
          <span className="image-preview-badge">
            <Icon name="image" size={14} strokeWidth={1.5} />
          </span>
          <span className="image-preview-name" title={filePath}>{name}</span>
          <span className="image-preview-chip">{format}</span>
          <span className="image-preview-meta">
            {dimensions ? `${dimensions.width} × ${dimensions.height} px` : 'Chargement…'}
            {size > 0 ? ` · ${formatBytes(size)}` : ''}
          </span>
          {remote && <span className="image-preview-chip image-preview-remote">Hôte</span>}
        </div>
        <div className="image-preview-actions">
          <button
            type="button"
            className="image-preview-btn image-preview-icon-btn"
            onClick={() => zoomBy(1 / 1.25)}
            title="Zoom arrière"
            aria-label="Zoom arrière"
            disabled={!dimensions || error}
          >
            <Icon name="minus" size={13} strokeWidth={1.5} />
          </button>
          <span className="image-preview-zoom" title="Zoom actuel">{zoomPercent}</span>
          <button
            type="button"
            className="image-preview-btn image-preview-icon-btn"
            onClick={() => zoomBy(1.25)}
            title="Zoom avant"
            aria-label="Zoom avant"
            disabled={!dimensions || error}
          >
            <Icon name="plus" size={13} strokeWidth={1.5} />
          </button>
          <span className="image-preview-sep" />
          <button
            type="button"
            className={`image-preview-btn ${isFit ? 'active' : ''}`}
            onClick={() => setZoomMode('fit')}
            title="Ajuster l’image à la fenêtre"
            disabled={error}
          >
            Ajuster
          </button>
          <button
            type="button"
            className={`image-preview-btn ${zoomMode === 1 ? 'active' : ''}`}
            onClick={() => setZoomMode(1)}
            title="Afficher à la taille réelle (100 %)"
            disabled={!dimensions || error}
          >
            100 %
          </button>
          {!remote && (
            <>
              <span className="image-preview-sep" />
              <button
                type="button"
                className="image-preview-btn image-preview-icon-btn"
                onClick={() => window.electronAPI?.shell?.showItemInFolder?.(filePath)}
                title="Afficher dans l’Explorateur"
                aria-label="Afficher dans l’Explorateur"
              >
                <Icon name="openExternal" size={13} strokeWidth={1.5} />
              </button>
            </>
          )}
        </div>
      </div>

      <div
        ref={stageRef}
        className={`image-preview-stage ${isFit ? 'is-fit' : 'is-zoomed'}`}
      >
        {error || !dataUrl ? (
          <div className="image-preview-error">
            <div className="image-preview-error-icon">
              <Icon name="warning" size={26} strokeWidth={1.5} />
            </div>
            <div className="image-preview-error-title">Impossible d’afficher cette image</div>
            <div className="image-preview-error-sub">
              {!mime
                ? 'Ce format d’image n’est pas pris en charge.'
                : 'Le fichier est peut-être corrompu, vide ou trop volumineux.'}
            </div>
            <div className="image-preview-error-path">{filePath}</div>
          </div>
        ) : (
          <div className={`image-preview-frame ${isFit ? 'is-fit' : 'is-zoomed'}`}>
            <img
              ref={imgRef}
              key={filePath}
              src={dataUrl}
              alt={name}
              decoding="async"
              className="image-preview-img"
              style={zoomedStyle}
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget
                setDimensions({
                  width: img.naturalWidth || img.width || 1,
                  height: img.naturalHeight || img.height || 1,
                })
              }}
              onError={() => setError(true)}
              onDoubleClick={() => {
                if (!dimensions) return
                setZoomMode((prev) => (prev === 'fit' ? 1 : 'fit'))
              }}
            />
          </div>
        )}
      </div>

      <div className="image-preview-footer">
        <span className="image-preview-hint">
          Double-cliquez sur l’image pour basculer entre ajustement et taille réelle.
        </span>
        {mime && <span className="image-preview-mime">{mime}</span>}
      </div>
    </div>
  )
}
