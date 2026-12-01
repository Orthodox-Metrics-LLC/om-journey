import type { DomainModule } from './core'
import { operationsBridgeModule } from './operations-bridge'
import { peopleModule } from './modules/people'
import { stewardshipModule } from './modules/stewardship'
import { ministriesModule } from './modules/ministries'
import { eventsModule } from './modules/events'
import { communicationsModule } from './modules/communications'
import { orthodoxModule } from './modules/orthodox'
import { portalModule } from './modules/portal'
import { workflowsModule } from './modules/workflows'
export const CHMS_MODULES: DomainModule[] = [peopleModule, stewardshipModule, ministriesModule, eventsModule, communicationsModule, orthodoxModule, workflowsModule, portalModule, operationsBridgeModule]
const collections = new Set<string>()
const actions = new Set<string>()
for (const module of CHMS_MODULES) {
  for (const name of module.collections) { if (collections.has(name)) throw new Error(`ChMS collection ${name} has multiple service owners.`); collections.add(name) }
  for (const action of Object.keys(module.commands)) { if (actions.has(action)) throw new Error(`ChMS command ${action} has multiple service owners.`); actions.add(action) }
}
