# Discovery note: Dellivery NDR Rescue pilot

24 Dec 2026, revised 25 Dec. Sources: client brief (Ritu Malhotra, Head of Last-Mile Operations), kick-off call, 2,000 pilot NDR events, 300 sample conversations, TMS sandbox.

## The problem

About 18% of cash-on-delivery shipments fail on the first attempt. Each one that goes back to the brand (RTO) costs it INR 150 to 200 in freight, and brands are leaving Dellivery over it. Most failures need one short conversation: a new time, a correct address, or paying online. Today it comes too late or not at all. In the pilot data 1,015 of the 2,000 failures are already second attempts.

## Users

| User | What they need |
| --- | --- |
| Customer | A quick way to fix the delivery, in their own language, without a phone call |
| NDR desk, 40 people (lead: Fatima) | Only the cases that need a person, with the history in front of them |
| Head of Last-Mile Ops (Ritu) | Fewer returns, proof of it, and a cost per rescue that finance accepts |
| TMS team (Karan) | A client that keeps to 30 calls a minute and never books a courier twice |

## Today's process

1. The courier reports a failed delivery (NDR) in the TMS.
2. The desk calls customers from a spreadsheet and reaches about 35% of them.
3. By then the courier has usually marked the shipment for return.
4. Retries are not safe: last quarter a vendor repeated a reschedule, and the courier got the same shipment twice in one run.

## In scope

- Find every NDR: the webhook for speed, polling because the webhook drops events.
- Open a chat within 30 minutes, fitted to the failure reason and the courier's remark, in English, Hinglish, Hindi or Tamil.
- Agree one outcome, read it back, and act only on a yes: new day and time, corrected address (house number, landmark, pincode checked), online payment, or return.
- Write it to the TMS exactly once, also when the TMS fails half-way.
- One reminder, then the desk. A console with every chat, its timeline, takeover and the numbers below.
- STOP is final. No promises. No names, numbers or addresses to an AI provider.

## Out of scope

- Real WhatsApp and real phone calls. The pilot uses a web chat and a simulated call.
- Taking payments (the TMS sends the link), refunds, compensation, disputes about who ordered.
- Courier routing, and times narrower than morning, afternoon or evening.
- Changing an outcome that is already written. That goes to the desk.

## Success metrics

| Metric | Measured as | Today | Target |
| --- | --- | --- | --- |
| RTO rate | Returned, over failed shipments of the pilot brands | 31% | Below 24% in 4 weeks |
| Re-attempt success | Delivered at the next attempt, over re-attempts booked | Unknown | Above 70% |
| Contact in 30 min | First message within 30 minutes of the failure | 35%, late | Every NDR |
| Rescued | New time, address or online payment confirmed, over contacted | Unknown | 10 more per 100 than the desk |
| Time to resolve | Median from the failed attempt to the outcome written | Unknown | Under 2 hours |
| Cost per rescue | Model and message cost, over rescued | Unknown | Under INR 10 |
| Double bookings | Courier runs beyond one per NDR | 1 known | Zero |

The 31% must be a share of failed shipments, since only 18% fail at all. Why 10 more per 100: 7 fewer returns per 100 failures, if 70% of re-attempts succeed, takes 10 more rescues. On 1,000 failures that saves the brands INR 10,500 to 14,000 in freight. The sandbox never delivers anything, so the first two rows need Dellivery's delivery scans. The console measures the other five.

## Pilot cohort and comparison

- **Brands and volume.** The ten brands in the pilot data (Mamaearth to The Souled Store): 2,000 failures from 12 to 16 December, so about 400 a day and 33 to 46 per brand. We assume that the pilot brings the same.
- **Week 1, side by side.** By the last digit of the AWB, half of the failures go to the agent and half to the desk, who work as today. So brand, city and reason are alike on both sides. Filtering the feed this way is still to be built.
- **The desk's baseline.** For its half the desk notes, per AWB in its spreadsheet: time of the first call, reached or not, outcome, time saved. That fills "Unknown" above with the same definitions. Returns and deliveries come from the scans, for both halves.
- **Enough to tell?** Five days give about 1,000 failures a side. Chance alone then moves a share by some 4 points, so 10 more per 100 would show.
- **Weeks 2 to 4.** The agent takes nine in ten and the desk keeps one in ten, so a change of season or brand mix cannot pass for our result.

## Risks

| Risk | What we do |
| --- | --- |
| A courier goes for nothing | Nothing is written before the customer's yes to a read-back |
| A retry books twice | The key is saved before sending and reused; each write is checked again two minutes later |
| The TMS is down | The customer is told that it is noted, not booked; the write is retried and the desk sees it |
| An unapproved promise | Every sentence is a fixed template. The model only reads, it never writes to a customer |
| Personal data leaves Dellivery | Text is masked before the model sees it; addresses are never sent |
| Consent and retention (DPDP Act) | Open: Legal decides on what basis we write first, and when chats are deleted |
| A message is misread | The read-back catches it; three misses and a person takes over |
| The desk is flooded | The reasons for each handover are counted; week 1 works on the biggest |

## To confirm in week 1

1. Is a corrected address enough for the courier's next run, or does it need a booking as well?
2. When does the desk take over? We assume one reminder after 2 hours and the desk 2 hours later.
3. After which attempt does the courier return a parcel on their own? We book any attempt that the TMS still accepts.
4. May we write at night? We assume that the 30-minute target counts at any hour.
