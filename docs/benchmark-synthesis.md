# OM Journey — connected-workflow benchmark synthesis

*1 December 2026 · OMJ-CHMS-001 / OMJ-CHMS-FOUNDATION*

This synthesis uses the seven supplied, verified benchmark outputs and their local reports; no product research was repeated. It recommends design choices for the [authorized local plan](../plan.md), not a claim that features have been implemented or tested. The evidence is official public product/help documentation, not signed-in usability, security, delivery or payment testing. Borrow workflow continuity and controls, not branding, growth claims or generic worship assumptions. Reference labels retain each report’s source number with a product prefix to avoid collisions.

## 1. Family registration → identity review → durable person → approved correction

The strongest common foundation is an individual record that survives household changes and connects participation, forms, communications and follow-up. Planning Center preserves a person when household relationships change; ChMeetings distinguishes people, relationships and login accounts. Breeze’s fixed family roles primarily format outputs, so residence, kinship and statement identity should not be coupled. PDS adds a particularly useful reviewed self-service loop: match incoming additions, compare fields, select changes or defer them.[PC-2] [CM-3] [TB-4] [PDS-5]

**Choose for Journey:** one tenant-scoped person identity, separate authentication principals and parish membership history, and dated relationship records for spouse, child, guardian, extended family, godparent and sponsor. Household membership must not imply authority over another adult, donation visibility or child pickup. Separate civil/preferred/ecclesiastical names, patron saint/name-day preferences and directory consent. Family registration, mapped imports and proposed corrections should enter explicit review and duplicate-resolution paths; approved merges preserve source provenance and references. Contacts may be self-maintained within permission, but sensitive relationship changes require review. This connects the plan’s family registration, directory reconciliation and approved profile-correction workflows without disconnected page datasets.

## 2. Stewardship commitment → gift → reviewed batch → reconciled posting → statement/council report

Breeze connects pledges to eligible gifts and progress statements while explicitly separating donor management from the general ledger. Realm demonstrates permission-controlled batch posting and fund/account mappings. Pushpay distinguishes gift records, settlement batches and bank deposits; ChMeetings warns that a “deposited” batch can still contain undeposited contributions. Planning Center separates entry, commitment and aggregate oversight. These are useful controls, not evidence that every product’s accounting model suits every parish.[TB-5] [TB-6] [R-4] [R-5] [PP-4] [CM-5] [PC-6]

**Choose for Journey:** exact integer cents; distinct pledges, received gifts, anonymous collections, event fees, memorial offerings and restricted funds; explicit gross/fee/net amounts; and separate batch review, contribution posting, adapter handoff and reconciliation states. Preserve unique source IDs and idempotent commands, including changed imports and retries. Do not report a partial handoff as complete. Approved postings should queue through the deliberate bridge to the existing Income & Expenses ledger, with no hidden duplicate or automatic posting. Retain donor-level detail in the restricted ChMS projection and give council users authorized management aggregates. Annual statements and monthly budget/fund comparisons must derive from committed records; fund balances are management reports, not a claim of full general-ledger/fund accounting. Gifts and pledges never determine pastoral care or sacramental access. This supports Sunday contribution reconciliation, annual statements and the monthly council report while preserving original correction/evidence rules.

## 3. Ministry interest → eligibility/approval → service occurrence → confirmation → actual participation

Realm distinguishes recruitment and role requirements from published assignments; Breeze supports both staff assignments and person-specific invitations. ChurchTrac separates role slots, invitations, responses and replacements. PDS adds service-specific staffing, availability, family serving preferences and rotation. Planning Center links planned volunteers to attendance but requires matching names and date/time values; ChMeetings gives the latest conflicting assignment priority. Journey should borrow the full coordination loop without those fragile or silent conflict rules.[R-7] [R-8] [TB-8] [TB-9] [CT-8] [PDS-10] [PC-8] [CM-8]

**Choose for Journey:** explicit service-occurrence, ministry, role, assignment and attendance IDs. Keep requested, invited, accepted, declined, substituted and attended states distinct. Surface conflicts for an authorized coordinator to resolve; suggestions cannot bypass qualification, youth-facing clearance or clergy approval. Use parish-approved Divine Liturgy, Vespers and Matins/Orthros templates linked to the selected calendar, movable feasts, tones, readings, languages and approved chant/resources. Calendar and jurisdiction settings are configurable, not universal Orthodox rules. Open festival/hospitality shifts and blessed liturgical roles need different eligibility policies. This connects ministry creation and volunteer assignment to the required Divine Liturgy team workflow, with preparation documents and accountable vacancy follow-up.

## 4. Festival or retreat → registration → resources/operations → attendance → finance/follow-up

Planning Center connects household registration, capacity/waitlists and documentation to event/resource approvals. ChurchTrac connects registration, volunteers, attendance, check-in and payment modes. PDS’s facility workflow includes rooms, equipment, setup/cleanup, conflict checks, confirmations and fees. These make an event an operational commitment, not merely a calendar entry.[PC-9] [PC-10] [CT-9] [PDS-12]

**Choose for Journey:** distinguish public liturgical observances, registerable activities and private clergy appointments. Registration, simulated payment, attendance and authorized child release are separate records and transitions. For church school and youth events, guardian consent and pickup authorization are independent of household or sponsor relationships; release records identify the operator and time. Expose medical/custody information only to responsible staff, and provide a practical staff-assisted fallback rather than treating badges as a safeguarding guarantee. Ordinary Divine Liturgy is not ticketed admission or compulsory individual check-in; attendance does not establish reception of Communion. Benchmark check-in mechanisms are documented, but PDS child-release mechanisms were not established and Realm identifies guest-badge exceptions.[PC-11] [CT-10] [R-11]

**Preserve Journey’s operations differentiator:** connect the festival to existing facility and equipment IDs, asset availability, setup/cleanup work, maintenance requests, vendors, procurement/expense approvals, evidence documents and income/expense reporting. Retain Overview, Assets & Inventory, Facilities, Maintenance, Vendors, Income & Expenses, Documents and Reports, the three guided workflows, six original role presets and IndexedDB history. Add ChMS adapters and clearly labeled contribution views rather than replacing these screens or rewriting posted entries. Preserve the original seven-month fixtures and October/November totals. Parish-approved fasting-compatible catering may inform meals; it must not become spiritual-compliance scoring.

## 5. Memorial or preparation request → clergy review → service coordination → authorized OM Records reference

PDS already documents Greek Orthodox support, including godparent relationships, saint names, chrismations, memorials and governance reports; Orthodox-native functionality must not be described as absent across all benchmarks. Its permanent register can retain entries independently of active household records and link to physical volume/page provenance. Its giving workflow also links memorial gifts to honorees, but the exact memorial-to-service end-to-end automation remains a proposed adaptation, not verified PDS behavior.[PDS-1] [PDS-3] [PDS-8]

**Choose for Journey:** OM Records owns official sacramental records. Journey stores only authorized reference identifiers and request/preparation workflows, never a competing register. Baptism and chrismation remain distinct ecclesiastical facts; correction requests route to authorized staff and clergy rather than rewriting authoritative records. A memorial request can join the deceased person, family contact, requested commemoration, clergy decision, approved service occurrence, team/resources and acknowledgment. Any gift is linked separately and is not a prerequisite for prayer or sacramental access. Catechumenate, marriage/baptism preparation and house blessings may track appointments, documents and pauses, but checklist completion never certifies canonical status. Exclude confession content from administrative notes; Pastoral Care remains an unverified adapter, not a newly invented confidential-record service.

## 6. Contextual audience → consented notice → actionable self-service → owned reply/follow-up

Breeze’s Action Panel starts communications from relevant people, forms, attendance or contribution result sets. ChurchTrac adds a shared reply inbox; Realm includes guardians and supported email access for people without logins. Planning Center provides one coherent web/mobile self-service destination. Their limitations matter: Planning Center list-email unsubscribe is broad, Breeze SMS suppression differs by message type, and ChMeetings push requires an installed app and logged-in recipient.[TB-3] [CT-11] [R-12] [PC-12] [PC-13] [TB-15] [CM-13]

**Choose for Journey:** build audiences from authorized shared records, with language/topic/channel preferences, directory consent independent of account access and sensitive pastoral groups excluded from ordinary segments. Attach notices to a real action—register, confirm serving, review a correction or request help—and retain simulated delivery status plus a responsible reply/follow-up owner. Do not equate a send, read marker or email open with understanding. The mobile parishioner workspace exposes only permitted own/household records and public events/announcements, with staff-assisted participation for non-app users. It must not grant operations or finance administration by default. Email, SMS, direct/group messages, newsletters and notifications use explicitly labeled local simulations and configured OM service adapters; no live delivery is authorized. This directly supports targeted announcements and parishioner requests.

## 7. Reusable form → assigned work → reviewed transition → audit history

Planning Center documents recorded actions and selective workflow access, but linear steps with one assignee per step. Breeze and Realm provide owners, deadlines and completion-driven handoffs; Pushpay connects step actions to groups, events and communications. ChMeetings documents predefined automated task types, not an unrestricted engine. The reusable idea is visible responsibility and a next action, not unbounded automation.[PC-3] [PC-4] [TB-21] [R-13] [PP-2] [CM-14]

**Choose for Journey:** reusable submissions and versioned workflow definitions with named owners, required fields, explicit transitions, review/approval, pauses, notifications and immutable action history. Support separate linked tasks where preparation proceeds in parallel rather than inheriting a single-assignee constraint. The same core should serve visitor, family, stewardship, volunteer, sacramental, memorial, Sunday-school, facility-rental, maintenance, reimbursement and event requests. Clergy alone approves ecclesiastical transitions; operations and finance approvals retain their own capability boundaries. Sensitive decisions require authorized access, not login-free email completion. Any simulated trigger creates accountable administrative work; it does not score spirituality, promote canonical status or run live communications.

## Practical delivery choices and verification boundary

Follow the authorized order: establish People & Households and shared contracts first, then connect domain services/pages and integrate the shell centrally. New ChMS domains use one typed tenant-scoped local service at `/api/chms`, atomic ignored JSON persistence and authorized projections; the original browser repository/history remains separate and preserved. Commands should validate capabilities, scope, ownership, references, uniqueness, transitions, approvals and idempotency before returning committed results, and emit audit history. Role-preview headers simulate identity in a clearly labeled local demo; they are not production authentication.

Use one fictional St. Mark graph with the authorized 300 people, 120 households, 12 ministries, 60 volunteers, 25 events and 12 months of contributions, joining stable original operational IDs. Use the injected November 4, 2026 demo clock. Retain navy/gold, Inter/Georgia and existing OM components; add dark mode and responsive navigation/forms without redesigning operations screens. Totals and exports must derive from persisted records, with no fake primary actions or hardcoded headline metrics.

Verification remains future work under this plan. Exercise all twelve required journeys against isolated service/API storage: family registration, directory import/reconciliation, ministry/volunteer assignment, Divine Liturgy staffing, festival organization, Sunday contributions, annual statements, memorial request, targeted announcement, council report, approved correction and authorized OM Records reference. Check durable IDs, cross-domain links, restricted projections, denied actions, state transitions, exact cents, retry safety, committed persistence and unchanged original operations—not only screen appearance. No implementation completion or test pass is asserted here.

## Explicit missing item results and evidence gaps

**Product-result completeness:** none missing. Planning Center, Tithely/Breeze, ChurchTrac, Realm, ChMeetings, Pushpay and Parish Data System each supplied a successful result and an available local report. This synthesis does not substitute a failed or missing product result with an assumption.

**Missing benchmark evidence:** live-account usability/security/delivery/payment tests are absent for all seven. Pushpay’s loading-shell Salesforce articles were excluded, leaving detailed permission and split-household governance unestablished. PDS’s reviewed sources do not establish child kiosks, printed identity labels, authorized pickup or automatic clearance-expiry scheduling blocks; portal edits do not synchronize back to Facility Scheduler. Native Orthodox sacramental/liturgical governance was not established for the six general-purpose products; PDS’s documented Orthodox features do not establish every proposed Journey workflow. Version/package entitlement and roadmap availability are not inferred, and no pricing or comparative superiority is claimed.[PP-1] [PP-7] [PDS-11] [PDS-13]

**Missing Journey integrations:** Keycloak, OM communication services, MyOM, Chat, File Manager, Parish Meetings, Parish Calendar, OMAI entitlements, OM Workshop publishing, OM Cemetery, Pastoral Care, OMBrain and live OM Records access remain explicit adapter/configuration gaps until verified. Their absence is not a missing benchmark product result. External integration, production authentication, payment processing, delivery, backups and production readiness are not established by this synthesis. The authorization is local only: no managed services, source uploads, production deployment, live messages/payments or infrastructure changes.

## References inherited from benchmark reports

[PC-2]: https://help.planningcenter.com/en/138577-households.html "Households: multiple households, family roles, and profile preservation"
[PC-3]: https://help.planningcenter.com/en/139203-workflow-overview.html "Workflow overview: linear steps, actions, histories, and assignees"
[PC-4]: https://help.planningcenter.com/en/139208-workflow-permissions.html "Workflow permissions: collaborators and selective access"
[PC-6]: https://help.planningcenter.com/en/140716-permissions-in-giving.html "Permissions in Giving: counters, bookkeepers, administrators, and reviewers"
[PC-8]: https://help.planningcenter.com/en/138314-check-ins-and-services-integration.html "Check-Ins and Services integration: attendance and matching requirements"
[PC-9]: https://www.planningcenter.com/registrations "Planning Center Registrations: household signups, capacity, forms, and reminders"
[PC-10]: https://www.planningcenter.com/calendar "Planning Center Calendar: connected events and facilities approvals"
[PC-11]: https://www.planningcenter.com/check-ins "Planning Center Check-Ins: stations, child release, attendance, and requirements"
[PC-12]: https://www.planningcenter.com/church-center "Church Center: parishioner-facing mobile and web self-service"
[PC-13]: https://help.planningcenter.com/en/139176-send-an-email-to-a-list.html "Send an email to a list: delivery history, recipient privacy, and unsubscribe limits"
[TB-3]: https://support.breezechms.com/hc/en-us/articles/360007418394-Using-the-Action-Panel "Using the Action Panel"
[TB-4]: https://support.breezechms.com/hc/en-us/articles/360001160753-Using-Family-Roles "Using Family Roles"
[TB-5]: https://support.breezechms.com/hc/en-us/articles/360001278753-Managing-Pledges "Managing Pledges"
[TB-6]: https://support.breezechms.com/hc/en-us/articles/360002437053-Using-an-Accounting-System-General-Ledger-with-Breeze "Using an Accounting System or General Ledger with Breeze"
[TB-8]: https://support.breezechms.com/hc/en-us/articles/360022466753-Volunteer-Management-Assign-Mode "Volunteer Management - Assign Mode"
[TB-9]: https://support.breezechms.com/hc/en-us/articles/360022586233-Volunteer-Management-Invite-Mode "Volunteer Management - Invite Mode"
[TB-15]: https://support.breezechms.com/hc/en-us/articles/360001145594-Texting-People "Texting People"
[TB-21]: https://support.breezechms.com/hc/en-us/articles/43683826059031-Automating-Multi-Step-Follow-Up-Progressions "Automating Multi-Step Follow-Up Progressions"
[CT-8]: https://www.churchtrac.com/support/worship/scheduling-roles "ChurchTrac — Scheduling Volunteers"
[CT-9]: https://www.churchtrac.com/features/church-event-management "ChurchTrac — Church Event Management"
[CT-10]: https://www.churchtrac.com/features/church-check-in "ChurchTrac — Church Check In"
[CT-11]: https://www.churchtrac.com/features/church-texting "ChurchTrac — Church Texting Service"
[R-4]: https://help.acst.com/en/giving/realm-giving/how-to/contribution-batches/manual-stock-or-crypto-batches-and-gifts/post-open-batches "Realm Giving Help: Post Open Batches"
[R-5]: https://help.acst.com/en/accounting/guides/getting-started-with-accounting/giving-funds "Realm Accounting Help: Giving Funds"
[R-7]: https://help.acst.com/en/realm/how-to/volunteer-management "Realm Help: Volunteer Management"
[R-8]: https://help.acst.com/realm/how-to/volunteer-management/schedules "Realm Help: Schedules"
[R-11]: https://help.acst.com/realm/how-to/check-in/kiosks/which-check-in-kiosk-do-you-need "Realm Help: Which Check-In Kiosk Do You Need?"
[R-12]: https://help.acst.com/connect/connect-app-for-web-browsers/communications/communication-for-leaders "Realm Connect Help: Communication for Leaders"
[R-13]: https://help.acst.com/en/realm/how-to/pathways "Realm Help: Pathways"
[CM-3]: https://help.chmeetings.com/hc/en-us/articles/360021028517-Manage-Personal-Family-Member-Profiles "ChMeetings Help — Manage Personal and Family Member Profiles"
[CM-5]: https://help.chmeetings.com/hc/en-us/articles/15091203595932-Deposit-Contribution-Batches "ChMeetings Help — Deposit Contribution Batches"
[CM-8]: https://help.chmeetings.com/hc/en-us/articles/10871635547037-Volunteer-for-an-Event "ChMeetings Help — Volunteer for an Event"
[CM-13]: https://www.chmeetings.com/text-voice-email-messaging/ "ChMeetings — Texting, Voice and Email Messaging"
[CM-14]: https://help.chmeetings.com/hc/en-us/articles/9750262986269-Automated-Tasks-Overview "ChMeetings Help — Automated Tasks Overview"
[PP-1]: https://pushpay.com/product/chms-software/ "Pushpay — Church Management Software"
[PP-2]: https://www.pushpayuniversity.com/welcome-to-workflows "Pushpay University — Welcome to Workflows"
[PP-4]: https://www.pushpayuniversity.com/reconciliation-tab "Pushpay University — Giving Reconciliation Tab"
[PP-7]: https://pushpay.com/product/mobile-app/ "Pushpay — Mobile Church Apps"
[PDS-1]: https://www.acstechnologies.com/parish-data/ministries/greek-orthodox/ "PDS Greek Orthodox features and frequently asked questions"
[PDS-3]: https://www.acstechnologies.com/parish-data/tools/sacramental-register/ "PDS Sacramental Register and permanent record preservation"
[PDS-5]: https://help.acst.com/pds/church-office/church-office-user-guide/synchronize-your-data/sync-with-parish-life/verify-changes-from-parish-life "Verify Changes from Parish Life"
[PDS-8]: https://help.acst.com/en/pds/church-office/church-office-user-guide/funds-and-contributions/contribution-quick-posting/post-egiving "Post eGiving: review, memorial donations, and transaction states"
[PDS-10]: https://www.acstechnologies.com/parish-data/tools/ministry-scheduler/ "PDS Ministry Scheduler assignments and Minister Web App"
[PDS-11]: https://www.acstechnologies.com/parish-data/tools/background-checks/ "PDS Background Checks and Safe Environment history"
[PDS-12]: https://www.acstechnologies.com/parish-data/tools/facility-scheduler/ "PDS Facility Scheduler events, resources, and fees"
[PDS-13]: https://help.acst.com/pds/facility-scheduler/facility-scheduler-user-guide/events/upload-events-to-parish-life "Upload Events to Parish Life and one-way editing limitation"
