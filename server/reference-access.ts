import { ChmsError, type ChmsContext, type ChmsState } from '../src/chms/core'
import { REFERENCE_TYPES } from '../src/chms/modules/orthodox'

// Keep identifiers server-side until an authorized user requests one link.
export function browserProjection(state: ChmsState): ChmsState {
  const references = state.collections.sacramentalReferences
  if (!references.length) return state
  const permitted = references.map(row => {
    const { externalId, externalRecordId, requestReviews, ...description } = row
    // A priest can see which requests have a review, never the outcome
    // until explicitly opening the reference for that request.
    if (requestReviews?.length) description.reviewedFor = requestReviews.map((item:{ requestId:string }) => item.requestId)
    return description
  })
  return { ...state, collections: { ...state.collections, sacramentalReferences: permitted } }
}

// Input is a fresh projection for this request, never the stored parish.
// Use one indistinguishable result for absent, unauthorized and withdrawn links.
export function readReference(state: ChmsState, context: ChmsContext, key: unknown) {
  const row = typeof key === 'string' && state.collections.sacramentalReferences.find(entry => entry.id === key)
  if (!state.settings.demo || state.tenantId !== context.tenantId || !row || row.tenantId !== context.tenantId ||
      row.status !== 'linked' || row.recordSystem !== 'OM Records' || !REFERENCE_TYPES.includes(row.type) ||
      row.authorizedRole !== 'priest' || !row.authorizedAt || typeof row.externalId !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(row.externalId) ||
      (context.role === 'priest' ? !row.authorizedBy || !row.authorizationReason : row.visibleToFamily !== true || row.requestId)) {
    throw new ChmsError(404, 'This reference is unavailable. Refresh the list to see permitted links.')
  }
  return {
    demo:true, tenantId:context.tenantId, role:context.role, revision:state.revision,
    id:row.id, personId:row.personId, type:row.type, externalId:row.externalId,
  }
}
