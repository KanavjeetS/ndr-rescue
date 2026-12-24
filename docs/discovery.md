# Discovery note: Dellivery NDR Rescue pilot

24 Dec 2026. Sources: client brief (Ritu Malhotra, Head of Last-Mile Operations), kick-off call, 2,000 pilot NDR events, 300 sample conversations, TMS sandbox docs.

## The problem

About 18% of cash-on-delivery shipments fail on the first attempt. Each failure that becomes a return to origin (RTO) costs the brand INR 150 to 200 in two-way freight, and brands are leaving Dellivery over RTO rates. The fix for most failures is a short conversation: a new slot, a corrected address, or paying online. Today that conversation happens too late or not at all.

## Users

| User | What they need |
| --- | --- |
| Customer with a failed delivery | A quick way to fix it, in their own language, without a phone call |
| NDR desk, 40 people (lead: Fatima) | No more dialling from a spreadsheet; only the cases that need a person |
| Head of Last-Mile Ops (Ritu) | Fewer RTOs, proof of it, and a cost per rescue she can defend to finance |
| TMS team (Karan) | A client that respects the rate limit and never double-books a courier |
| Brands | Lower RTO, no unauthorised promises made in their name |

## Today's process

1. The courier marks a non-delivery report (NDR) in the TMS.
2. The desk works a spreadsheet and calls customers by hand. It reaches about 35% of them.
3. Contact usually comes after the courier has already marked the shipment for return.
4. Outcomes are typed back into the TMS by hand. Last quarter a vendor's retry booked one shipment twice.

## Pilot scope

- Detect every NDR: webhook for speed, polling for certainty, because the webhook drops events.
- Open a chat within minutes. Eight first messages, chosen by failure reason and courier remark.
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
| Contact in 30 min | First message within 30 minutes of the failed attempt, over NDRs | 35%, late | Every NDR |
| Reply rate | Conversations with a customer reply, over contacted | Unknown | Set in week 1 |
| Rescued | Confirmed re-attempt, address or prepaid, over contacted | Unknown | Set in week 1 |
| RTO rate, 4 weeks | Shipments returned, over NDR shipments, pilot brands | 31% | Below 24% |
| Re-attempt success | Delivered on the next attempt, over re-attempts booked | Unknown | Above 70% |
| Time to resolve | Median of outcome written minus NDR received | Unknown | Under 2 hours |
| Cost per rescue | LLM plus channel spend, over rescued shipments | Unknown | Under INR 10 |
| Double bookings | Re-attempts in the TMS beyond one per NDR | One known | Zero |
| Wrong outcomes | Desk audit of a weekly sample of resolved chats | Unknown | Set in week 1 |

RTO rate and re-attempt success need real delivery results, which the sandbox does not produce. The pilot reads them from the TMS when an NDR closes.

## Risks

| Risk | Mitigation |
| --- | --- |
| A courier goes to an empty house | Nothing is written before the customer confirms the read-back; each write is traceable to it |
| A retry double-books | Key saved before sending, same key on every retry, each write checked again later |
| An unapproved promise | Replies are fixed templates; the LLM never writes to the customer |
| Personal data reaches an AI provider | Text is masked before any LLM call; addresses are parsed locally and never sent |
| A message after STOP | Found by a fixed word list, written to the TMS and kept in our own list |
| A message is misread | It is read back first. Unclear three times, or the same question a third time: a person takes over |
| 45% of failures are logged at night | Quiet hours clash with the 30-minute target. Ritu decides before real customers are messaged |
| The desk is flooded with handoffs | Reasons are tracked; week 1 works on the most common ones |

## Assumptions to confirm with Dellivery

1. An address fix ends with the address update alone; the courier's next run picks it up without a separate re-attempt booking.
2. One reminder is sent 2 hours after the first message, and the desk takes over 2 hours after that.
3. An insisted "not ordered" is confirmed once and then marked RTO, with no dispute.
4. A third failed attempt is handled by the desk, not the agent.
