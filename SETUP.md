# TableTurn setup

For a guided run, see the [README](README.md). The local demo uses synthetic data and nine logins. The hosted demo has separate accounts.

## First run

Use a fresh checkout, Node.js 22.12 or later in the 22.x series, npm and Docker Desktop with Compose. Start Docker Desktop first. In Windows Command Prompt, run these checks in the repository root.

```bat
node --version
docker version
docker compose version
```

If Docker Desktop is running but the command is missing, check whether a per-user installation exists. This command changes only the current Command Prompt session.

```bat
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
docker version
```

Run `Start-Demo.cmd` on Windows or `npm run demo` with Node 22. Open [TableTurn](http://127.0.0.1:4100) after the server starts. Save new demo PINs privately when first displayed. Never commit PINs, client files or `api/.env`.

## Development with automatic reload

For manual setup instead of the launcher, run these commands from the root with no external database or Redis environment overrides. Use a dedicated local database.

```sh
node tools/init.cjs
npm ci
npm run generate
npm run services
npm run check:services
npm run migrate
npm test
npm run integration
npm run build
npm run seed
npm run dev
```

Vite serves [the development UI](http://127.0.0.1:5173) and forwards API and Socket.IO traffic to port 4100. Stop the compiled demo before starting development mode. To serve a compiled build instead, run `node --env-file=api/.env api/dist/index.js` after building.

## Troubleshooting

- Check [API liveness](http://127.0.0.1:4100/api/v1/health) separately from `npm run check:services`. A healthy web process does not confirm PostgreSQL or Redis connectivity.
- If Prisma Client is missing after installation, run `npm run generate` in the root.
- Compose uses PostgreSQL on port 55433 and Redis on port 56379. Keep the generated local environment file with its matching database volume. Do not delete the volume to fix login problems.
- Stop the server with Ctrl+C, then run `npm run stop:services`. Existing demo accounts keep their PINs when setup runs again.
