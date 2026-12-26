# Discovery note: Dellivery NDR Rescue pilot

24 Dec 2026, revised 25 Dec. Sources: client brief, kick-off call, 2,000 pilot NDR events, 300 sample conversations, TMS sandbox.

## The problem and today's process

About 18% of cash-on-delivery shipments fail on the first attempt. Each one that goes back to the brand (RTO) costs it INR 150 to 200 in freight, and brands are leaving Dellivery over it. Most failures need one short conversation: a new time, a correct address, or paying online.

Today the courier reports the failure (NDR) in the TMS. The desk calls from a spreadsheet and reaches about 35%, usually after the courier has marked the shipment for return. Of the 2,000 pilot failures, the courier could not reach 757 customers, 462 had a wrong or incomplete address, 270 asked for another day, 266 refused and 245 had no cash ready; 1,015 were already second attempts. Last quarter a vendor repeated a reschedule, and the courier got the same shipment twice in one run.

## Users

- **Customer:** a quick fix in their own language, without a phone call.
- **NDR desk, 40 people (lead: Fatima):** only the cases that need a person, with the history.
- **Head of Last-Mile Operations (Ritu Malhotra):** fewer returns, and proof for finance.
- **TMS team (Karan):** at most 30 calls a minute, and no courier booked twice.
- **Brands and couriers** do not use it, but feel it: fewer parcels come back, and each run has a reason.

## In scope

Safe writes came first: one double booking costs the client's trust.

- Find every NDR: the webhook for speed, polling because the webhook drops events.
- Open a chat that fits the failure reason, in English, Hinglish, Hindi or Tamil.
- Agree one outcome, read it back, act only on a yes: new day and time, corrected address (house number, landmark, pincode checked), online payment, or return.
- Write it to the TMS exactly once, also when the TMS fails half-way.
- One reminder, then the desk. A console with chats, timeline, takeover and numbers.
- STOP is final. No promises. No names, numbers or addresses to an AI provider.

## Out of scope

- Real WhatsApp and phone calls: an approved number and templates take weeks. The pilot uses a web chat, and its link has to reach the customer by SMS from Dellivery's own sender (question 7; not built). Until then "Reached" cannot be measured.
- Taking payments (the TMS sends the link), refunds, disputes about who ordered: brands decide.
- Courier routing, and times narrower than morning, afternoon or evening: the TMS has no others.
- Changing an outcome that is already written: the TMS would add a second run, so a person decides.

## Success metrics

The first two rows need Dellivery's delivery scans, because the sandbox never delivers. We need them as a daily file (AWB, delivered or returned, date) from the first pilot day, so that week 1 can be read in week 2; the client names who sends it (question 6). The console measures the other six. We read the 31% as a share of failed shipments, since only 18% fail at all; the target is for week 4. Why 10 more per 100: 7 fewer returns per 100 failures, if 70% of re-attempts succeed, takes 10 more rescues. And at least 30 whatever the desk reaches: over 50 of 100 reply, and in the 300 sample chats six in ten ended in a rescue.

| Metric | Measured as | Today | Target |
| --- | --- | --- | --- |
| RTO rate | Returned, of failed shipments | 31% | Under 24% |
| Re-attempt success | Delivered, of re-attempts booked | Unknown | Over 70% |
| First contact | Within 30 min of the failure; by 8 am if we may not write at night (question 4) | Often after the return is marked | Every NDR |
| Reached | Customer replied, of those contacted | 35%, by phone | Over 50% |
| Rescued | New time, address or online payment, per 100 failures | Unknown | Desk + 10, at least 30 |
| Time to resolve | Median of the resolved, failure to outcome written | Unknown | Under 2 hours |
| Cost per rescue | Model and messages, per rescued | Unknown | Under INR 10 |
| Double bookings | Courier runs beyond one per NDR | 1 known | Zero |

## Pilot cohort and comparison

- **Volume.** The ten brands in the pilot data: 2,000 failures from 12 to 16 December, about 400 a day. We assume that the pilot brings the same.
- **Week 1, side by side.** By the last two digits of the AWB, half go to the agent and half to the desk as today. So brand, city and reason are alike on both sides. The split is built (`DESK_SHARE_PCT=50`), and the Numbers page shows both sides.
- **The desk's baseline.** For its half the desk records each outcome in the console, and notes per AWB: first call, reached or not. That fills "Unknown" above.
- **Enough to tell?** Five days give about 1,000 failures a side. Chance alone moves a share by some 4 points, so 10 more per 100 would show.
- **Weeks 2 to 4.** The desk keeps one in ten, so a new season cannot pass for our result.

## Risks

- **A courier goes for nothing:** we write only after the customer's yes to a read-back.
- **A retry books twice:** the key is saved before sending and reused; we check later.
- **The TMS is down:** we say "noted", not "booked", and retry. The desk sees it.
- **An unapproved promise:** every sentence is a fixed template. The model only reads.
- **Personal data leaves Dellivery:** text is masked for the model; addresses are never sent.
- **Consent and retention (DPDP Act):** open. Legal decides on what basis we write, and when chats are deleted.
- **A message is misread:** the read-back catches it; three misses and a person takes over.
- **The desk is flooded:** each handover has a reason; we fix the biggest first.

## To confirm in week 1

1. Is a corrected address enough for the next run, or does it need a booking too?
2. When does the desk take over? We remind after 2 silent hours and hand over after 2 more, so 4 in all.
3. After which attempt does the courier return a parcel? We book any that the TMS accepts.
4. May we write at night? 45% of the sandbox failures were logged then. We assume yes.
5. Is the 31% RTO a share of failed or of all COD shipments? Our target rests on the first reading.
6. Who sends us the daily delivery scans, and from which day?
7. Which SMS sender and approved template can carry the chat link?
