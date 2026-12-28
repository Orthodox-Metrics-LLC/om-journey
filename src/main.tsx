import React from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'

// Apply the same preference during the first read and every role change.
try { document.documentElement.dataset.theme = localStorage.getItem('omj-theme') === 'dark' ? 'dark' : 'light' }
catch { /* Use the default theme while browser storage is unavailable. */ }

// Keep real parish access separate from the local demonstration workspace.
const products = window.location.pathname.replace(/\/$/, '') === '/my-products'
if (products) {
  document.title = 'My products · OM Journey'
  const meta = document.createElement('meta')
  meta.name = 'referrer'
  meta.content = 'no-referrer'
  document.head.append(meta)
}
const page = products ? import('./products/ProductsApp') : import('./App')
page.then(({ default: App }) => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}, () => {
  // A previous tab may refer to a chunk removed by an automatic update.
  const root = document.getElementById('root')!
  const message = document.createElement('p')
  message.setAttribute('role', 'alert')
  message.textContent = 'Journey could not load this page. Check your connection and try again.'
  const retry = document.createElement('button')
  retry.textContent = 'Reload this page'
  retry.onclick = () => window.location.reload()
  root.replaceChildren(message, retry)
})
