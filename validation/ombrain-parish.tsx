import { createRoot } from 'react-dom/client'
import ParishWorkspace from '../src/components/ombrain/ParishWorkspace'
import '../parish/workspace.css'

// The same signed-in shell as the development build. It has no local identity.
createRoot(document.getElementById('parish')!).render(<ParishWorkspace />)
