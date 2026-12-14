# Partner verification policy

This is the standard operating procedure for the team that reviews businesses applying to Okoa Partner. A partner
receives jobs and appears in the driver directory **only** after approval. Drivers rely on our verified badge when
letting a stranger work on their car at the roadside, so when in doubt, ask for more information rather than approve.

## 1. Documents by business type

Required documents must all be approved before the business can be approved. Optional documents speed up review and
are shown to staff, not to drivers.

| Business type      | Required                                                                                        | Optional                                      |
| ------------------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Mechanic / Garage  | National ID, Profile photo, Trading licence, Business premises photo                            | Trade certificate, Business registration, TIN |
| Tow truck          | National ID, Profile photo, Driving permit, Vehicle logbook, Vehicle insurance, Tow truck photo | Trading licence, Business registration, TIN   |
| Fuel station       | National ID, Profile photo, Trading licence, Petroleum licence, Business premises photo         | Business registration, TIN                    |
| Spare parts dealer | National ID, Profile photo, Trading licence, Business premises photo                            | Business registration, TIN                    |
| Tyre service       | National ID, Profile photo, Trading licence                                                     | Business premises photo                       |
| Auto electrician   | National ID, Profile photo, Trading licence                                                     | Trade certificate, Business premises photo    |
| Car wash           | National ID, Profile photo, Trading licence, Business premises photo                            | Business registration, TIN                    |

The list is defined in `packages/shared/src/providers.ts`; update this table when it changes.

## 2. Review steps

Work the **Verification** queue in the console oldest first. For each application:

1. **Read the business panel.** Owner name, account phone, address, map location, services, hours.
2. **Review every document** against the acceptance criteria below. Approve it, or reject it with a message the
   partner can act on. Use the quick reasons where they fit and add detail if needed.
3. **Cross-check.** The owner's name must match across the National ID and the licences (allow for name order and
   middle names). Business names should match the licence and the signage in the premises photo.
4. **Check the location.** Open the map link. The pin should be at or next to the address given; a pin in the middle of
   a lake or at the Okoa office is a send-back.
5. **Call the account phone.** Confirm the owner applied, the business is real and operating, and the hours are right.
   Note anything unusual in the decision message.
6. **Decide** (see section 4).

Target: a decision within **one working day** of submission.

## 3. Acceptance criteria

| Document                | Accept when                                                                                                            | Typical reasons to send back                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| National ID / passport  | Whole card visible, readable, not expired; face visible; name matches the owner name on the profile.                   | Blurred, cut off, expired, someone else's ID, screenshot of a photo. |
| Profile photo           | Recent, clear photo of the owner's face, no sunglasses or filters. Drivers see this photo.                             | Logo instead of a face, group photo, very dark.                      |
| Trading licence         | Issued by KCCA or the relevant local authority, for this business, current year.                                       | Previous year's licence, different business name, unreadable stamp.  |
| Petroleum licence       | Current operating licence for petroleum retail at this site.                                                           | Expired, for another site.                                           |
| Business premises photo | Shows the workshop, shop or station with readable signage matching the business name.                                  | Inside shot with no signage, stock photo, a different business.      |
| Driving permit          | Valid permit with a class that covers the tow truck.                                                                   | Wrong class, expired.                                                |
| Vehicle logbook         | Logbook for the tow truck; plate matches the truck photo. If not in the owner's name, ask for an authorisation letter. | Plate mismatch, unreadable.                                          |
| Vehicle insurance       | Current insurance for the tow truck (sticker or certificate); plate matches.                                           | Expired, different plate.                                            |
| Tow truck photo         | Whole truck visible with the number plate readable.                                                                    | Plate not visible, a different vehicle.                              |

Write rejection messages to the partner, in plain language: what is wrong and what to upload instead. They appear
word-for-word in the partner app.

## 4. Decisions

| Decision            | When                                                                                          | Effect                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Approve**         | Every required document approved, checks in section 2 passed.                                 | Partner is notified, appears in the directory, can go online for jobs.                         |
| **Ask for changes** | Something can be fixed by the partner (usually after sending back one or more documents).     | Partner sees the message and the documents to replace, then resubmits. Goes back in the queue. |
| **Reject**          | Fraud or impersonation suspected, business not real, or the partner cannot meet requirements. | Application closed. Partner sees the message. Requires a reason.                               |
| **Suspend**         | After approval: complaints, safety concern, fraud, expired licence or insurance not renewed.  | Taken offline immediately and hidden from drivers. Requires a reason.                          |
| **Reinstate**       | The issue that led to suspension is resolved.                                                 | Partner can go online again.                                                                   |

Every decision and document review is recorded with the staff member's name, time and message. Never share another
partner's documents or details with anyone outside the team.

## 5. Field visits

Garages, fuel stations and parts dealers get a field visit within 30 days of approval during the pilot (a photo of the
premises with the officer present, and a short check of tools and safety). Tow operators are visited before approval
where possible. Record the outcome in the decision message or partner notes.

## 6. Ongoing checks

- **Expiring documents.** Trading and petroleum licences are renewed yearly; tow insurance as it expires. Partners can
  upload a new version at any time from the app; the new document goes into the queue as "to review".
- **Quality signals.** Review a partner when their average rating falls below 3.5 after at least 10 jobs, when they
  cancel accepted jobs repeatedly, or on any safety complaint. Suspend first if there is a safety risk.
- **Re-verification.** Every approved partner is re-checked annually.

## 7. Data protection

Documents contain personal data. Only verification and support staff have console access; access is through
individual accounts, never shared. Files are stored privately and only viewed through short-lived links. Rejected and
superseded documents are kept for audit for the retention period set in the privacy policy, then deleted. Handle all
data in line with Uganda's Data Protection and Privacy Act, 2019.
