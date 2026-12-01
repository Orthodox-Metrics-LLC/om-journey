# Tithely/Breeze workflow benchmark for OM Journey

*Manus AI · 1 December 2026*

Tithely/Breeze offers OM Journey a useful pattern: keep the person record central, then let staff act on the same people from forms, attendance, giving reports, and follow-up queues. Its reusable value is this continuity of work, not its visual branding. Breeze is now branded Tithely Church Management, with giving and church management presented as a unified platform. The official migration FAQ still describes phased migration for existing accounts, so detailed Breeze help behavior should not be assumed identical across every account or version.[1] [2] [3]

## People and households

Breeze family roles drive directory ordering, mailing labels, searches, and giving-statement formatting rather than precise kinship. The five built-in roles cannot be extended; other relationships require custom profile fields. Independent adults may need separate family units to receive separate statements, and unassigned roles can omit a person's name from a household statement.[4]

**Borrow the linked household view, not the coupling of household and tax identity.** OM Journey should distinguish residence, legal guardianship, directory presentation, and giving-statement grouping. Add explicit godparent/sponsor relationships independently of households, and distinguish civil, preferred, and baptismal names. Catechumen and sacramental records should be structured records with provenance and clergy-controlled confirmation, not merely household labels or editable membership tags. These are proposed Orthodox adaptations, not documented Breeze capabilities.

## Giving and finance

Breeze pledges belong to campaigns and specify a person, date range, and eligible funds. Matching contributions count toward fulfillment; pledges can include a whole family or be individual. Progress statements can include people who pledged but have not given. This supports a useful stewardship cycle from commitment through recorded gifts to a statement without treating the commitment as a payment.[5]

Breeze explicitly positions itself as donor management rather than a general ledger. Its guidance separates individual donation records from fund totals transferred to accounting. In-person receipts reconcile through batches, while online receipts reconcile through transfer history; online giving batches do not necessarily match bank transfers.[6] The legacy Tithely Giving integration adds fund mapping and sync history, but does not sync pledge-definition data and warns that duplicate integration setup produces duplicate records.[7]

**Borrow the commitment-to-gift-to-statement trail and the reconciliation boundary.** OM Journey should support parish stewardship, building appeals, and charitable funds with separate permissions for finance staff and clergy. Distinguish donations from event fees and other receipts; do not infer deductibility from a fund name. Separate parish affiliation, sacramental access, and pastoral care from pledge fulfillment. Maintain clear gross, fee, net, and deposit relationships, with reviewed exceptions rather than silently assigning unmapped receipts to a generic fund.

## Volunteers and services

Breeze supports staff-assigned roles with recurrence and potential-conflict warnings, alongside invitation-based sign-up for selected roles and dates. Invitations are person-specific rather than publicly shareable sign-up links. Role reminders can request an RSVP, target nonresponders, and provide a blockout-date link.[8] [9] [10] Tithely service planning links an event's plan to volunteer roles; its documented music workflow uses song details, cues, files, and links.[11]

**Borrow both assignment and invitation modes, plus role ownership and availability.** For OM Journey, distinguish clergy-approved liturgical roles from open hospitality or festival shifts. Choir, reader, altar-server, and prosphora schedules need appropriate approval and training states, not merely available names. Replace the song-first planning model with approved service templates for Vespers, Orthros, Divine Liturgy, and feast services, linking readings, tones, chant resources, and local instructions. Parish calendar practice and movable feasts should guide recurrence; a repeated Sunday schedule is insufficient for Holy Week. Scheduling coordinates participation but must not imply authority to alter the service.

## Events and check-in

The current product describes a central calendar with rooms and resources connected to service planning, check-in, and team scheduling.[12] Breeze's check-in guide links classroom tags to event eligibility, supports adding people at check-in, and documents labels containing allergy information, parent contacts, and matching child/parent pickup codes.[13]

**Borrow the event-to-roster-to-attendance connection and supervised child pickup.** Adapt it for church school, retreats, youth activities, and festival shifts, with guardian authorization independent of household membership. Allergy and custody information should be available only to appropriate staff, not exposed in public directories or unnecessarily printed on labels. Ordinary worship attendance should remain an optional pastoral signal, never a sacramental eligibility score. A check-in count does not establish participation in Communion or another sacrament.

## Communications and self-service

Breeze's Action Panel works from people, tags, event attenders, contribution reports, and form results. It supports email, text, exports, and bulk profile actions without rebuilding the audience elsewhere.[3] Email offers personalization and scheduled sending, with recipient addresses hidden by default; replies go to the sender's external mailbox.[14] The documented Breeze SMS tool is one-way and US-only. Its profile-level “Do Not Text” setting blocks group texts but not individual texts or volunteer reminders, whereas carrier-level STOP blocks all Breeze texts.[15]

Member access is role-limited: individuals can view or update their own information and optionally see giving, attendance, groups, and volunteer availability. Account access is explicitly different from church membership. Directory visibility uses tags and field-level permissions.[16] [17]

**Borrow audience selection in context and a restricted personal portal.** OM Journey should offer language preferences, name-day notices, parish-calendar subscriptions, household corrections, statements, and volunteer availability. Directory inclusion should be opt-in with field-specific visibility. Parishioners may request sacramental-record corrections, but should not directly certify or overwrite them. Use clear channel consent and a reliable route for replies; do not reproduce the documented ambiguity between group-text suppression and reminder delivery. Keep sensitive pastoral matters out of mass-message audiences.

## Connected workflows

Breeze can auto-tag form respondents whose submissions are connected to profiles. These tasks run hourly after initial setup, and removal-enabled tags become locked against manual changes.[18] Follow-up templates provide a default owner and deadline, reassignment, completion, and optional notes. Notifications can allow completion directly from email without login.[19] Attendance can trigger first-visit follow-ups, and newer documentation describes progressions in which completing a step advances the person and triggers the next task or message.[20] [21]

**Borrow accountable handoffs rather than automatic spiritual status changes.** A proposed OM Journey path is inquiry form → identity review → welcome assignment → priest meeting → catechumen preparation → clergy-confirmed sacramental record. Church-school registration can similarly connect a guardian, class roster, consent, and staff follow-up. Tasks need owners, deadlines, visible exceptions, and the ability to pause. Tags can route work, but completing a task must not itself certify baptism, chrismation, or reception into the Church. Sensitive clergy tasks should require authenticated access rather than expose pastoral details through login-free email completion.

## References

[1]: https://get.tithe.ly/breezechms "Breeze ChMS is now Tithely Church Management"
[2]: https://support.breezechms.com/hc/en-us/articles/34325597618711-Tithely-3-0-FAQ "Tithely 3.0 FAQ"
[3]: https://support.breezechms.com/hc/en-us/articles/360007418394-Using-the-Action-Panel "Using the Action Panel"
[4]: https://support.breezechms.com/hc/en-us/articles/360001160753-Using-Family-Roles "Using Family Roles"
[5]: https://support.breezechms.com/hc/en-us/articles/360001278753-Managing-Pledges "Managing Pledges"
[6]: https://support.breezechms.com/hc/en-us/articles/360002437053-Using-an-Accounting-System-General-Ledger-with-Breeze "Using an Accounting System or General Ledger with Breeze"
[7]: https://help.tithe.ly/hc/en-us/articles/6762475781783-Tithely-Giving-to-Breeze-ChMS-Integration "Tithely Giving to Breeze ChMS Integration"
[8]: https://support.breezechms.com/hc/en-us/articles/360022466753-Volunteer-Management-Assign-Mode "Volunteer Management - Assign Mode"
[9]: https://support.breezechms.com/hc/en-us/articles/360022586233-Volunteer-Management-Invite-Mode "Volunteer Management - Invite Mode"
[10]: https://support.breezechms.com/hc/en-us/articles/360034343693-Volunteer-Management-Reminders "Volunteer Management Reminders"
[11]: https://support.tithe.ly/hc/en-us/articles/31012763609751-Tithely-for-Service-Planning "Tithely for Service Planning"
[12]: https://www.breezechms.com/ "Breeze official product overview"
[13]: https://support.breezechms.com/hc/en-us/articles/360001474993-Setting-Up-Check-In-at-Your-Church "Setting Up Check In at Your Church"
[14]: https://support.breezechms.com/hc/en-us/articles/360001145134-Emailing-a-Person-or-Group "Emailing a Person or Group"
[15]: https://support.breezechms.com/hc/en-us/articles/360001145594-Texting-People "Texting People"
[16]: https://support.breezechms.com/hc/en-us/articles/360001323733-Allowing-Members-to-Have-an-Account-in-Breeze "Allowing Members to Have an Account in Breeze"
[17]: https://support.breezechms.com/hc/en-us/articles/360002438413-Online-Directory-with-Member-Access "Online Directory with Member Access"
[18]: https://support.breezechms.com/hc/en-us/articles/360009107434-Auto-Tagging-Form-Respondents "Auto-Tagging Form Respondents"
[19]: https://support.breezechms.com/hc/en-us/articles/360001310793-Follow-Ups "Follow Ups"
[20]: https://support.breezechms.com/hc/en-us/articles/360006051174-Creating-Automatic-Follow-Ups-for-New-Attenders "Creating Automatic Follow Ups for New Attenders"
[21]: https://support.breezechms.com/hc/en-us/articles/43683826059031-Automating-Multi-Step-Follow-Up-Progressions "Automating Multi-Step Follow-Up Progressions"
