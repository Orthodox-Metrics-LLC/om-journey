import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

// Apply the same preference during the first read and every role change.
try { document.documentElement.dataset.theme = localStorage.getItem('omj-theme') === 'dark' ? 'dark' : 'light' }
catch { /* Use the default theme while browser storage is unavailable. */ }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
