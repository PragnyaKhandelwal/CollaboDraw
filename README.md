# CollaboDraw
<img width="200" height="200" alt="image" src="https://github.com/user-attachments/assets/a2a7099a-569e-46b5-a146-10d973197b79" />



[![CI](https://github.com/PragnyaKhandelwal/CollaboDraw/actions/workflows/deploy.yml/badge.svg)](https://github.com/PragnyaKhandelwal/CollaboDraw/actions/workflows/deploy.yml) [![Easy issues](https://img.shields.io/github/issues/PragnyaKhandelwal/CollaboDraw/easy?label=easy%20issues&color=0e8a16)](https://github.com/PragnyaKhandelwal/CollaboDraw/labels/easy) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Want to contribute?** CollaboDraw is a project in **[OSDC Winter of Code 2026](https://woc.osdc.dev)** (15 Dec 2026 – 1 Jan 2027). Read [CONTRIBUTING.md](CONTRIBUTING.md) to get set up, then pick an [`easy` issue](https://github.com/PragnyaKhandelwal/CollaboDraw/labels/easy).

A real-time collaborative whiteboard built with Spring Boot, STOMP over WebSockets, Thymeleaf, and MySQL.
Multiple users can draw on the same board, see presence and cursor updates, and collaborate live.

## Features

- Real-time board events via STOMP channels (presence, cursor, element, version).
- Board collaboration flows (join/leave/heartbeat) with shared updates.
- Owners can enable a read-only public link from **Share**. Guests see each saved update without signing in. Renaming or disabling the link disconnects open viewers.
- Form login plus Google OAuth2 login.
- Clean MVC + service + repository backend structure.
- H2 dev profile for fast local testing without external DB.

## Application Screens
### Home
- Access boards
- Navigate to shared content
- Manage personal workspace
<img width="1918" height="1021" alt="image" src="https://github.com/user-attachments/assets/af50c2d2-849e-4e22-b7a6-8bb15ffb1684" />


### Whiteboard

- Draw shapes, lines, freehand sketches
- See other users’ cursors in real time
- Sync updates instantly across clients
<img width="1918" height="1026" alt="image" src="https://github.com/user-attachments/assets/f04cae0b-a34f-40dd-a98b-ad0def7c6843" />


 ### Live Collaboration 
- Track active users on board
- Real-time cursor movement
- Presence indicators

### Authentication (Login / OAuth)
- Secure login with Spring Security
- Google OAuth2 integration

<img width="1918" height="1008" alt="image" src="https://github.com/user-attachments/assets/f1314575-bb6b-4bda-98b0-17bfc4d17ac1" />

<img width="1918" height="1017" alt="image" src="https://github.com/user-attachments/assets/9f31c4ef-d82b-40dd-89f5-18050a8f8614" />

<img width="1754" height="717" alt="image" src="https://github.com/user-attachments/assets/a88447b9-a9a0-487b-9e1b-8f387dfcd905" />


## Tech Stack

- Java 21 (LTS), Maven Wrapper
- Spring Boot 3.5.7, Spring Security 6
- Thymeleaf + static JavaScript
- WebSocket/STOMP endpoints: `/ws`, `/app`, `/topic`, `/queue`
- MySQL (Aiven/hosted) and H2 (dev/test)

## Quick Start (First Run)

1. Clone the repo.
2. Ensure Java 21 is installed.
3. Copy `.env.example` to `.env` and fill your values.
4. Start using one of the run modes below.

### Prerequisites

- Windows PowerShell 5.1+ (for helper scripts)
- Java 21 on PATH (`java -version`)
- Maven is optional (wrapper included)

## Standalone SPA Frontend (React + Vite + TypeScript)

The user-facing UI is also available as a standalone SPA in `frontend/` (deployed on Vercel) that talks to this Spring Boot backend over CORS-enabled JSON REST endpoints and STOMP-over-WebSocket (`/ws`). The original Thymeleaf UI and routes remain available and unchanged.

### Local development

1. Start the backend (dev profile uses H2 and disables Google OAuth):

```bash
SPRING_PROFILES_ACTIVE=dev ./mvnw spring-boot:run
```

2. In a second terminal, start the SPA:

```bash
cd frontend
cp .env.example .env.local   # optional: defaults already point to localhost:8080
npm install
npm run dev
```

3. Open `http://localhost:5173` (the SPA calls `http://localhost:8080` by default; use matching hostnames for cookies in local dev).

Frontend environment variables (`frontend/.env.local` or Vercel Project Settings):

- `VITE_API_URL` - backend base URL, e.g. `http://localhost:8080` locally or `https://your-backend.onrender.com` in production
- `VITE_WS_URL` - STOMP WebSocket URL, e.g. `ws://localhost:8080/ws` locally or `wss://your-backend.onrender.com/ws` in production

`frontend/vercel.json` adds SPA rewrites so every route (`/auth`, `/home`, `/board/{boardId}`, `/my-content`, `/settings`, `/templates`, `/shared`) resolves to `index.html`.

### Deploying the SPA on Vercel

1. Import the repository in Vercel and set the project Root Directory to `frontend/`.
2. Framework preset: Vite. Build command `npm run build`, output directory `dist` (already configured in `frontend/vercel.json`).
3. Add `VITE_API_URL` and `VITE_WS_URL` environment variables for Production and Preview deployments.
4. On the Render backend, set:
   - `FRONTEND_URL` - the Vercel production URL (e.g. `https://collabodraw.vercel.app`)
   - `CORS_ALLOWED_ORIGINS` - comma-separated origin patterns, e.g. `https://collabodraw.vercel.app,https://*.vercel.app` (wildcard covers PR preview URLs)
   - `SESSION_COOKIE_SAME_SITE=none` and `SESSION_COOKIE_SECURE=true` for cross-site session cookies on HTTPS
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` - and add the backend OAuth2 callback (`/login/oauth2/code/google`) in Google Cloud Console
5. Form login, logout and Google OAuth2 redirect back to `FRONTEND_URL`; the SPA exchanges the session cookie and CSRF token via `GET /api/auth/me`.

### SPA REST endpoints

All legacy Thymeleaf routes/controllers are untouched. The following JSON endpoints were added for the SPA:

- `GET /api/auth/me` - auth state, current user, CSRF token, theme, DB/OAuth availability
- `POST /api/auth/register` - JSON registration
- `POST /login`, `POST /logout` - existing Spring Security endpoints with `Accept: application/json` (also support legacy form redirects)
- `GET /api/home` - dashboard data
- `GET /api/my-content` - personal boards and stats
- `GET /api/templates` and `POST /api/templates/{templateKey}/use` - template gallery and create-board-from-template
- `GET /api/settings`, `POST /api/settings/profile|preferences|advanced|notifications/{id}/read|team/invite|team/{userId}/remove` - settings sections
- Existing endpoints (`/api/shared/data`, `/api/boards/*`, `/api/templates/*`, `/api/notifications/*`, `/api/settings/avatar`, `/api/settings/collaboration/{boardId}`) are reused by the SPA

WebSocket/STOMP protocol is unchanged; `/ws` now accepts both native WebSocket (`@stomp/stompjs`, used by the SPA) and SockJS (legacy UI).

## Environment Variables

Database variables used by `aiven` profile:

- `DB_HOST`, `DB_PORT`, `DB_NAME` (or `AIVEN_HOST`, `AIVEN_PORT`, `AIVEN_DB`)
- `DB_USER`, `DB_PASS`
- `SSL_MODE` (default `REQUIRED`)

Google OAuth variables:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

Important:

- Google OAuth is enabled by default in the `aiven` profile.
- Google OAuth credentials are required when running with the `aiven` profile.
- Google OAuth is disabled in the `dev` profile, so local developers do not need Google credentials.
- Username/password authentication remains available when Google OAuth is disabled.

To run locally without Google credentials:

```bash
SPRING_PROFILES_ACTIVE=dev ./mvnw spring-boot:run
```

## Local Run Modes

### Mode A: Production-like (MySQL / Aiven)

For an existing database without `boards.public_slug`, run [add-public-links.sql](scripts/add-public-links.sql) once against the application database before starting the app. Existing boards have no public link until the owner enables one. The [full MySQL schema](src/main/resources/collaborative_workspace_mysql.sql) includes this column for new installations and drops existing tables.

Use the helper script:

```powershell
./scripts/run-aiven.ps1
./scripts/run-aiven.ps1 -Port 8081
./scripts/run-aiven.ps1 -RunTests
./scripts/run-aiven.ps1 -DevFallback
```

### Mode B: Dev Profile (H2 in-memory)

```powershell
$env:SPRING_PROFILES_ACTIVE = "dev"
& .\mvnw.cmd spring-boot:run
```

App URL: https://collabodraw-bdd2.onrender.com

The `dev` profile seeds two accounts (password `demo1234` for both) and a shared board named **Demo Board**:

- `alice` / `alice@example.com` — owner
- `bob` / `bob@example.com` — editor

## Build and Test

```powershell
& .\mvnw.cmd test
& .\mvnw.cmd -DskipTests package
java -jar .\target\whiteboard-0.0.1-SNAPSHOT.jar
```

## WebSocket Channels

- Handshake: `/ws`
- Send: `/app/board/{id}/join|leave|heartbeat|cursor|version|element`
- Subscribe:
  - `/topic/board.{id}.participants`
  - `/topic/board.{id}.cursors`
  - `/topic/board.{id}.versions`
  - `/topic/board.{id}.elements`

## Main Routes

- Public/Auth: `/auth`, `/login`, `/register`
- App pages: `/home`, `/board/{boardId}`, `/my-content`, `/settings`, `/templates`, `/shared`
- Legacy SPA-compatible aliases: `/mainscreen`, `/whiteboard`, `/boards/open/{id}`, `/boards/shared/open/{id}`, `/templates/use/{key}`
- WebSocket: `/ws` (native WebSocket and SockJS)

## Project Structure

See [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md) for the updated structure map, and
[ARCHITECTURE.md](ARCHITECTURE.md) for the design rationale, request/data flow, and the
scaling path beyond a single instance.

## Deployment (Render)

This repo includes `render.yaml` (Docker service blueprint).

Set these environment variables in Render:

- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, `SSL_MODE`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `FRONTEND_URL` - base URL of the standalone SPA (OAuth2/form-login/logout redirect target)
- `CORS_ALLOWED_ORIGINS` - comma-separated allowed HTTP/WebSocket origins (supports wildcard patterns such as `https://*.vercel.app`)
- `SESSION_COOKIE_SAME_SITE`, `SESSION_COOKIE_SECURE` - cookie attributes for cross-site SPA authentication

Optional alternatives:

- `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`

### CI/CD (GitHub Actions)

`.github/workflows/deploy.yml` runs on every push/PR against `main`:

1. **test** job — builds and runs `./mvnw test` on every push and PR.
2. **deploy** job — only on a push to `main`, and only if `test` passes, it calls a Render Deploy Hook URL to trigger a deploy. This means a broken commit never reaches Render.

Setup (one-time):

1. In the Render dashboard, open the `collabodraw` service → **Settings** → **Deploy Hook**, and copy the URL.
2. In GitHub, go to the repo → **Settings** → **Secrets and variables** → **Actions**, and add a new secret named `RENDER_DEPLOY_HOOK_URL` with that URL.
3. Push to `main` — Actions will test, then deploy automatically. No more manual deploys.

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup (no database or Google credentials needed), the project layout, how to claim an issue and how pull requests are reviewed. Issues for OSDC Winter of Code are labelled `easy`, `medium` or `hard`, and are claimed on [woc.osdc.dev](https://woc.osdc.dev). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## Security Notes

- Do not commit secrets (`.env`, DB credentials, OAuth keys).
- Use least-privilege DB users in hosted environments.
- Rotate credentials if exposed.

## License

MIT — see [LICENSE](LICENSE).

CollaboDraw: collaborate visually in real time.
