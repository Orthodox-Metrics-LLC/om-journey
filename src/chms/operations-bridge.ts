import { ChmsError, type DomainModule, requireCapability, text } from './core'
export const operationsBridgeModule: DomainModule = {
  id: 'operations-bridge', collections: [], seed: () => ({}), project: () => ({}),
  commands: {
    'operations.syncCatalog': {
      capability: 'operations.manage',
      run(state, context, payload) {
        if (context.tenantId !== state.tenantId) throw new ChmsError(403, 'Operational catalog parish scope does not match.')
        requireCapability(context, 'operations.manage')
        const catalog: Record<string, any[]> = {}
        for (const kind of ['facilities', 'assets', 'vendors']) {
          if (!Array.isArray(payload[kind]) || payload[kind].length > 5000) throw new ChmsError(400, 'Provide a bounded operational catalog.')
          const ids = new Set<string>()
          catalog[kind] = payload[kind].map((source: any) => {
            if (source.tenant_id !== state.tenantId || ids.has(source.id)) throw new ChmsError(400, 'Operational records need unique identities in this parish.')
            const id = text(source.id, 'Operational identifier', true, 150); ids.add(id)
            // Intentionally omit financial values, private notes, contact details and files.
            const row: Record<string, any> = { id, tenant_id: state.tenantId, name: text(source.name, 'Operational name', true, 200), status: text(source.status ?? 'active', 'Status', true, 40) }
            if (kind === 'assets') row.facility_id = source.facility_id ? text(source.facility_id, 'Facility', true, 150) : null
            return row
          })
        }
        for (const asset of catalog.assets) if (asset.facility_id && !catalog.facilities.some(facility => facility.id === asset.facility_id)) throw new ChmsError(400, 'Equipment must reference a current parish facility.')
        state.settings.operationsCatalog = catalog
        return { message: 'Bookable facility, equipment and vendor names synchronized from the existing operations repository. No financial records were posted.' }
      },
    },
  },
}
