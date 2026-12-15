# Contributing to CollaboDraw

Thanks for your interest in CollaboDraw. This guide explains how to pick an issue, set up the project, and get a pull request merged. If you are taking part in **OSDC Winter of Code**, read the [event rules](#osdc-winter-of-code) first.

By taking part you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Contents

- [OSDC Winter of Code](#osdc-winter-of-code)
- [Finding an issue](#finding-an-issue)
- [Setting up the project](#setting-up-the-project)
- [Where things live](#where-things-live)
- [Making a change](#making-a-change)
- [Running the tests](#running-the-tests)
- [Opening a pull request](#opening-a-pull-request)
- [Getting help](#getting-help)

## OSDC Winter of Code

CollaboDraw is a project in **OSDC Winter of Code 2026**, run by the Open Source Developers Community (OSDC). Coding runs from **15 December 2026 to 1 January 2027, 11:59 PM IST**. The full rules are at [woc.osdc.dev](https://woc.osdc.dev); this section covers what matters for this repository.

1. **Claim the issue on [woc.osdc.dev](https://woc.osdc.dev), not in a GitHub comment.** Sign in with GitHub, submit your contributor application, then claim the issue. A mentor approves claims, and the issue then shows *Assigned to @you for OSDC Winter of Code*. Do not start before your claim is approved: only the approved contributor scores for an issue.
2. **At most 2 active claims** per contributor at a time.
3. **Reference the issue in your pull request.** The description must contain `Fixes #<number>` (or `Closes` or `Resolves`). Without it, the pull request does not score. Only the first merged pull request for an issue scores, and it must be merged inside the coding window.
4. **Keep it moving.** If there is no pull request 5 days after your claim was approved, you get a reminder, and the issue may then be reassigned. If you are stuck, say so on the issue or on the project's channel on the OSDC Discord; that is completely fine.
5. **Your own work.** You must understand, run and test every change you submit. Pull requests that look auto-generated, do not run, or change unrelated files will be closed.
6. **Stay in scope.** Change only what the issue asks for. Separate pull requests that only change whitespace or wording are not accepted.

## Finding an issue

Each issue has one difficulty label, which sets its points:

| Label | Points | What it means |
|---|---|---|
| `easy` | 10 | Small and well scoped. The issue points to the exact files. |
| `medium` | 25 | Needs you to understand one part of the project before changing it. |
| `hard` | 50 | Spans several parts of the project or needs design work. Discuss your approach on the issue before you write code. |

Found a bug or have an idea that is not listed? [Open an issue](https://github.com/PragnyaKhandelwal/CollaboDraw/issues/new/choose) using one of the templates before starting work, so we can agree on it first.

## Setting up the project

You need **Java 21** (check with `java -version`) and **Git**. Maven is not needed; the repository includes the Maven Wrapper (`mvnw`). You do **not** need a MySQL database or Google credentials for development: the `dev` profile uses an in-memory H2 database.

```bash
# 1. Fork the repository on GitHub, then clone your fork
git clone https://github.com/<your-username>/CollaboDraw.git
cd CollaboDraw
git remote add upstream https://github.com/PragnyaKhandelwal/CollaboDraw.git

# 2. Create your local settings file. The placeholder values are fine for development.
cp .env.example .env              # Windows: copy .env.example .env
```

Then start the app with the `dev` profile, from the repository root:

```bash
# Linux / macOS
SPRING_PROFILES_ACTIVE=dev ./mvnw spring-boot:run
```

```powershell
# Windows PowerShell
$env:SPRING_PROFILES_ACTIVE = "dev"
.\mvnw.cmd spring-boot:run
```

Open http://localhost:8080 and create an account on the registration page. The H2 database lives in memory, so all accounts and boards are gone when you stop the app.

**Testing real-time features:** register a second account in a private window or another browser, share a board with it, and open the board in both windows. Drawing, cursors and presence should update live in both.

Google sign-in is disabled when running with the `dev` profile, so you can use the registration form without Google credentials. Google OAuth is enabled by default in the `aiven` profile and requires valid Google OAuth credentials.

### Common setup problems

| Symptom | Fix |
|---|---|
| `Could not resolve placeholder 'GOOGLE_CLIENT_ID'` | Google OAuth is enabled but Google credentials are missing. Configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for the `aiven` profile. |
| `Communications link failure`, or a timeout connecting to MySQL | The `dev` profile is not active, so the app is trying the hosted database. Set `SPRING_PROFILES_ACTIVE=dev` as shown above. |
| `invalid target release: 21` or a similar compiler error | Your `java` is older than 21. Install a Java 21 JDK (for example Eclipse Temurin) and check `java -version` again. |
| `Port 8080 was already in use` | Stop the other process, or run on another port: `./mvnw spring-boot:run -Dspring-boot.run.arguments=--server.port=8081` |
| `./mvnw: Permission denied` (Linux/macOS) | Run `chmod +x mvnw` once. |

## Where things live

```
Browser (Thymeleaf pages + JavaScript modules)
   │  HTTP (pages, REST)            │  STOMP over WebSocket (/ws)
   ▼                                ▼
controller/  ── pages and /api/**   CollaborationWsController  ── join, leave, cursor, element events
   │
service/     ── business rules: boards, sharing, templates, notifications, settings
   │
repository/  ── hand-written SQL with JdbcTemplate (no JPA entities)
   │
MySQL in production · H2 in dev and tests
```

| Path | Contents |
|---|---|
| `src/main/java/.../controller/` | Page controllers and REST controllers (`/api/**`), plus the WebSocket message handlers. |
| `src/main/java/.../service/` | Business logic. Start here for most backend issues. |
| `src/main/java/.../repository/` | SQL queries through `JdbcTemplate`. |
| `src/main/java/.../security/`, `config/` | Spring Security, OAuth, CSRF, CORS and WebSocket authorization. |
| `src/main/java/.../realtime/` | In-memory event store for live board events. |
| `src/main/resources/templates/` | Thymeleaf pages. `mainscreen.html` is the whiteboard. |
| `src/main/resources/static/modules/` | Whiteboard JavaScript: `canvas.js`, `drawing.js`, `elements.js`, `history.js` (undo/redo), `realtime.js`, `storage.js`, `ui.js`, wired together in `init.js`. |
| `src/main/resources/static/css/` | `theme.css` (light) and `theme-dark.css` (dark mode). |
| `src/test/java/` | Tests: access control, WebSocket authorization and integration. |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md) for a full file map.

**The database schema exists in three files.** If you change a table, update all three:

- `src/main/resources/collaborative_workspace_mysql.sql`: MySQL, used in production
- `src/main/resources/schema-dev.sql`: H2, used by the `dev` profile
- `src/test/resources/schema.sql`: H2, used by the tests

## Making a change

1. Sync with upstream and create a branch from `main`:
   ```bash
   git fetch upstream
   git switch -c fix/board-name-length upstream/main
   ```
   Name the branch `fix/…`, `feature/…`, `docs/…`, `test/…` or `chore/…`.
2. Keep the change focused on one issue. Small pull requests are reviewed faster.
3. Follow the style of the surrounding code, and check every access decision against the user's role on the board (`owner`, `editor` or `viewer`).
4. Add or update tests for what you changed.
5. For UI changes, check both light and dark mode, and a narrow (mobile) window.
6. For real-time changes, test with two browser windows signed in as different users.
7. **Adding a dependency?** Ask on the issue first. We keep `pom.xml` small on purpose.

Write commit messages in the imperative mood, describing the effect: `Reject board names longer than 100 characters`, not `fixed bug`.

## Running the tests

```bash
./mvnw test            # Windows: .\mvnw.cmd test
```

The tests use an in-memory H2 database and dummy OAuth settings (`src/test/resources/application-test.properties`), so they need no setup. CI runs the same command on every pull request.

To run one test class:

```bash
./mvnw test -Dtest=DrawingControllerAccessControlTest
```

## Opening a pull request

1. Push your branch to your fork and open a pull request against `main`.
2. Fill in the pull request template, and include `Fixes #<issue number>` in the description. OSDC Winter of Code only scores pull requests that reference their issue this way, and it also closes the issue when the pull request merges.
3. For UI changes, add before and after screenshots in light and dark mode.
4. Make sure CI passes. If it fails, open the failing job, fix the cause and push again. You do not need to open a new pull request.
5. A maintainer will review, usually within a few days. Reply to each comment, either with a change or an explanation. Push follow-up commits rather than force-pushing, so the review history stays readable.

## Getting help

- Questions about an issue: ask in a comment on that issue, or in CollaboDraw's channels on the OSDC Discord.
- Stuck on setup: check [Common setup problems](#common-setup-problems), then open an issue with the **Bug report** template and include the full error output.
- Security problems: do **not** open a public issue. Follow [SECURITY.md](SECURITY.md).

Happy drawing!
