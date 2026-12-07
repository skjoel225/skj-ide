import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

// NOTE: StrictMode is intentionally not used here.
// In development it mounts every component twice (setup → cleanup → setup),
// which spawns and immediately kills PTY processes. For a desktop IDE with
// native terminal sessions this leaves the visible terminal attached to a
// dead shell, so keystrokes appear to do nothing. The production build is not
// affected by StrictMode, so removing it only stabilises dev mode.
ReactDOM.createRoot(document.getElementById('root')).render(<App />)
