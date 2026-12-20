import { createRoot } from 'react-dom/client'
import { inject } from '@vercel/analytics'
import { App } from './App'
import { CantRun } from './CantRun'
import './styles.css'

// Vercel Web Analytics: cookieless page counts (the privacy page says what it records). Automated browsers (the smoke
// tests) are left out, and the query string is dropped: it only ever holds view options like ?graphics=low.
inject({
  mode: import.meta.env.DEV ? 'development' : 'production',
  beforeSend: (e) => (navigator.webdriver ? null : { ...e, url: e.url.split('?')[0] }),
})

createRoot(document.getElementById('root')!).render(
  <CantRun>
    <App />
  </CantRun>,
)
