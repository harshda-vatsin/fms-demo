import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './ui/App'
import { HostedGate } from './ui/hosted'
import { HOSTED } from './lib/api'

createRoot(document.getElementById('root')!).render(<StrictMode>{HOSTED ? <HostedGate><App /></HostedGate> : <App />}</StrictMode>)
