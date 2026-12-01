import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QoraProvider } from '@qora/react'
import { config } from './qora'
import { App } from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QoraProvider config={config}>
      <App />
    </QoraProvider>
  </StrictMode>,
)
