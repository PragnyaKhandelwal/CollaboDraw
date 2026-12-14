# Security Policy

## Reporting a vulnerability

Please **do not** report security problems in public issues, pull requests or discussions.

Report them privately through GitHub instead:

1. Open the [Security tab](https://github.com/PragnyaKhandelwal/CollaboDraw/security) of this repository.
2. Click **Report a vulnerability**.
3. Describe the problem, the affected pages or endpoints, and the steps to reproduce it.

We aim to acknowledge a report within 3 days and to agree on a fix and disclosure timeline with you. Once a fix is merged, we credit the reporter in the advisory unless you prefer to stay anonymous.

## Supported versions

Only the latest code on the `main` branch, and the live site deployed from it, receive security fixes.

## Known, intentional weaknesses

Some defaults are insecure on purpose so the project runs locally with no setup. These are **not** vulnerabilities:

- The built-in remember-me signing key (`collabodraw-dev-only-change-me`) is a development value. Deployments must set `REMEMBER_ME_KEY`; the app logs a warning when they do not.
- The placeholder Google OAuth values in `.env.example` and the dummy values in `src/test/resources/application-test.properties` are not real credentials.
- The `dev` profile uses an in-memory H2 database with no password.

Anything that lets one user see, change or delete another user's boards, or act with a higher role on a shared board than they were given, is in scope.
