import type { Membership, DocumentPolicy } from './role-policy.ts';
import { ACCESS_SCHEMA_VERSION, ACCESS_POLICY_VERSION } from './role-policy.ts';

/** Fictional upstream display adapter plus demo authorization sidecar; never new Journey SQL tables. */
const people = [
  {
    "tenant_id": "1",
    "principal_id": "9001",
    "display_name": "Alex Morgan",
    "role": "parish_administrator",
    "status": "active"
  },
  {
    "tenant_id": "1",
    "principal_id": "9002",
    "display_name": "Jordan Ellis",
    "role": "operations_coordinator",
    "status": "active"
  },
  {
    "tenant_id": "1",
    "principal_id": "9003",
    "display_name": "Sam Rivera",
    "role": "maintenance_team",
    "status": "active"
  },
  {
    "tenant_id": "1",
    "principal_id": "demo:leadership",
    "display_name": "Fr. Nicholas Petrou",
    "role": "parish_leadership",
    "status": "active"
  },
  {
    "tenant_id": "1",
    "principal_id": "demo:treasurer",
    "display_name": "Maria Georgiou",
    "role": "treasurer",
    "status": "active"
  },
  {
    "tenant_id": "1",
    "principal_id": "demo:viewer",
    "display_name": "Elena Davis",
    "role": "parish_viewer",
    "status": "active"
  }
] as const;
export const DEMO_PROFILES = people.map(({ tenant_id, principal_id, display_name }) => ({ tenant_id, principal_id, display_name }));
export const DEMO_MEMBERSHIPS: readonly Membership[] = people.map(({ display_name: _name, ...membership }) => membership);
export const DEMO_DOCUMENT_POLICIES: readonly DocumentPolicy[] = [
  {
    "tenant_id": "1",
    "document_id": "701",
    "sha256": "4fdeda08fdab95ca93d79f84d809361f217dfbd4419cebc21f04d9c9d179ad24",
    "audience": "finance",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "702",
    "sha256": "243e7c33aeb1370c54ad7030b03909fefecb03a80e4a315767c39008723555e0",
    "audience": "parish_operations",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "703",
    "sha256": "176bb4221c94b3d582be0240f50130dd117b521dc0d05ccda608639e1f9a5469",
    "audience": "parish_operations",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "704",
    "sha256": "d58b893c39fe925e1dd8382ffe1a6abdd7f31dcf794f8ff9f0f4c181ac80d707",
    "audience": "finance",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "705",
    "sha256": "ad10dca67f561dc835473d0632c52289de23043bea130f5f23eba002ec4ad6fb",
    "audience": "finance",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "706",
    "sha256": "579b3d9e52f8ab0218c883b540cefe08681cfd76e04420a57747a3cc59015907",
    "audience": "finance",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "707",
    "sha256": "1ac87bcf7d98f6b34c3f291987dd8be2e02542647f04ea7370c1468dd19eadb4",
    "audience": "parish_operations",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "708",
    "sha256": "797972c862e093ed8c9d2d3a33f9afc2c4207fb1866cd2a6cd2bf0b0e6971471",
    "audience": "parish_operations",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "709",
    "sha256": "806309325c8a2e4844a59241bd570ab3d2987023983f2355e68e08fc6e9fbb15",
    "audience": "parish_operations",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "710",
    "sha256": "927764813a864f98af3627510d28a7ec8fb4eae409caa81140abaac4f2925be0",
    "audience": "parish_operations",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "711",
    "sha256": "6e87a4d9c4d6504251838a15e823e57211022543fd0873e944d7c5a9e6a19020",
    "audience": "operations_management",
    "source_version": "2026.11.04.1"
  },
  {
    "tenant_id": "1",
    "document_id": "712",
    "sha256": "c6528296193a8c95f30b70173eb364e5a17a6e1f49647e8284dd0253542609c2",
    "audience": "finance",
    "source_version": "2026.11.04.1"
  }
];
export const DEMO_ACCESS_META = { schema_version: ACCESS_SCHEMA_VERSION, policy_version: ACCESS_POLICY_VERSION, source_seed_version: '2026.11.04.1', revision: 1, now_utc: '2026-11-04T15:00:00Z' } as const;
/** Apply only to this reviewed description hash/version. If it changes, omit raw text for non-financial readers until reviewed. */
export const SAFE_OPERATIONAL_TASK_TEXT = [
  {
    "tenant_id": "1",
    "task_id": "501",
    "source_version": "2026.11.04.1",
    "source_description_sha256": "ada282f60929156bda729cc15a4cbb7dc0cb752d6aa13be2b50f1fcc0a5b4681",
    "description": "Replace the Parish Hall HVAC filters and document the completed service. This November visit is separate from earlier service. Record any payment only through an authorized financial workflow."
  },
  {
    "tenant_id": "1",
    "task_id": "509",
    "source_version": "2026.11.04.1",
    "source_description_sha256": "a17f0708bba341e981acdb8cbb1ce343b0da2cf72b3be5879e77d25ec8ff4fd5",
    "description": "Service the Parish Hall HVAC unit and inspect operating temperatures. Completed October 22, 2026 by Garden State HVAC."
  },
  {
    "tenant_id": "1",
    "task_id": "510",
    "source_version": "2026.11.04.1",
    "source_description_sha256": "66057552818c29d07cd87a4c2588e98e9e906eb91fb72b263d424ed2d8cf4317",
    "description": "Perform the annual church safety inspection. Completed October 24, 2026; the report is attached and follow-up safety work is tracked separately."
  },
  {
    "tenant_id": "1",
    "task_id": "511",
    "source_version": "2026.11.04.1",
    "source_description_sha256": "150e90d2d3ca34be745309420c66a71dcbf4b649e20863e53f88a45899fdef7d",
    "description": "Complete the scheduled autumn grounds cleanup and return parish hand tools to storage. Completed November 2, 2026 with walkways cleared and tools checked."
  }
] as const;
