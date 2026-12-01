# Parish Data System: workflow benchmark for OM Journey

Parish Data System (PDS) is a useful benchmark for connecting household administration, stewardship, liturgical staffing, and parishioner self-service. It is not simply a Catholic product awaiting Orthodox terminology: ACS Technologies documents a Greek Orthodox setup developed with the Greek Orthodox Archdiocese of America, including feast-day presets, godparent relationships, chrismations, memorials, and parish governance reports. OM Journey should borrow the underlying workflows, not PDS’s visual branding or assume that Orthodox support is absent.[1]

## People, households, and enduring records

Church Office records families, individuals, and personnel, with contact details, sacraments, ministries, talents, and interaction history. Its Orthodox configuration links people across households, including godparents and godchildren, grandparents, and separated families. It also accommodates approximate dates and tracks saint names, memorials, and ecclesiastical divorces.[1] [2]

The reusable concept is a person record that belongs to a household without reducing every relationship to household membership. For OM Journey, distinguish residence, guardianship, pastoral relationships, and sacramental sponsorship. Support civil and baptismal names, preferred communication language, and jurisdiction-specific membership categories. Keep sensitive pastoral information separate from the directory and from routine administrative access. These are proposed adaptations, not claims about additional PDS capabilities.

PDS Sacramental Register links electronic entries to physical register volumes and pages. It can preserve sacramental information after ordinary records are deleted and accept an entry without creating a new family or member.[3] Borrow that separation between permanent ecclesiastical records and current parish participation. OM Journey should support baptism and chrismation as linked but distinct records, sponsor relationships, and parish-authorized corrections with provenance; it should not require today’s active household to preserve an older register entry.

## Giving and financial handoffs

Church Office maintains contribution histories and pledge-campaign progress. Abundant provides online, mobile, and text giving, with reports for online contributions and posting batches. The posting workflow lets staff review, filter, and exclude transactions, associate a memorial donation with a member or non-member honoree, and export batch totals for PDS Ledger or QuickBooks.[2] [7] [8]

This is a useful giving-to-records-to-accounting pattern, but not evidence of an automatic real-time accounting pipeline. PDS Ledger is a separate accounting module that extracts contributions, maintains a chart of accounts, and supports budget export, review, and re-import. PDS’s Orthodox offering also documents a National Chart of Accounts.[1] [9] OM Journey should distinguish stewardship pledges, fulfilled gifts, restricted appeals, memorial gifts, and facility charges. Retain the donor, fund, honoree, receipt, and accounting-batch relationships without treating all money received as the same transaction type.

The posting help documents pending, insufficient-funds, and error states. It also warns that a previously imported gift may reappear if its activity changes, despite duplicate checks based on date, amount, and activity.[8] Borrow visible transaction states and staff review, not an assumption that every imported row is a new settled gift. PDS also documents good-standing and election reports; OM Journey should make jurisdictional governance rules explicit and keep clergy determinations separate from a simple donation-total calculation.[1]

## Volunteers and liturgical services

Ministry Scheduler models service types with different required staffing, minister availability, classifications, family serving groups, rotation, and direct assignments. Assignment-count reports help staff review distribution. Its Minister Web App lets volunteers accept or decline assignments and pick up open assignments.[10] Borrow the full loop from service requirements to assignment, response, vacancy, and coordinator follow-up—not just a published roster.

For OM Journey, use Orthodox service types such as Divine Liturgy, Vespers, and Matins, with role-specific requirements for readers, chanters, choir members, altar servers, and hospitality teams. Make language capability and local clergy approval relevant where appropriate, rather than rotating every person interchangeably. PDS’s background-check integration records screening dates, history, follow-up, and renewals with restricted staff access.[11] Reuse that clearance lifecycle for youth-facing ministries, while keeping screening eligibility distinct from liturgical authorization. The reviewed pages do not establish that PDS automatically blocks scheduling when clearance expires.

## Events, attendance, and check-in

Facility Scheduler connects recurring events to rooms, equipment, setup and cleanup requirements, conflict alerts, confirmations, reminders, and facility fees. Events can be published to web or Google calendars and uploaded to Parish Life.[12] [13] The important concept is an event with operational requirements, not a calendar entry alone.

There is a documented handoff limitation: edits made to an uploaded event in Parish Life do not return to Facility Scheduler.[13] Parish Life also supports service registration or planned attendance, but its FAQ says changing Mass information resets attendance totals. Church Office lists attendance tracking; these sources do not establish a child check-in kiosk, identity-label printing, or authorized-pickup workflow.[2] [4] [6] OM Journey should distinguish an invitation, registration, actual attendance, and child handoff instead of treating them as one status.

An Orthodox adaptation would connect a feast or memorial service to required ministers, room preparation, and announcements. Meal events can carry fasting-related catering requirements under local parish rules. A memorial request could link the deceased person, family contacts, service date, staffing, and donor acknowledgments. This proposed connected workflow extends PDS’s documented memorial and event concepts; the sources do not demonstrate that exact end-to-end automation.[1] [8] [12]

## Communications and parishioner self-service

Church Office can email or text families, members, and personnel, generate welcome and anniversary letters or financial statements, and record emails, letters, calls, and visits.[2] Borrow communication from a relevant record or selected group, followed by an interaction history. For OM Journey, name-day messages, newcomer follow-up, sponsor communication, memorial reminders, and bilingual service notices should use parish-approved templates and audience rules rather than generic bulk messaging.

Parish Life brings profile updates, new-family registration, a directory, announcements, service times, calendars, giving, and contribution history into a mobile-friendly portal.[4] Incoming additions and edits enter a staff synchronization process: staff review matches and field differences, choose values, or hold changes with “Skip For Now.”[5] This reviewed self-service loop is particularly reusable for keeping household data current without unrestricted overwrites.

Privacy needs more precision than a single public/private switch. PDS’s FAQ says administrators and family members can see family giving information, while other parishioners see only shared contact details. Upload guidance also notes that names appear in the directory before members share contact information.[6] [14] OM Journey should separate directory consent from portal access, allow safe exceptions for separated households, and give ministry leaders contact access without automatically exposing giving. The benchmark is staff-reviewed data maintenance plus useful member self-service; it is not a reason to copy broad household or administrator visibility unchanged.

*Prepared by Manus AI. Official public product and help documentation reviewed December 1, 2026; no live account testing or pricing assessment.*

## References

[1]: https://www.acstechnologies.com/parish-data/ministries/greek-orthodox/ "PDS Greek Orthodox features and frequently asked questions"
[2]: https://www.acstechnologies.com/parish-data/tools/church-office/ "PDS Church Office product capabilities"
[3]: https://www.acstechnologies.com/parish-data/tools/sacramental-register/ "PDS Sacramental Register and permanent record preservation"
[4]: https://www.acstechnologies.com/parish-data/tools/parish-life/ "PDS Parish Life parishioner portal"
[5]: https://help.acst.com/pds/church-office/church-office-user-guide/synchronize-your-data/sync-with-parish-life/verify-changes-from-parish-life "Verify Changes from Parish Life"
[6]: https://help.acst.com/en/pds/parish-life/parish-life-faqs "Parish Life FAQs on privacy, giving, and attendance"
[7]: https://help.acst.com/en/pds/church-office/church-office-user-guide/abundant-for-pds-church-office "Abundant for PDS Church Office"
[8]: https://help.acst.com/en/pds/church-office/church-office-user-guide/funds-and-contributions/contribution-quick-posting/post-egiving "Post eGiving: review, memorial donations, and transaction states"
[9]: https://www.acstechnologies.com/parish-data/tools/general-ledger/ "PDS Ledger accounting and budget workflows"
[10]: https://www.acstechnologies.com/parish-data/tools/ministry-scheduler/ "PDS Ministry Scheduler assignments and Minister Web App"
[11]: https://www.acstechnologies.com/parish-data/tools/background-checks/ "PDS Background Checks and Safe Environment history"
[12]: https://www.acstechnologies.com/parish-data/tools/facility-scheduler/ "PDS Facility Scheduler events, resources, and fees"
[13]: https://help.acst.com/pds/facility-scheduler/facility-scheduler-user-guide/events/upload-events-to-parish-life "Upload Events to Parish Life and one-way editing limitation"
[14]: https://help.acst.com/pds/church-office/church-office-user-guide/synchronize-your-data/sync-with-parish-life/update-member-information "Update Member Information in Parish Life and directory consent"
