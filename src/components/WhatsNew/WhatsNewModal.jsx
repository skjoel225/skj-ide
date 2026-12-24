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
            <BrandMark size={24} className="whatsnew-logo" />
            <div>
              <h2>Quoi de neuf dans SKJ IDE {APP_VERSION}</h2>
              <p>Les nouveautés de cette version, en bref.</p>
            </div>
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
          {WHATS_NEW.map((section, i) => (
            <section className="whatsnew-section" key={i}>
              <h3>{section.title}</h3>
              <ul>
                {section.items.map((item, j) => (
                  <li key={j}>
                    <span className="whatsnew-bullet"><Icon name="check" size={12} strokeWidth={1.8} /></span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="whatsnew-footer">
          <span className="whatsnew-hint">Vous pourrez retrouver ces nouveautés dans le menu Fichier → Quoi de neuf.</span>
          <button type="button" className="whatsnew-btn primary" onClick={onClose}>
            Découvrir
          </button>
        </div>
      </div>
    </div>
  )
}
