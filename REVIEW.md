# First slice review • 27 December

This branch covers staff login, an isolated outlet, a captain's table order and one kitchen station. The API calculates prices using synthetic menu records. The kitchen re-reads its queue after reconnecting. A repeat submission with the same outlet and client ID returns the existing ticket, while different quantities on a reused ID cause a conflict.

## Checks run in an isolated development environment

- Node 22, clean npm install, Prisma generation and migration, API tests and production build passed.
- PostgreSQL and Redis probes passed. GitHub Actions targets PostgreSQL 16. The local test used an embedded PostgreSQL 19 build.
- Two synthetic tenants tested. Cross-company menu and order access returned 404. The kitchen role could not create orders and the captain could not read kitchen tickets.
- Two simultaneous submissions produced one ticket. Changing the client-sent total did not change the calculated total.
- Two local browser sessions received one ticket in under 0.2 seconds. A kitchen disconnect and reconnect restored a missed ticket. A pending captain order survived a page reload and manual retry.
- Windows, hosted deployment, real devices, live load and client acceptance remain unverified. These checks do not certify Week 3 completion.

## Staging

Review render.yaml before deployment. Use an isolated staging database. The service runs migrations and exposes /api/v1/health. The local demo seed deliberately refuses production. Provision test users separately via a trusted development environment with the staging database selected and share credentials privately. Never publish PINs. Confirm hosting costs and database availability before provisioning.

## Next decisions

Obtain the client's written go-ahead beyond the first slice. Confirm whether table QR is required since the brief and endpoint list differ. Keep assumptions 06–12 pending. After approval, test real menu import and repeatability, price and MRP rules, additional order channels, durable offline replay, station routing, concurrency protection and CR-01 separately.
