# TableTurn review checklist

Use the [local walkthrough](README.md) for the full set of demo roles. Keep test orders synthetic. The hosted Captain and Tandoor accounts cover a smaller demonstration.

## Acceptance checks

| Scenario | What to verify |
| --- | --- |
| Company boundaries | A staff account requesting another company's outlet receives 404. A viewer cannot manage staff. |
| Offline ordering | Open the captain menu before disconnecting. Place three rounds across two tables. Reconnect and verify each reaches the correct station once, in sequence. Keep the browser data until all pending rounds are confirmed. |
| Bus billing | Review the monthly estimate for 42 passenger thalis at ₹180 and four sample lassis at ₹80. With all extras included the estimate is ₹7,880. Check the driver and cleaner lines separately. Final settlement remains on hold. |
| MRP | Check the same MRP item at an open table and an AC table. Reject rates above the printed MRP. |
| Kitchen completion | Try billing a four-station order before all stations are ready. After service, issue one bill and check that retries do not create a second bill. |
| Tandoor | Compare each bread count with open slips before and after marking one ready. Only Tandoor gives bus tickets priority. Other stations retain arrival order. |
| Reversals | Reverse a test bill with a reason. Check the original entry and reversal in their respective completed reporting periods. |
| Imports | With an authorised workbook in an isolated environment, compare two runs. The client format has 68 menu rows and 7 operator rows. Check each review reason before using prices or station mappings. |
| Client walkthrough | Record the client’s own result separately. Internal checks cannot establish acceptance. |

## Release boundaries

Staff enter pre-bookings manually. Check the next 60 minutes on the kitchen screen and the offline warning when disconnected. Automatic WhatsApp integration is excluded. R25 covers completed shifts and days. The R26 live owner dashboard is deferred in full.

## Evidence to capture

Record the tested commit, device, role, expected result and actual result. Verify the two-second target on the intended network and tablet. Local timings alone do not establish hosted performance. Keep login PINs and client information out of recordings, public reports and screenshots.
