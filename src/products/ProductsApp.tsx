import { useState } from 'react'
import { apps, canConnect, useProducts, type Product } from './useProducts'
import ProductIcon from './ProductIcon'
import './products.css'

const catalog: Record<string, [string, string, Record<string, string>]> = {
  'om-records': ['OM Records', 'Find a sacramental record or open a parish register.', {
    open: 'Open Records', baptism: 'Baptisms', marriage: 'Marriages', funeral: 'Funerals',
    'cemetery-records': 'Parish burial register', certificates: 'Certificates', ocr: 'Scanned records', portal: 'Parish portal',
  }],
  'om-cemetery': ['OM Cemetery', 'Locate a grave by name or number and see its position on the grounds.', {
    open: 'Open Cemetery', map: 'Cemetery map',
  }],
  'om-book-importer': ['OM Book App', 'Prepare and review parish books.', { open: 'Open Book App' }],
  'om-importer': ['OM Importer', 'Prepare parish data for import.', { open: 'Open Importer' }],
}
const registers = ['baptism', 'marriage', 'funeral']

function ProductCard({ item, visit, busy }: {
  item: Product
  visit: (product: string, action: string) => void
  busy: boolean
}) {
  const [name, description, labels] = catalog[item.key]
  const links = Object.keys(labels).filter(key => item.actions.includes(key))
  const primary = item.key === 'om-cemetery' && links.includes('map') ? 'map' : 'open'
  const other = links.filter(key => key !== primary && key !== 'open' && !registers.includes(key))
  const shortcuts = links.filter(key => registers.includes(key))
  const link = (action: string) => (
    <button type="button" key={action} disabled={busy} onClick={() => visit(item.key, action)}>
      {labels[action]} <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 16 16 4M4 4h12v12"/></svg>
    </button>
  )
  return (
    <section className={'jp-card jp-card--' + item.key} aria-labelledby={'name-' + item.key}>
      <div className="jp-card-name">
        <span className="jp-icon"><ProductIcon name={item.key} /></span>
        <h2 id={'name-' + item.key}>{name}</h2>
      </div>
      <p>{description}</p>
      {shortcuts.length > 0 && <div className="jp-shortcuts">
        {shortcuts.map(action => (
          <button type="button" key={action} disabled={busy} onClick={() => visit(item.key, action)}>
            {item.counts?.[action] !== undefined && <strong>{item.counts[action].toLocaleString()}</strong>}
            <span>{labels[action]} <i aria-hidden="true">↗</i></span>
          </button>
        ))}
      </div>}
      {primary === 'map' && <div className="jp-grounds" aria-hidden="true">
        <svg viewBox="0 0 420 104" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor">
          <path d="M-10 20 Q70 70 180 27 T426 7 M-10 34 Q70 84 182 41 T430 20 M265 -5 Q265 89 183 112 M279 -5 Q279 96 200 115" strokeWidth="2" />
          {Array.from({length: 6}, (_, i) => <g key={i} transform={'translate(' + (i * 19 - 1) + ' 0)'}>
            <path d="M36 9v14h10V9zM56 74v20h10V74zM286 48v15h11V48zM286 73v15h11V73z" />
          </g>)}
          <path fill="currentColor" stroke="none" d="M202 19a17 17 0 1 0-34 0q0 10 17 29 17-19 17-29m-10 0a7 7 0 1 1-14 0 7 7 0 1 1 14 0" fillRule="evenodd"/>
        </svg>
      </div>}
      {other.length > 0 && <div className="jp-tools">{other.map(link)}</div>}
      {links.includes(primary) && <div className="jp-open">{link(primary)}</div>}
    </section>
  )
}

export default function ProductsApp() {
  const { account, pending, message, request, disconnect, useSession } = useProducts()
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  const products = account?.churchId ? account.products.filter(p => Object.hasOwn(catalog, p.key)) : []
  function toggleTheme() {
    const theme = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('omj-theme', theme) } catch { /* session only */ }
    setDark(!dark)
  }
  return (
    <div className="journey-products">
      <header className="jp-header">
        <div className="jp-width">
          <a className="jp-brand" href="/parish"><ProductIcon name="om-journey" />OM Journey</a>
          <a className="jp-account" href={apps + '/apps-home'} rel="noreferrer">Apps &amp; account</a>
          <button type="button" onClick={toggleTheme}>{dark ? 'Light' : 'Dark'} mode</button>
        </div>
      </header>
      <main className="jp-width">
        <div className="jp-intro">
          <div>
            <h1>My products</h1>
            <p>{account?.parish || 'Your parish registers and apps, together in Journey.'}</p>
          </div>
          {account && <button type="button" disabled={pending} onClick={() => request()}>Refresh access</button>}
        </div>
        <div role="status">
          {message && <div className="jp-note">{message} {pending && <button type="button" onClick={disconnect}>Cancel</button>}</div>}
        </div>
        {!account ? (
          <section className="jp-card jp-welcome">
            <div className="jp-icon"><ProductIcon name="om-records" /></div>
            <h2>Bring your parish into Journey</h2>
            <p>Sign in with your Orthodox Metrics parish account to see your registers and purchased apps. Sign-in opens in a new tab.</p>
            {canConnect
              ? <div className="jp-open"><button type="button" disabled={pending} onClick={() => request()}>Connect parish account <span aria-hidden="true">→</span></button></div>
              : <a href={apps + '/my-products'} rel="noreferrer">Continue to Journey on Orthodox Platform →</a>}
            {canConnect && <button type="button" className="jp-existing" disabled={pending} onClick={useSession}>Use an existing portal session</button>}
          </section>
        ) : (
          <>
            {account.partial && <p className="jp-note">Some purchases could not be checked. Refresh access to try again.</p>}
            {!products.length && <div className="jp-note">{account.churchId
              ? 'No products are available for this parish account.'
              : 'Choose a parish in the parish portal, then refresh access here.'}</div>}
            <div className="jp-grid">
              {products.map(item => <ProductCard key={item.key} item={item} visit={request} busy={pending} />)}
            </div>
          </>
        )}
        <footer>
          <a href="/parish">← Back to Journey</a>
          {account && <button type="button" onClick={disconnect}>Clear this view</button>}
          {!products.some(item => item.actions.includes('portal')) && (
            <a href="https://orthodoxmetrics.com/portal" rel="noreferrer" target="_blank">Parish portal ↗</a>
          )}
        </footer>
      </main>
    </div>
  )
}
