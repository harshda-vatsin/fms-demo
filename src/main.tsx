import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './ui/App'
import { HostedGate } from './ui/hosted'
import { HOSTED } from './lib/api'
import { useStore } from './store'

// the driver preview starts closed so the office screens get the full width; the header button opens it
useStore.setState({ phoneOpen: false })

createRoot(document.getElementById('root')!).render(<StrictMode>{HOSTED ? <HostedGate><App /></HostedGate> : <App />}</StrictMode>)
