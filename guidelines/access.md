# Role preview and access policy

OM Journey uses policy version `omj-rbac-1` for the fictional parish role preview. The six role presets, action catalog, navigation grants, scoped record checks, document audiences, maintenance-work payload, and last-administrator rule are defined only in `src/auth/role-policy.ts`. Do not duplicate a second permission matrix in screens.

Memberships, reviewed document classifications, and access-change events are authorization sidecar state outside the eight OM Journey entities. Seed fixtures live in `src/auth/demo-access.seed.ts`. Production identities, memberships, server-authorized queries, and private-file delivery remain OM platform integrations.

The selected preview person is per-tab session state. Shared memberships are versioned repository state. Durable membership changes and reset generations broadcast invalidation; active tabs also revalidate on resume. Session-only fallback does not claim cross-tab durability. Commands capture the initiating principal and recheck that same membership inside the current serialized commit. Role capability never bypasses domain validation, lifecycle rules, evidence immutability, or feature availability.

Screens consume explicit-field `projectRecords` allowlisted projections. Maintenance receives assigned tasks and their direct context only. Viewer and Maintenance projections omit acquisition values. Non-finance roles receive no transactions, categories, financial totals, or financial report rows. Document lists and downloads require a hash-bound reviewed audience and every populated parent must be readable. Retrieval hashes the actual stored blob and rechecks the current access context before returning bytes.

Document audiences are `parish_operations`, `operations_management`, `finance`, and `administrators`. Missing or unknown classification denies normal access. Bundled `/documents` fixtures remain public demo assets; client policy demonstrates intended application behavior and does not make those URLs confidential.

Team & access is administrator-only settings, not an eighth business module. My access and Compare roles explain presets in plain parish language. Preserve neutral denied-record states that do not disclose titles, filenames, amounts, owners, or hidden relationship counts.
