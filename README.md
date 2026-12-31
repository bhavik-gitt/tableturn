# TableTurn

TableTurn routes restaurant orders from captains, the counter, QR tables and the order desk to kitchen stations. It calculates totals on the server, queues offline captain orders and separates records by company.

[Open the staging app](https://tableturn-first-slice.onrender.com/) · [API health](https://tableturn-first-slice.onrender.com/api/v1/health)

## Reviewer access

Use separate tabs for each role. Staging has **demo-captain** and **demo-kitchen** (Tandoor). Ask the project owner for the corresponding private demo PINs. If the free server is waking up, wait about a minute and reload. The health endpoint checks the web process only.

For the full walkthrough, use a local demo. It uses synthetic data. Keep PINs, environment files and client workbooks out of the repository.

## Run locally

Use Node 22.12 or later in the 22.x line, npm and Docker Desktop with Compose. Start Docker Desktop, then run the following from a fresh checkout in the repository root.

```sh
npm run demo
```

On Windows you can run **Start-Demo.cmd** instead. Keep the terminal open. The launcher installs dependencies, generates Prisma Client, starts PostgreSQL and Redis on localhost ports 55433 and 56379, runs migrations and checks, builds the app and creates demo records.

Open [localhost:4100](http://127.0.0.1:4100). Save the generated four-digit PINs privately when the terminal displays them. Setup prints PINs only for new accounts. Repeating setup keeps existing accounts and tickets. Stop the app with Ctrl+C. Run `npm run stop:services` to stop the containers.

| Local Staff ID | What to try |
| --- | --- |
| demo-captain | Choose a table, place an order and enter a manual bus booking |
| demo-kitchen | Tandoor tickets and bread counts |
| demo-main | Main kitchen tickets |
| demo-drinks | Chai station tickets |
| demo-sweets | Halwai station tickets |
| demo-manager | Manage stock, bus groups and cancellations |
| demo-cashier | Load a table, mark rounds served and issue a bill |
| demo-viewer | View a completed shift or business day |
| demo-admin | Manage demo staff and preview menu imports |

## Four-station walkthrough

1. On an empty table, send one Tandoori roti (₹20), Dhaba Thali (₹280), Sweet Lassi (₹80) and Gulab Jamun (₹50). The total should be ₹430.
2. Check Tandoor, Main, Chai and Halwai. Each station should receive its own line. Try **Table checkout → Load table** as cashier. Billing stays blocked while food is being prepared.
3. Mark each station ticket ready. Load the table again, choose **Mark served**, select a simulated payment method and issue the ₹430 bill. No real money moves.
4. Select a completed period in **Shift and day summaries**. The business day starts at 06:00 IST. A new bill appears in its period after that period closes.

## Verification and scope

The API uses Node.js, Express, Prisma and PostgreSQL. Socket.IO sends kitchen updates. BullMQ and Redis handle workbook imports. React and TypeScript power the staff screens.

Run `npm test` for liveness, `npm run integration` against an isolated development database for access, ordering and billing checks, and `npm run build` for both workspaces.

The monthly bus deal is an estimate only. Final settlement and separate passenger payments remain pending. Demo prices and station assignments are examples. Automatic WhatsApp integration and the live owner dashboard are outside this release.
