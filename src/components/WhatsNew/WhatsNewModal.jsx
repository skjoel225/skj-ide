import React from 'react'
import BrandMark from '../common/BrandMark'
import Icon from '../common/Icon'
import { APP_VERSION, WHATS_NEW } from '../../data/whatsNew'
import './WhatsNewModal.css'

export default function WhatsNewModal({ isOpen = true, onClose }) {
  if (!isOpen) return null
  return (
    <div className="whatsnew-overlay" onClick={onClose}>
      <div
        className="whatsnew-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Nouveautés de la version ${APP_VERSION}`}
      >
        <div className="whatsnew-header">
          <div className="whatsnew-heading">
            <BrandMark size={22} className="whatsnew-logo" />
            <h2>
              Quoi de neuf
              <span className="whatsnew-version">v{APP_VERSION}</span>
            </h2>
          </div>
          <button
            type="button"
            className="whatsnew-close"
            onClick={onClose}
            aria-label="Fermer"
            title="Fermer"
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className="whatsnew-body">
          {WHATS_NEW.slice(0, 1).map((section, i) => (
            <section className="whatsnew-section" key={i}>
              {section.items.map((item, j) => (
                <div className="whatsnew-item" key={j}>
                  <span className="whatsnew-bullet"><Icon name="check" size={12} strokeWidth={1.8} /></span>
                  <span>{item}</span>
                </div>
              ))}
            </section>
          ))}
        </div>

        <div className="whatsnew-footer">
          <button type="button" className="whatsnew-btn primary" onClick={onClose}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  )
}
