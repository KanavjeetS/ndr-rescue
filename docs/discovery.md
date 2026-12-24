# Discovery note: Dellivery NDR Rescue pilot

Draft, 24 Dec 2026. Sources: client brief (Ritu Malhotra, Head of Last-Mile Operations), kick-off call, 2,000 pilot NDR events, 300 sample conversations, TMS sandbox docs.

## The problem

About 18% of cash-on-delivery shipments fail on the first attempt. Each failure that becomes a return to origin (RTO) costs the brand INR 150 to 200 in two-way freight, and brands are leaving Dellivery over RTO rates. The fix for most failures is a short conversation: a new slot, a corrected address, or paying online. Today that conversation happens too late or not at all.

## Users

| User | What they need |
| --- | --- |
| Customer with a failed delivery | A quick way to fix it, in their own language, without a phone call |
| NDR desk (40 people, Gurugram; lead: Fatima) | To stop dialling from a spreadsheet and handle only the cases that need a person |
| Head of Last-Mile Ops (Ritu) | Fewer RTOs, proof of it, and a cost per rescued shipment she can defend to finance |
| TMS team (Karan) | A client that respects the rate limit and never double-books a courier |
| Brands | Lower RTO, no unauthorised promises made in their name |

## Today's process

1. The courier marks a non-delivery report (NDR) in the TMS.
2. The desk works a spreadsheet and calls customers by hand. It reaches about 35% of them.
3. Contact usually comes after the courier has already marked the shipment for return.
4. Outcomes are typed back into the TMS by hand. Last quarter a vendor's retry booked one shipment twice on a courier's run.

## Pilot scope

- Detect every NDR from the TMS: webhook for speed, polling for certainty, because the webhook drops events.
- Open a chat within minutes, with a first message chosen by failure reason and courier remark (eight variants).
- Converse in English, Hinglish, Hindi and Tamil, mirroring the customer's language.
- Collect one structured outcome and confirm it back before acting: re-attempt (date and slot), corrected address (house number, landmark, pincode checked for serviceability), switch to prepaid, or return.
- Write the outcome to the TMS exactly once, even when the TMS fails mid-write.
- One reminder when there is no reply, then hand to the desk.
- An ops console: live list, conversation and timeline, human takeover, metrics.
- Safety: opt-out on STOP, no promises of refunds or discounts, PII masked in LLM prompts and logs.

## Out of scope for the pilot

- Real WhatsApp Business delivery. The pilot uses a WhatsApp-style web chat; the channel is one module.
- Taking payments. The TMS sends the payment link.
- Courier routing, slot capacity and delivery-time promises narrower than morning, afternoon or evening.
- Changing an outcome after it is written. That goes to the desk.
- Refunds, discounts, compensation and any dispute about whether an order was placed.
- Languages beyond the four above.

## Success metrics

| Metric | How it is measured | Baseline | Target |
| --- | --- | --- | --- |
| First contact within 30 minutes | NDRs with a first message within 30 minutes of the failed attempt, over NDRs received | Desk reaches about 35%, late | Every NDR |
| Reply rate | Conversations with a customer reply, over contacted | Unknown | Measured in week 1 |
| Rescued | Confirmed re-attempt, address or prepaid outcomes, over contacted | Unknown | Measured in week 1 |
| RTO rate on pilot brands | Shipments returned, over NDR shipments | 31% | Below 24% in 4 weeks |
| Re-attempt success | Delivered on the next attempt, over re-attempts scheduled | Unknown | Above 70% |
| Time to resolve | Median of outcome written minus NDR received | Unknown | Under 2 hours |
| Cost per rescued shipment | LLM plus channel spend, over rescued shipments | Unknown | Under INR 10 |
| Duplicate bookings | Re-attempt writes beyond one per NDR | One incident last quarter | Zero |
| Wrong-outcome rate | Desk audit of a weekly sample of resolved chats | Unknown | Measured in week 1 |

RTO rate and re-attempt success need real delivery results, which the sandbox does not produce. The pilot reads them from the TMS when an NDR closes.

## Risks

| Risk | Mitigation |
| --- | --- |
| A wrong reschedule sends a courier to an empty house | Nothing is written until the customer confirms an echoed outcome; every write is traceable to that confirmation |
| The TMS fails mid-write and a retry double-books | Idempotency key saved before sending, same key on every retry, read-back check when the answer is lost |
| The agent promises something a brand never approved | Replies are fixed templates; the LLM never writes to the customer |
| Customer PII reaches a third-party AI provider | Text is masked before any LLM call; addresses are parsed locally and never sent |
| A customer who said STOP is messaged again | Opt-out is detected by a fixed word list, written to the TMS, and held in a local suppression list |
| Hinglish, Hindi or Tamil is misread | Dates, slots, pincodes and yes/no are read by rules in all four languages; unclear three times, or the same question a third time, means a person takes over |
| 45% of failed attempts are logged between 21:00 and 08:00 | The pilot messages at once. Quiet hours clash with the 30-minute target, so Ritu decides before real customers are messaged |
| The desk is flooded with handoffs | Handoff reasons are tracked; week 1 reviews the top reasons and tunes them |

## Assumptions to confirm with Dellivery

1. An address fix ends with the address update alone; the courier's next run picks it up without a separate re-attempt booking.
2. One reminder is sent 2 hours after the first message, and the desk takes over 2 hours after that.
3. An insisted "not ordered" is confirmed once and then marked RTO, with no dispute.
4. A third failed attempt is handled by the desk, not the agent.
