# Realm: workflow benchmark for OM Journey

*Manus AI · December 1, 2026*

Realm is a useful benchmark for connecting parish administration to parishioner participation. Its profiles, groups, giving, events, serving teams and follow-up processes operate within a shared church-management environment. OM Journey should borrow the continuity between these tasks, not Realm’s visual branding or its generic church terminology. The Orthodox adaptations below are proposed requirements for OM Journey, not claims about Realm’s native capabilities.[1]

## People, households and controlled self-service

Realm combines individual profiles with family relationships. Primary family adults can add family members and update their information. They can also manage family privacy, including field-level settings; changing another family member’s privacy triggers an email notification. Family relationships then support registration without repeatedly entering each person’s details.[2] [9]

The reusable concept is one person record with explicit household relationships and bounded self-service. For OM Journey, distinguish civil, preferred and baptismal names. Keep godparent and sponsor relationships separate from household membership. Support mixed-faith households and guardianship without treating a household role as proof of authority over every adult’s data. Parishioners should maintain contact information, while authorized parish staff control sacramental-register entries and corrections.

Realm’s privacy model is not a template to copy unchanged. Its help states that authorized users can still see protected profile information and that a logged-in person’s name and picture remain visible to other logged-in users. The church-wide directory option is unavailable for children under 18.[2] OM Journey should explicitly separate directory consent, household editing authority, clergy-only pastoral information and sacramental records; none should silently inherit access from another.

## Giving and finance as a connected but controlled lifecycle

Realm groups manual gifts into batches and supports reconciliation against expected amounts. Posting requires the Post Gifts permission, saves gifts to contributor records and prevents adding new gifts to that batch. Where contribution posting is available, the same action can create a general-ledger deposit with a deposit date, reference and description. Giving funds map to checking and income accounts.[3] [4] [5]

Borrow the movement from collection to reconciliation, authorized posting and financial reporting. Keep contributor-facing fund names distinct from internal account mappings. For OM Journey, support stewardship commitments alongside designated offerings for building work, outreach and other parish purposes. Keep event fees and merchandise separate from donations, and make any candle or memorial-offering classification explicit rather than assuming every receipt is deductible. Spiritual standing and sacramental access must not be derived from giving totals.

Realm Connect documents one-time and recurring giving where online giving is available.[6] This is a useful self-service pattern, but financial integration is conditional: Realm documents a Vanco merchant-account prerequisite, contribution-posting configuration and processing before online gifts reach the ledger. Exceptions can require manual entry.[3] [5] OM Journey should make pending, posted and exceptional states understandable instead of presenting payment submission as completed accounting.

## Serving teams and liturgical services

Realm distinguishes groups that gather from serving teams that make activities happen. Individual skills and interests support recruitment; roles can carry requirements such as age or a background check. Scheduling then connects people to roles and serving times. Published assignments can be accepted or declined, substitutes can fill gaps, and leaders can send messages and automatic reminders. Schedulers can see preferences, conflicts and recent serving history.[7] [8]

Borrow that complete sequence: express interest, assess eligibility, approve a role, schedule, confirm and resolve gaps. For OM Journey, apply it to readers, chanters, choir, altar servers, ushers, prosphora preparation and hospitality. Separate practical availability from clergy authorization and required training. An algorithm may suggest an available person, but it must not grant a liturgical role.

Anchor schedules to an Orthodox service calendar with parish-configured calendar usage, movable feasts and services such as Vespers, Matins and Divine Liturgy. Preserve the distinction between worship-service details and the teams serving at them. Realm’s reviewed schedule documentation establishes generic event and serving-time coordination, not Orthodox liturgical planning.[8]

## Events, registration and check-in

Realm registration can reuse family members, admit guests and collect custom questions. Events can be free or paid, with registration types and optional additional items. Setup links events to ministry areas, groups and calendars, and provides confirmations, reminders, capacity limits and mobile check-in.[9] [10]

Borrow a coherent registration journey for retreats, pilgrimages, parish meals, youth activities and educational events. For OM Journey, collect guardian permissions, transport needs and dietary requirements only where relevant. Present fasting-compatible meal options when the parish requires them. Distinguish an ordinary service listing from an event that needs registration; Divine Liturgy should not become a ticketed admission workflow by default.

Realm distinguishes recurring-group kiosks from registration-event kiosks and links check-in to attendance. It supports matching child and parent badges, but its documentation identifies a security-badge exception for named registration guests and says hidden groups cannot use check-in.[11] Borrow roster-aware check-in for church school and youth events, with explicit handling of guests and authorized pickup. Do not treat a badge alone as safeguarding, or attendance records as evidence of sacramental eligibility.

## Communications that follow the ministry context

Realm gives group and serving-team leaders consistent communication tools: inbox messages, opted-in text delivery, newsfeed posts and chat. Delivery follows member preferences. Group communications include parent and guardian contacts. Members without logins can still receive supported email communications, but they do not receive chat notifications.[12]

Borrow communication from the relevant roster, event or schedule instead of rebuilding recipient lists. OM Journey should support parish-language preferences and separate service changes, ministry coordination and pastoral messages. Include guardians appropriately for youth communications, while keeping confidential requests away from group feeds. Maintain a supported route for people who do not use an app; membership should not depend on adopting a digital account.

## Accountable follow-up without automating pastoral judgment

Realm Pathways organize visitor follow-up, education and training into defined steps with responsible leaders, permissions and notifications. Its product documentation describes predefined-step follow-up triggers and actions at activity completion. However, leader notification digests require the leader to enable them; administrators cannot do this on their behalf.[13] [14]

Borrow visible ownership and handoffs: an inquiry reaches a responsible person, a conversation leads to an appropriate next step, and unresolved administrative work remains visible. For OM Journey, use this structure for newcomer welcome, catechumenate coordination, baptism or chrismation preparation, marriage preparation and volunteer training. Clergy should control readiness decisions and pauses. Completion of a class, attendance target or checklist must not automatically authorize reception into the Church or participation in a sacrament. Do not turn confession into workflow notes.

Realm’s evidence supports connected operational patterns, not an already verified Orthodox model. Pathways documentation also distinguishes package-dependent leader access, so the full product surface should not be assumed to exist in every configuration.[13] This benchmark makes no pricing or comparative-performance claims and does not establish usability through signed-in testing.

## References

[1]: https://www.acstechnologies.com/realm/tools/ "Realm Church Management Tools"
[2]: https://help.acst.com/en/realm/how-to/profiles/manage-your-information/your-family "Realm Help: Your Family"
[3]: https://help.acst.com/en/giving/realm-giving/how-to/contribution-batches "Realm Giving Help: Contribution Batches"
[4]: https://help.acst.com/en/giving/realm-giving/how-to/contribution-batches/manual-stock-or-crypto-batches-and-gifts/post-open-batches "Realm Giving Help: Post Open Batches"
[5]: https://help.acst.com/en/accounting/guides/getting-started-with-accounting/giving-funds "Realm Accounting Help: Giving Funds"
[6]: https://help.acst.com/en/connect/connect-app-for-web-browsers/gifts-and-pledges "Realm Connect Help: Gifts and Pledges"
[7]: https://help.acst.com/en/realm/how-to/volunteer-management "Realm Help: Volunteer Management"
[8]: https://help.acst.com/realm/how-to/volunteer-management/schedules "Realm Help: Schedules"
[9]: https://help.acst.com/en/realm/how-to/registration-events "Realm Help: Registration Events"
[10]: https://help.acst.com/en/realm/how-to/registration-events/add-a-registration-event "Realm Help: Add a Registration Event"
[11]: https://help.acst.com/realm/how-to/check-in/kiosks/which-check-in-kiosk-do-you-need "Realm Help: Which Check-In Kiosk Do You Need?"
[12]: https://help.acst.com/connect/connect-app-for-web-browsers/communications/communication-for-leaders "Realm Connect Help: Communication for Leaders"
[13]: https://help.acst.com/en/realm/how-to/pathways "Realm Help: Pathways"
[14]: https://www.acstechnologies.com/realm/tools/pathways/ "Realm Product: Manage Workflows with Pathways"
