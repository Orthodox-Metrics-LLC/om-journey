import { createRoot } from 'react-dom/client'
import ParishWorkspace from '../src/components/ombrain/ParishWorkspace'
import './workspace.css'

createRoot(document.getElementById('parish')!).render(<ParishWorkspace />)
