import React from 'react'
import Icon from '../common/Icon'
import './ActivityBar.css'

const ACTIVITIES = [
  { id: 'explorer', icon: 'files', title: 'Explorer' },
  { id: 'search', icon: 'search', title: 'Search' },
  { id: 'sourcecontrol', icon: 'gitBranch', title: 'Source Control' },
  { id: 'debug', icon: 'bug', title: 'Run and Debug' },
  { id: 'extensions', icon: 'extensions', title: 'Extensions' },
  { id: 'agent', icon: 'sparkle', title: 'SKJ Code' },
]

export default function ActivityBar({ activeActivity, onSelectActivity, onOpenSettings, chatOpen = false }) {
  return (
    <div className="activity-bar" role="toolbar" aria-label="Activities">
      <div className="activity-bar-top">
        {ACTIVITIES.map((act) => {
          const active = act.id === 'agent' ? chatOpen : activeActivity === act.id
          return (
            <button
              key={act.id}
              type="button"
              className={`activity-item ${active ? 'active' : ''}`}
              onClick={() => onSelectActivity(act.id)}
              title={act.title}
              aria-label={act.title}
              aria-pressed={active}
            >
              <Icon name={act.icon} size={20} strokeWidth={1.4} />
            </button>
          )
        })}
      </div>
      <div className="activity-bar-bottom">
        <button
          type="button"
          className="activity-item"
          onClick={onOpenSettings}
          title="Settings"
          aria-label="Settings"
        >
          <Icon name="settings" size={19} strokeWidth={1.4} />
        </button>
      </div>
    </div>
  )
}
