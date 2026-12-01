# Parish Data System research notes

Official product overview: https://www.acstechnologies.com/parish-data/
PDS is ACS Technologies parish-management software designed for Catholic parishes and dioceses. Realm is explicitly a separate fully web-based option; do not attribute Realm features to PDS.

Church Office user guide: https://help.acst.com/en/pds/church-office/church-office-user-guide
Separates family records from individual member records. Family records include status, addresses, photos, financial activity; funds track donations, gifts, pledges, payments, charges and refunds. Reports include Easy Lists, letters and envelopes.

Official tools archive: https://www.acstechnologies.com/parish-data/products/tools/
Facility Scheduler supports recurring events, rooms/equipment, setup/cleanup requirements, conflict alerts, web/Google calendar publication, confirmations, reminders and facility fee tracking. eGiving uses Abundant and Vanco; Parish Life links to Give Now and contribution history. Sacramental Register retains sacramental information on deleted records, can add entries without a new family/member, links physical volume/page and synchronizes with Office programs. Background checking uses Verified First and role-restricted Safe Environment history and renewal/follow-up tracking. Product navigation explicitly contains a Greek Orthodox ministry page; inspect before drawing adaptation conclusions.

Dedicated Church Office: https://www.acstechnologies.com/parish-data/tools/church-office/
Tracks ministries/talents, attendance, interaction history (email, letters, calls, visits), customizable reports, pledges/contributions. Includes user privileges and user activity log.

Parish Life: https://www.acstechnologies.com/parish-data/tools/parish-life/
Self-update profile and privacy settings, new-family registration, directory, announcements, Abundant giving/history, Google calendar, Mass times and registration. Staff synchronize portal changes to Church Office.

Ministry Scheduler: https://www.acstechnologies.com/parish-data/tools/ministry-scheduler/
Service types/required staffing; availability, classifications, rotation, direct assignment, family serving groupings; assignment-count reports. Minister Web App allows accept/decline and open assignment pickup.

Greek Orthodox: https://www.acstechnologies.com/parish-data/ministries/greek-orthodox/
Material finding: PDS already documents a Greek Orthodox setup and partnership with GOARCH. Orthodox presets include feast days and saint names; relationships cover godparents/godchildren, multi-generation and separated households; records include Chrismations, Memorials, Ecclesiastical Divorces; member good-standing/election reports; Ledger National Chart of Accounts and separate what-if sample database. Church Office quick-posting generates import file for QuickBooks or PDS Ledger. Do not frame PDS as exclusively Catholic or imply Orthodox support is absent. Do not repeat vendor superlatives or pricing.

Parish Life FAQs: https://help.acst.com/en/pds/parish-life/parish-life-faqs
Public/private contact controls; admins and family members have access to family giving data. General portal administrators are broad-access, not proof of fine-grained financial RBAC. Updating Mass information resets planned attendance totals. FAQ says Parish Life included with OnDemand, but no pricing to be reported; release notes say desktop available from October 2022, so do not imply OnDemand-only.

Parish Life release notes: https://help.acst.com/en/pds/parish-life/release-notes
Greek Orthodox version shows Liturgical Services from April 2023. Facility Scheduler upload to portal from May 2022. Portal supports uploaded PDF letters/statements.

Member update help: https://help.acst.com/pds/church-office/church-office-user-guide/synchronize-your-data/sync-with-parish-life/update-member-information
Staff review incoming edits, can skip for now, select record upload list. Member names appear in directory on upload; other contact fields await user sharing. Explicit permission recommendation for publishing names.

Event upload help: https://help.acst.com/pds/facility-scheduler/facility-scheduler-user-guide/events/upload-events-to-parish-life
Events upload to portal and may be copied to personal calendar. Portal admin edits do NOT propagate back to Facility Scheduler. Strong limitation for connected-workflow design.

Ledger: https://www.acstechnologies.com/parish-data/tools/general-ledger/
Separate accounting module extracts Church/Formation Office contributions; chart of accounts, cash/accrual, actual/budget comparison, budget spreadsheet export/review/import. Do not imply payment-to-ledger flow automatically real time.

Change verification: https://help.acst.com/pds/church-office/church-office-user-guide/synchronize-your-data/sync-with-parish-life/verify-changes-from-parish-life
Review additions/member updates against matches, make field selections, Skip For Now preserves pending changes, sync and optionally upload retained office values back to portal. Reusable concept: member-proposed change queue with staff review, not unrestricted overwrite.

Post eGiving: https://help.acst.com/en/pds/church-office/church-office-user-guide/funds-and-contributions/contribution-quick-posting/post-egiving
Batch review/filter/exclusion; duplicate detection compares date/amount/activity but edited gifts can reappear; attach memorial donor transaction to member or non-member honoree; export batch totals for Ledger/QuickBooks; pending, insufficient-funds and error statuses. Do not confuse initiation/import with confirmed payment.

Abundant help: https://help.acst.com/en/pds/church-office/church-office-user-guide/abundant-for-pds-church-office
Online/mobile/text and activity forms, import contributions, giving-by-date and batch-number reports; scheduled gifts, pending transactions and deposited batches described.
