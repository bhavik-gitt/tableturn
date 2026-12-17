# TableTurn · Engineering decision log

Team 8 maintains dated summaries here. Client correspondence, source data, commercial terms and approval evidence remain in the restricted project workspace.

## 2026-12-14 · Confirmed requirements

| ID | Engineering decision |
| --- | --- |
| 01 | Store offline orders locally on the captain tablet. Display waiting orders clearly and replay them in order with duplicate protection when connectivity returns. No local network relay is used. The captain verbally communicates orders to the kitchen window. |
| 02 | Apply priority at the designated station only. Use arrival order elsewhere. |
| 03 | Evaluate a scoped pricing rule without changing base prices. |
| 04 | Use bilingual ordering screens and place the preferred language first on kitchen displays. |
| 05 | Consolidate the confirmed duplicate operator using the authoritative source row. Preserve both import outcomes. |

## 2026-12-14 · Proposals awaiting confirmation

| ID | Proposed behaviour |
| --- | --- |
| 06 | Enforce the printed price ceiling. Log import corrections and hold unverifiable prices. |
| 07 | Retain source references, merge verified duplicates and separate conflicting identities. |
| 08 | Use the base rate for missing area prices and preserve inactive records. |
| 09 | Restrict discounts to eligible meals and configure complimentary items per agreement. |
| 10 | Apply agreed rates to meals served up to the declared count. Use menu prices for excess meals. |
| 11 | Exclude separately settled extras from the outstanding group balance. |
| 12 | Normalise station aliases and separate counter fulfilment from kitchen preparation. |

First-slice design approval remains pending. Add a dated entry for each subsequent decision and link the relevant implementation pull request when available.
