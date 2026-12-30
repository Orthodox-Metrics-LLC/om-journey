import { createRoot } from 'react-dom/client'
import ParishOperator from '../src/components/ombrain/ParishOperator'

// Independent browser fixture for the signed-in product shell. No demo providers.
createRoot(document.getElementById('app')!).render(<ParishOperator userId={5} sessionKey="fixture-generation" />)
