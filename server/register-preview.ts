import { businessDate, DEMO_DATE, DEMO_TENANT, type ChmsContext, type ChmsState } from '../src/chms/core'
import { requireReviewLink, type RegisterCard, type RegisterPreview, type ReviewSelection, type ReviewSummary } from '../src/chms/heritage/register'

// Two deliberately fictional register excerpts. The parish, reference,
// person, source ID and type must all agree. No lookup by a name or date.
type Sample = {
  tenantId: string
  referenceId: string
  personId: string
  externalId: string
} & (
  | { type: 'baptism'; entry_type: 'baptism' | 'reception' | 'baptism_and_chrismation'; first_name: string; last_name: string; birth_date: string; reception_date: string }
  | { type: 'chrismation'; first_name: string; last_name: string; birth_date: string; chrismation_date: string }
  | { type: 'marriage'; party: 'bride'; fname_bride: string; lname_bride: string; mdate: string }
  | { type: 'marriage'; party: 'groom'; fname_groom: string; lname_groom: string; mdate: string }
)

const samples: readonly Sample[] = [
  {
    tenantId: DEMO_TENANT, referenceId: 'sr-demo-001', personId: 'p009', externalId: 'FICTIONAL-OMR-REF-009',
    type: 'baptism', entry_type: 'baptism', first_name: 'Peter', last_name: 'Iris009',
    birth_date: '1977-10-10', reception_date: '1977-12-18',
  },
  {
    tenantId: DEMO_TENANT, referenceId: 'sr-demo-003', personId: 'p010', externalId: 'FICTIONAL-OMR-REF-010',
    type: 'marriage', party: 'bride', fname_bride: 'Marina', lname_bride: 'Vale010', mdate: '2004-06-06',
  },
]

export function hasRegisterIdentity(tenantId: string, personId: string) {
  return samples.some(row => row.tenantId === tenantId && row.personId === personId)
}

function excerpt(row: Sample): RegisterCard | null {
  try {
    if (row.type === 'marriage') {
      // Never return the other party, even if the source has both names.
      if (!['bride','groom'].includes(row.party)) return null
      const parts = row.party === 'bride' ? [row.fname_bride, row.lname_bride] : [row.fname_groom, row.lname_groom]
      const date = businessDate(row.mdate)
      if (!parts.every(value => value?.trim()) || date > DEMO_DATE) return null
      return { kind:'marriage', name:parts.join(' '), party:row.party, date }
    }
    const birthDate = businessDate(row.birth_date)
    const date = businessDate(row.type === 'chrismation' ? row.chrismation_date : row.reception_date)
    if (row.type === 'baptism' && !['baptism','reception','baptism_and_chrismation'].includes(row.entry_type)) return null
    const kind = row.type === 'chrismation' ? row.type : row.entry_type
    if (!row.first_name?.trim() || !row.last_name?.trim() || date < birthDate || date > DEMO_DATE) return null
    return { kind, name:[row.first_name, row.last_name].join(' '), birthDate, date }
  } catch { return null }
}

// Subject and request IDs arrive in headers, never a URL. Input is a fresh
// priest projection. A generated ID or ambiguous sample has no register card.
export function readRegisterPreview(view: ChmsState, context: ChmsContext, selection: ReviewSelection, source = samples) {
  const { link, request } = requireReviewLink(view, context, selection)
  const matches = source.filter(entry => entry.tenantId === context.tenantId && entry.externalId === link.externalId)
  const sample = matches.length === 1 ? matches[0] : undefined
  const card = sample && sample.referenceId === link.id && sample.personId === link.personId && sample.type === link.type
    ? excerpt(sample) : null
  const review = link.requestReviews?.find((item:ReviewSummary) => item.requestId === request.id)
  const preview: RegisterPreview = {
    requestId:request.id, card,
    previous:review ? {requestId:request.id, outcome:review.outcome} : null,
  }
  return {
    demo:true, tenantId:context.tenantId, role:context.role, revision:view.revision,
    id:link.id, personId:link.personId, type:link.type, ...preview,
  }
}
