# TableTurn | Single-station demonstration

Use a fresh folder. This build uses only synthetic data. On Windows, start Docker Desktop, extract the full archive, then run Start-Demo.cmd with npm installed. It requests Node 22 and npm 10 through npm exec for this run. Alternatively, use Node 22.12+ within the 22 series and run npm run demo.

Save the two randomly generated PINs privately on first start. Open http://127.0.0.1:4100 in two tabs. Use demo-kitchen in one and demo-captain in the other. Select a table, add bread and send the order. The Tandoor tab shows the Hindi name and quantity. With the kitchen disconnected, send another order and reconnect. The kitchen should retrieve the missing ticket.

The demo uses its own Compose project tableturn-slice, PostgreSQL on 55433 and Redis on 56379. Keep api/.env private and retain it with the database volume. Ctrl+C stops the server. Run npm run stop:services to stop the containers. Reuse the same extracted directory on restart.

## Development

From the repository root run node tools/init.cjs, npm ci, npm run generate, npm run services, npm run check:services, npm run migrate, npm run integration, npm run seed and npm run dev. Vite uses port 5173. The compiled server hosts both the web app and API on 4100. For a manual compiled start use node --env-file=api/.env api/dist/index.js. The health endpoint is GET /api/v1/health.

The integration test creates and removes two isolated test tenants. Use a dedicated test database. CI uses PostgreSQL 16. Test permissions, order totals, duplicate retries, tenant filtering and invalid sessions with npm run integration. Run npm test and npm run build separately.

## Scope

The demo supports two staff roles, a small sample menu, one station per order and a read-only kitchen feed. The second tenant is a test fixture. One unconfirmed order can be retried manually after login on the same device. Keep only one captain tab per staff member. This build does not support the full offline queue, automatic replay, menu import, stock limits, multiple stations per order, kitchen completion, bus bookings or billing. No private client records belong in this demo.

Use an isolated test machine. Before public deployment review session handling, shared rate limiting and hosting configuration. Do not mark complete until the team reviews the code and checks it on the test server.
