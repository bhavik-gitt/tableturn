# TableTurn · Engineering Decision Log

**Project:** TableTurn Phase 1 – Ordering and Kitchen Core  
**Team:** Team 8 – Web Development  
**Last Updated:** 29 December 2026

## Purpose

This document maintains a chronological record of confirmed
requirements, engineering decisions, pending assumptions and
design approvals.

Confidential client correspondence, commercial agreements,
source data and approval evidence are maintained separately
in the restricted project workspace.

---

## 2026-12-14 · Confirmed Requirements

| ID | Requirement | Engineering Decision | Status |
| --- | --- | --- | --- |
| 01 | Offline ordering | Store orders locally on the captain tablet. Display waiting orders clearly and synchronise them in order with duplicate protection. No local network relay is used. The captain verbally communicates orders to the kitchen window. | Confirmed |
| 02 | Kitchen priority | Prioritise bus tickets only at the Tandoor station. Maintain running bread counts. Other stations follow first-come, first-served ordering. | Confirmed |
| 03 | Pricing rules | Add ₹10 per Curry item only when the outlet is Murthal and the seating area is AC hall. For example, a ₹100 curry costs ₹110 there. In open seating, at any other outlet, or for another category, this surcharge is zero. Keep base rates unchanged. | Confirmed |
| 04 | Language support | Display Hindi and English on captain tablets. Display Hindi first on kitchen station screens. | Confirmed |
| 05 | Duplicate operator | Retain the first confirmed operator entry and merge the duplicate second entry. Preserve both source-row outcomes in the import report. | Confirmed |

---

## 2026-12-14 · Pending Business Assumptions

The following proposals require further client confirmation.

| ID | Requirement | Proposed Behaviour | Status |
| --- | --- | --- | --- |
| 06 | MRP corrections | Enforce the printed price ceiling. Record import corrections and hold unverifiable prices for review. | Pending |
| 07 | Duplicate menu records | Retain original references, merge verified duplicates and assign separate identifiers to conflicting records. | Pending |
| 08 | Missing prices | Use the base rate where an area-specific price is missing and preserve inactive records. | Pending |
| 09 | Operator discounts | Restrict discounts to eligible meals and configure complimentary items according to confirmed agreements. | Pending |
| 10 | Passenger billing | Proposed only. Bill meals actually served up to the declared count at the agreed rate. If 30 are declared and 25 served, charge for 25. Apply menu prices to excess meals. Await written confirmation before implementation. | Pending |
| 11 | Additional purchases | Exclude separately settled extras from the outstanding group balance. | Pending |
| 12 | Kitchen station mapping | Standardise station aliases and separate counter fulfilment from kitchen preparation. | Pending |

Pending assumptions must not be treated as approved business rules.

---

## 2026-12-16 · Initial Design Submission

The initial Phase 1 design document was submitted to the
client for review.

The document covered:

- Company and outlet management
- Staff authentication and role-based access
- Captain ordering workflow
- Offline order handling
- Kitchen station routing
- Menu management and billing principles

The client acknowledged receipt and requested further review
before providing written approval.

---

## 2026-12-17 · Design Revisions

The design document was revised following client feedback.

### Offline Order Persistence

- Store each offline order in persistent tablet storage.
- Assign a unique identifier to every order.
- Preserve pending orders after application closure,
  device shutdown or restart.
- Restore pending orders when the application reopens.
- Synchronise pending orders oldest first when online.
- Reuse the original order identifier during retries.
- Prevent duplicate orders and kitchen tickets.
- Mark orders as sent only after server acknowledgement.

### Waiting Order Indicators

- Display an amber "Waiting - not sent" badge.
- Display the table number, order time and ordered items.
- Show the total pending order count at the top of the screen.
- Update the waiting count after successful acknowledgement.

### Additional Design Coverage

- Data model and entity relationships
- Menu and operator workbook import
- Row-level validation and reconciliation
- Measurable acceptance targets
- Operational risks and mitigation measures

---

## 2026-12-17 · Written Design Approval

| Field | Details |
| --- | --- |
| Design | TableTurn Phase 1 System Design |
| Initial submission | 16 December 2026 |
| Revised submission | 17 December 2026 |
| Approval received | 17 December 2026 |
| Approval method | Written confirmation through the client workspace |
| Design status | Approved |
| Pending decision references | 06–12 |
| Development beyond first slice | Approved separately on 28 December 2026 for the scope below |

The client approved the revised Phase 1 design, including
offline order persistence, duplicate prevention, visible
waiting indicators and the previously confirmed requirements.

The approval evidence is to be retained in the restricted
project Documents folder.

---

## First-Slice Development Scope

The first working slice covers:

- Company and outlet setup
- Staff authentication
- Role-based access control
- Company data isolation
- Basic captain order placement
- Delivery of one order to the assigned kitchen station

### Expected Demonstration

A captain signs in, accesses an assigned outlet, places
a table order and successfully delivers the corresponding
ticket to the kitchen station.

**Target date:** 22 December 2026

The original first-slice restriction was lifted for the scope approved on 28 December.

---

## 2026-12-21 · Kitchen Priority Reconfirmation

Decision 02 remains confirmed.

- Bus tickets receive priority exclusively at the Tandoor station.
- Bread batch counts remain applicable.
- All other kitchen stations, including curries, follow
  first-come, first-served ordering.
- No additional station-wide priority changes are required.

---

## 2026-12-21 · CR-01 – Bus Meal Pre-booking

| Release | Status | Estimated effort | Risk |
| --- | --- | --- | --- |
| January 2027 | Approved | 5 person-days | Medium |

### Approved Scope

- Staff manually enter each pre-booking.
- Required booking information includes operator, bus number,
  outlet, passenger count, meal quantity and expected arrival time.
- Each outlet’s kitchen display lists bookings due in the next 60 minutes.

### Offline Behaviour

- The tablet keeps each booking through app restarts and power loss until the server confirms receipt.
- An amber **Waiting – not sent** badge identifies each unconfirmed booking. The count at the top includes all waiting bookings.
- The kitchen cannot see a booking stored only on an offline tablet. Staff relay urgent bookings verbally.
- If the kitchen display loses its connection, it keeps the last received bookings visible and shows **Offline – updates pending**.
- On reconnection, the tablet retries oldest first using the same unique booking ID to prevent duplicates. The kitchen refreshes its list and flags overdue bookings awaiting arrival confirmation.

### Engineering notes · 22 December 2026

The tablet generates a unique ID on first save and persists it with the booking before showing success. The server enforces uniqueness within the company. A retry after a lost acknowledgement returns the existing booking without creating another. Conflicting data for the same ID requires review.

Proposed allocation within the five person-days, assuming shared offline ordering infrastructure is available:

- Manual entry and validation — 1 day
- Booking API and duplicate prevention — 1 day
- Offline storage, recovery and replay — 1 day
- Kitchen list and connection warning — 1 day
- Integration tests including restart and lost acknowledgements — 1 day

Reassess the estimate if the shared queue is unavailable.

### Release Scope Adjustment

| Requirement | Decision |
|---|---|
| CR-01 – Bus meal pre-booking | Included |
| R25 – Shift and daily summaries | Retained |
| Billing and payment records | Retained |
| R26 – Owner's live dashboard | Fully deferred |
| Automatic WhatsApp integration | Excluded |

In January, the owner receives shift and daily summaries for each outlet and the group.
All live sales reporting, both per outlet and combined, is deferred.
Live kitchen displays and order updates remain in scope.

### Risk Management

- Validate booking information.
- Prevent duplicate booking creation.
- Handle delayed arrivals and cancellations.
- Confirm arrivals before creating billable orders.

### Approval Record

Written client approval received on 21 December 2026.

Keep approval evidence in the restricted project Documents folder.
CR-01 changes the January release scope. Work beyond the first slice required separate approval.

## 2026-12-28 · Written approval to proceed beyond the first slice

After reviewing the decision log, the client gave written approval for ordering, menu management, kitchen screens, stock controls and CR-01 under the five terms above.

R26 remains fully deferred. Staff must enter every pre-booking by hand. Notify the client before any proposed change to either condition. Automatic WhatsApp integration remains out of scope.

This approval covers development. Acceptance testing and release sign-off remain separate.

Pending business assumptions 06–12 remain unchanged.

---

## Decision Management

- Record future client decisions with their confirmation date.
- Maintain unique decision reference numbers.
- Update pending assumptions only after client confirmation.
- Link relevant implementation pull requests when available.
- Maintain confidential documents outside the public repository.
- Submit documentation changes through reviewed pull requests.
