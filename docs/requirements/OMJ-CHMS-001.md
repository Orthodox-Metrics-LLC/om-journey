# OM Journey — Expansion into an Orthodox Church Management System

**Prompt ID:** OMJ-CHMS-001  
**Work Item ID:** Pending registration  
**Change Set ID:** OMJ-CHMS-FOUNDATION  
**Proposed Branch:** feature/chms-foundation  
**Scope:** Comprehensive product expansion  
**Parent Prompt:** Existing OM Journey product development

## 1. Objective

Expand the existing OM Journey application into a comprehensive Orthodox Church Management System (ChMS).

OM Journey will serve as the principal parish management application within the Orthodox Platform ecosystem.

Benchmark the functionality, usability and interconnected workflows of Planning Center, Tithely/Breeze, ChurchTrac, Realm, ChMeetings, Pushpay and Parish Data System.

Do not create a generic imitation of these products. Build an Orthodox-native parish management application that combines their strongest functional concepts with OM Journey's existing operational capabilities.

## 2. Discovery and preservation

Before making changes:

- Inspect the current application, source code, components, navigation, data models and implemented workflows.
- Document what already exists, what is partially implemented and what must be created.
- Identify reusable components and shared services.
- Preserve all existing functionality.
- Maintain the existing OM Journey visual identity and design system.
- Support light and dark modes and responsive desktop, tablet and mobile layouts.

Do not restart the project from scratch.

## 3. People and Households

Establish this as the central data domain for the ChMS.

Implement:

- Parishioner profiles and photographs.
- Individual contact information.
- Household and family management.
- Spouse, child, guardian and extended family relationships.
- Godparents, godchildren and sponsors.
- Ecclesiastical and baptismal names.
- Membership status and membership history.
- Visitor and catechumen management.
- Parish transfers.
- Deceased parishioner records.
- Searchable parish directory.
- Custom profile fields.
- Tags and advanced filtering.
- CSV and Excel import/export.
- Duplicate detection and approved record merging.
- Member profile correction requests.
- Communication and directory privacy preferences.

A parishioner record must not require an authentication account.

Create a comprehensive individual profile with permission-controlled views of household relationships, ministries, stewardship, event participation, sacramental references and administrative history.

## 4. Stewardship and Giving

Implement a complete stewardship-management experience:

- Donor profiles.
- Individual and household contributions.
- Anonymous contributions.
- Cash and check contribution batches.
- Online giving interface.
- Recurring donation management.
- Annual stewardship campaigns.
- Financial pledges.
- Designated and restricted funds.
- Memorial donations.
- Donation receipts.
- Annual contribution statements.
- Campaign progress reporting.
- Contribution reconciliation.

Connect stewardship to the existing Income & Expenses module without compromising transaction integrity or duplicating financial postings.

Use fictional payment transactions until an approved production payment provider is configured. Clearly distinguish simulated and real transactions.

## 5. Financial Administration

Expand the existing financial functionality with:

- Annual parish budgets.
- Budget versus actual reporting.
- Fund balances.
- Expense approvals.
- Reimbursement requests.
- Invoice management.
- Purchase requests.
- Financial reporting for parish councils.
- Accounting export and integration interfaces.

Preserve existing exact-money calculations, financial correction history and audit controls.

Do not claim full fund accounting or general-ledger functionality unless the required accounting models and controls are actually implemented.

## 6. Ministries and Volunteers

Implement:

- Ministry creation and administration.
- Ministry leadership assignments.
- Membership rosters.
- Volunteer applications.
- Volunteer availability.
- Scheduling and recurring assignments.
- Assignment acceptance and decline.
- Substitute requests.
- Attendance tracking.
- Ministry announcements.
- Ministry-specific documents and events.

Include sample Orthodox ministries such as choir, altar servers, readers, chanters, Sunday school, youth groups, hospitality, charitable outreach and festival committees.

## 7. Events and Calendar

Develop an integrated event-management system:

- Public and private events.
- Recurring events.
- Liturgical services.
- Event registration.
- Family registration.
- Capacity limits and waiting lists.
- Event payments.
- Volunteer assignments.
- Facility reservations.
- Equipment reservations.
- Scheduling conflict detection.
- Invitations and reminders.
- Attendance and check-in.
- Event financial summaries.
- Public website publishing integration interfaces.

Connect events with existing facilities, assets, vendors and financial records.

## 8. Communications

Create a unified parish communications center:

- Parish announcements.
- Ministry announcements.
- Email campaigns.
- SMS campaign interface.
- Direct and group messaging.
- Newsletters and parish bulletins.
- Scheduled communications.
- Reusable message templates.
- Audience segmentation.
- Communication preferences and consent.
- Delivery history.
- Notification center.

Reuse existing OM communication services where available. Do not create competing services unnecessarily.

## 9. Orthodox Faith and Worship

Implement Orthodox-specific administrative experiences:

- Liturgical calendars.
- Old and New Calendar configurations.
- Feast days and fasting periods.
- Name days.
- Memorial requests and schedules.
- House-blessing requests.
- Catechumen administration.
- Marriage and baptism preparation requests.
- Clergy appointments.
- Sacramental certificate request workflows.
- Parish council administration.
- Jurisdiction-specific settings and reporting.

OM Records remains the authoritative sacramental record system. Journey must support authorized references and integration workflows rather than creating a competing sacramental register.

Ecclesiastical decisions must remain under authorized clergy control.

## 10. Parishioner Experience

Create a distinct, mobile-first parishioner workspace within OM Journey.

A parishioner should be able to:

- View parish announcements.
- Browse the parish calendar.
- Register for events.
- View and update permitted family information.
- Manage communication preferences.
- Make donations.
- View personal contribution history.
- Download contribution statements.
- Join ministries.
- Accept volunteer assignments.
- Submit parish requests.
- Communicate with authorized parish contacts.

Integrate existing MyOM, Chat, File Manager, Parish Meetings and Parish Calendar capabilities where available.

Ordinary parishioners must not receive operational or administrative access by default.

## 11. Forms and Workflows

Build a reusable form and workflow foundation supporting:

- New member registration.
- Visitor contact forms.
- Stewardship commitments.
- Volunteer applications.
- Baptism and wedding requests.
- Memorial requests.
- Sunday school enrollment.
- Facility rentals.
- Maintenance requests.
- Reimbursements.
- Event registrations.

Support form submissions, assignments, status transitions, review, approval, notifications and completion history.

## 12. Existing Parish Operations

Preserve and integrate:

- Assets & Inventory.
- Facilities.
- Maintenance.
- Vendors.
- Income & Expenses.
- Documents.
- Reports.
- Existing guided workflows.
- Existing role and access controls.

These capabilities are an important competitive differentiator and must not be removed or reduced.

## 13. Role-Based Dashboards

Create distinct experiences for:

- Priest.
- Parish administrator.
- Parish secretary.
- Treasurer.
- Parish council member.
- Ministry leader.
- Operations coordinator.
- Maintenance volunteer.
- Parishioner.

Each dashboard must display relevant metrics, upcoming activities, pending responsibilities and authorized actions.

Apply permissions at the API and data layers, not merely through hidden navigation items.

## 14. Connected Data Model

All modules must participate in a coherent parish data model.

A person may belong to a household, participate in ministries, register for events, make donations and have authorized references to sacramental records.

Events may reserve facilities, require volunteers, generate income and incur expenses.

Do not create isolated sample datasets for every page.

Use stable identifiers, persistent relationships, tenant boundaries and consistent data validation.

Keep authentication accounts, parishioner identities and parish membership as distinct concepts.

## 15. Orthodox Metrics Integration Boundaries

Respect the following product responsibilities:

- OrthodoxPlatform.com — discovery, enrollment and sign-in entry.
- OM Journey — ChMS application and parish administration.
- OM Records — official sacramental records.
- OMAI — product entitlements and subscription administration.
- Keycloak — application authentication.
- FreeIPA — system authentication.
- OM Workshop — parish website publishing.
- OM Cemetery — burial and cemetery records.
- OM Pastoral Care — restricted pastoral services.
- OMBrain — governed intelligent assistance.

Do not duplicate existing product responsibilities.

Do not redesign infrastructure or move production services without explicit approval.

## 16. OMBrain Integration Readiness

Design each new functional domain so authorized actions can eventually be performed through OMBrain.

Examples include registering households, finding parishioners, organizing volunteers, preparing financial reports, scheduling events and guiding administrative workflows.

Expose clearly defined service interfaces and permission-controlled actions.

OMBrain must not bypass authorization or independently approve sensitive financial or ecclesiastical actions.

## 17. Demonstration Parish

Create a realistic, interconnected fictional Orthodox parish containing:

- 300 parishioners.
- 120 households.
- 12 ministries.
- 60 volunteers.
- 25 upcoming and historical events.
- 12 months of stewardship and financial activity.
- Parish facilities and assets.
- Maintenance assignments.
- Catechumens and visitors.
- Memorial requests.
- Parish council members.
- Sample authorized sacramental references.

The data should demonstrate realistic relationships between all functional areas.

Clearly label fictional records and keep demonstration data isolated from real parish records.

## 18. End-to-End Workflows

Implement and demonstrate these complete workflows:

1. Register a new parish family.
2. Import and reconcile an existing parish directory.
3. Create a ministry and assign volunteers.
4. Schedule a Divine Liturgy service team.
5. Organize a parish festival.
6. Record and reconcile Sunday contributions.
7. Generate annual contribution statements.
8. Submit and process a memorial request.
9. Send a targeted parish announcement.
10. Produce a monthly parish council report.
11. Submit and approve a member profile correction.
12. Connect a parishioner to an authorized sacramental record reference.

Every workflow must use functioning controls and persistent data. Avoid decorative buttons, disconnected screens and hardcoded dashboard statistics.

## 19. Implementation Method

Develop the application incrementally, starting with People & Households because the remaining ChMS capabilities depend upon that domain.

Proceed through stewardship, ministries, events, communications, Orthodox workflows and parishioner self-service.

Continue until the major product domains have functional implementations. Do not stop after producing a design proposal or static mockup.

Where an external dependency is unavailable, implement a clearly identified adapter or fictional demonstration workflow and document the outstanding production integration.

## 20. Deliverables

Provide:

- Updated working OM Journey application.
- Updated navigation and responsive layouts.
- Functional ChMS modules.
- Connected fictional parish dataset.
- Updated data model and architecture documentation.
- Existing-feature preservation report.
- Feature implementation matrix.
- Completed workflow verification.
- Outstanding integration requirements.
- Production-readiness gap assessment.
- Source code and implementation handoff.

Do not deploy to production or connect fictional workflows to live parish services without explicit authorization.

The resulting OM Journey should demonstrate a cohesive Orthodox Church Management System, not merely an expanded facilities management application.
