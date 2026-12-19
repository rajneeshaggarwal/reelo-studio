# Reelo

[![CI](https://github.com/rajneeshaggarwal/reelo-studio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rajneeshaggarwal/reelo-studio/actions/workflows/ci.yml)

A self-hosted browser video editor for small teams. Reelo combines a multi-track
editing workspace with user accounts, role-based access, audit logging, encrypted
provider credentials and optional AI helpers.

> **Project status:** early-stage and under active development. It is suitable for
> local use, demos, learning and small private team pilots — not a production-ready
> SaaS or a certified compliance product. Feedback and contributions are welcome.

- **Backend** — Java 17+ / Spring Boot 3.3, Spring Security, H2 (file) database, Actuator/Prometheus, `ffmpeg` for rendering.
- **Frontend** — React 18 + Vite + TypeScript.
- **Video manipulation** — `ffmpeg` / `ffprobe` (probing, thumbnails, timeline export).

## Demo walkthrough

[![Reelo Studio UI walkthrough — click to play the MP4](docs/reelo-demo.gif)](docs/reelo-demo.mp4)

▶ **Animated walkthrough — click the preview to open the MP4.** An 18-second,
silent screen recording captured from Reelo Studio running in the Docker image:

1. Sign in to the workspace as an administrator
2. Open a project from the dashboard
3. Play a three-track timeline — animated preview, caption overlay and moving playhead
4. Open **Administration** to review users, roles and the audit trail

The inline animated GIF (1000×625, ~2.5 MB) is generated from the MP4
(1440×900 H.264, ~600 KB) so it plays directly on GitHub. The demo uses sample
projects, synthetic animated footage and demo users created through the public API;
it is not a recording of a customer workspace.

```
reelo-studio/
├── API_CONTRACT.md        # REST contract
├── .github/workflows/     # CI: backend tests, frontend build, Docker smoke test
├── scripts/               # one-command local start + test helpers
├── docs/                  # animated UI walkthrough (MP4 + inline GIF preview)
├── backend/               # Spring Boot app (port 8080)
├── frontend/              # React + Vite app (port 5173)
└── storage/               # runtime data: DB, media, encrypted settings (created at runtime)
```

## Access and security features

| Area | What is implemented |
|---|---|
| Authentication | First-run administrator setup (no default password), BCrypt password hashing, 12–128 char password policy, opaque 256-bit session tokens stored only as SHA-256 hashes, HttpOnly + SameSite=Lax cookies, configurable TTL, logout revocation, self-service password rotation (revokes other sessions) |
| Brute-force protection | Per-account failed-login counter; temporary lockout after 5 failures for 15 minutes by default. Admin password reset clears the lockout. |
| Authorization (RBAC) | Deny-by-default Spring Security rules on every API and `/files/**`. `ADMIN` manages users/settings/observability; `EDITOR` creates and edits projects, uploads, exports and uses AI tools; `VIEWER` has read-only access. Changes to role/active status revoke the user's live sessions. |
| Governance | Last active administrator cannot be demoted/deactivated; administrators cannot deactivate or demote themselves. Accounts are deactivated, not deleted, preserving audit attribution. |
| CSRF | Double-submit cookie (`REELO_CSRF`) must be echoed in `X-CSRF-Token` on every state-changing request. Both cookie and bearer session paths require it. |
| Audit trail | Append-only database trail for setup, login success/failure/lockout, logout, password change/reset, user create/update, project create/update/delete, media upload/delete, export start and provider settings changes. Never records passwords, hashes, tokens or provider credentials. |
| Secrets at rest | Provider API keys/OAuth tokens in `storage/settings.json` are encrypted with AES-256-GCM (fresh random IV per value). Legacy plaintext settings are auto-migrated. File permissions are `0600` on POSIX. |
| Transport & headers | JSON 401/403 instead of redirects, explicit credentialed CORS allow-list, CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, Referrer-Policy, Permissions-Policy, HSTS on HTTPS. H2 console disabled by default. |
| Observability | Spring Boot Actuator health, info, metrics and Prometheus scrape endpoint. `/actuator/health` is public (status only); other endpoints require an ADMIN session. |
| Error handling | Validation/auth/conflict errors return structured 4xx responses; unexpected exceptions are logged server-side and returned as a generic message without stack traces or internals. |
| Quality | Backend unit and end-to-end security tests, CSRF regression coverage and a frontend strict TypeScript production build. |

## Run locally

Prerequisites: JDK 17+ (21 recommended), Maven 3.9+, Node 18+ with npm, and
optionally `ffmpeg`/`ffprobe` on `PATH`. `ffmpeg` is optional for the
security checks; real media probing, thumbnails and exports need it.

The helper scripts use `JAVA_HOME`, `java` and `mvn` from your environment. They
also recognize a standalone toolchain under `~/Documents/Tools` (override with
`REELO_TOOLS=/path/to/tools`). On Windows, run the equivalent Maven/npm commands
directly from `backend/` and `frontend/`.

### 1. Start the backend — terminal 1

```bash
cd /path/to/reelo-studio
./scripts/run-backend.sh
```

Runs on `http://localhost:8080`. API under `/api`, protected media under `/files`,
health at `/actuator/health`. Runtime files go to `reelo-studio/storage/`.

### 2. Start the frontend — terminal 2

```bash
cd /path/to/reelo-studio
./scripts/run-frontend.sh
```

Open **http://localhost:5173**. Vite proxies `/api` and `/files` to port 8080 so
browser cookies are first-party (required for the secure session).

### 3. First-run setup

There is no default account. On first visit you get the **Create the workspace**
screen. Register the administrator with any email and a password of 12–128
characters containing uppercase, lowercase, a number and a symbol, e.g.
`Reelo#Admin2026!`. You are signed in automatically.

> If upgrading an existing installation, all previous projects remain; the first
> user created becomes ADMIN and can open them.

## How to verify access and security features

1. **Authentication gate** — Before setup, open http://localhost:8080/api/projects directly: JSON `401`. The UI only shows the auth screen. After setup, reload: still signed in via the HttpOnly `REELO_SESSION` cookie (visible in browser DevTools → Network → `Set-Cookie`; not readable by JavaScript).
2. **RBAC & user provisioning** — As admin, open **Administration** in the sidebar → **Add user**, create one `EDITOR` and one `VIEWER` (passwords must pass the policy). Sign out, sign in as each:
   - Editor: can create projects, upload and export; does **not** see Administration and gets `403` from `/api/admin/users`, `/api/settings/providers` and `/actuator/metrics`.
   - Viewer: sees a read-only banner in the editor and no create/delete controls on Projects. Direct `POST /api/projects` returns `403`; viewing projects returns `200`.
3. **CSRF** — With an authenticated cookie, call `POST /api/projects` without `X-CSRF-Token`: `403`. The UI automatically reads the `REELO_CSRF` cookie and sends the header on every mutation; a successful create appears in the projects list and audit log.
4. **Lockout and reset** — Sign out, enter the wrong password 5 times: the 5th returns `423 Locked`; even the correct password is refused until lockout expires (15 min default; configurable). Sign in as admin → Administration → **Reset password** for that user: sets a fresh password, clears lockout, revokes existing sessions, and the user can sign in immediately.
5. **Session revocation on role change/deactivation** — While a user is signed in, change their role or click **Deactivate** in another browser/profile. Their next API call is `401` and the UI returns to sign-in. Deactivated accounts cannot sign in.
6. **Last-admin protection** — As the only admin you cannot change your own role/active state in the UI; an API `PATCH /api/admin/users/{yourId}` with `{"active":false}` or `{"role":"EDITOR"}` returns `409`.
7. **Encrypted credentials at rest** — As admin open editor Settings and save a provider key (or `PUT /api/settings/providers/pexels` with `{"method":"key","value":"my-secret"}`). Open `storage/settings.json`: the value is `enc:v1:...`, not plaintext. `GET /api/settings/providers` returns only connected state/method, never the value. The key lives in `storage/.reelo-master.key` (mode `0600`) unless `REELO_SECRET_KEY` is supplied.
8. **Audit log** — Administration → **Audit log** shows timestamp, actor/email/role, action, resource, outcome, details, source IP and user agent. Filter by action/outcome, e.g. `auth.login` + `FAILURE` shows failed attempts. Confirm no password/token/provider secret appears.
9. **Observability** — `curl http://localhost:8080/actuator/health` returns `{"status":"UP"}` publicly. `/actuator/metrics`, `/actuator/info` and `/actuator/prometheus` return `401` unauthenticated / `403` for non-admins and `200` for an admin session (e.g. view Prometheus text in a prompt through an admin browser cookie).
10. **Self-service password rotation** — `PUT /api/auth/password` with `{"currentPassword":"…","newPassword":"…"}` (admin or any role) rotates the caller's cookie/session and revokes all their other sessions. Old cookies stop working.

### Automated verification

```bash
cd /path/to/reelo-studio
./scripts/test-all.sh
```

This runs Maven tests against an in-memory H2 database and a temporary test
storage directory (`backend/target/test-storage`), then type-checks and builds the
frontend. Expected: `BUILD SUCCESS`, 4 test classes passing, Vite production build
successful. The backend suite covers the security lifecycle, a real-HTTP
consecutive-mutation CSRF cookie test, and two encryption-at-rest tests.

## Run with Docker

The multi-stage [Dockerfile](./Dockerfile) builds the React frontend, bundles it into
the Spring Boot executable jar, and runs everything as a single non-root service.
The runtime image includes `ffmpeg`/`ffprobe` and DejaVu fonts for rendering. No
Node, Java, Maven or Vite process is needed at runtime, and the browser uses one
origin on port 8080.

### Build and run with Docker

```bash
docker build -t reelo-studio:latest .

docker run -d \
  --name reelo-studio \
  -p 8080:8080 \
  -v reelo-data:/app/data \
  -v reelo-storage:/app/storage \
  reelo-studio:latest
```

Open **http://localhost:8080** and complete the first-run administrator setup.
If port 8080 is already in use, publish another host port, e.g. `-p 8081:8080`.

```bash
docker ps --filter name=reelo-studio
docker logs -f reelo-studio
curl http://localhost:8080/actuator/health
docker stop reelo-studio && docker rm reelo-studio
```

- **Database:** `/app/data` → named volume `reelo-data` (H2 file database).
- **Media, exports, settings and key:** `/app/storage` → named volume `reelo-storage`.
- **Non-root:** runtime process is UID/GID `10001` (`reelo`).
- **Health check:** `GET /actuator/health` every 30 seconds inside the container.
- **Same origin:** the SPA is served at `/`, with deep links like `/admin` and
  `/editor/{id}` forwarded to `index.html`; API remains under `/api`.

### Or run with Docker Compose

```bash
docker compose up --build -d     # http://localhost:8080
docker compose ps
docker compose logs -f reelo
docker compose down              # keeps named volumes and data
# docker compose down -v         # also deletes payload/media volumes
```

For a production/staging deployment behind an HTTPS reverse proxy, keep a fixed
`REELO_SECRET_KEY` in a secret manager and pass it as an environment variable (do
not regenerate it on each container replacement, or previously stored provider
credentials become unrecoverable), set `REELO_COOKIE_SECURE=true`, and back up
both volumes. Without `REELO_SECRET_KEY`, a random key is generated once inside
`/app/storage` and reused across restarts as long as that volume is preserved.

The image bundles ffmpeg and fonts. Optional macOS `say` voiceovers are unavailable
on Linux; optional Whisper captions and `rembg` matting require their extra CLI
tools to be installed/configured separately.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `REELO_SECRET_KEY` | auto-generated at `storage/.reelo-master.key` | Base64-encoded 32-byte AES-256 key for provider credential encryption. **Set this from a secret manager in production and back it up; losing it makes stored provider credentials unrecoverable.** Generate with `openssl rand -base64 32`. |
| `REELO_COOKIE_SECURE` | `false` | Set `true` when served over HTTPS so session cookies carry `Secure`. |
| `REELO_SESSION_TTL` | `8h` | Session lifetime (Spring duration syntax). |
| `REELO_MAX_FAILED_LOGINS` | `5` | Failures before temporary lockout. |
| `REELO_LOCKOUT_DURATION` | `15m` | Lockout length (clamped to max 24h). |
| `REELO_BCRYPT_STRENGTH` | `12` | BCrypt work factor. |
| `APP_STORAGE_ROOT` | `../storage` (from backend dir); `/app/storage` in Docker | Runtime storage root for media, exports, encrypted settings and key file. |
| `H2_CONSOLE_ENABLED` | `false` | Keep disabled in production; H2 console bypasses API RBAC if enabled. |
| `app.cors.allowed-origins` / `APP_CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Explicit comma-separated origin allow-list. Wildcards are rejected because credentials are enabled. |

Production behind a TLS-terminating reverse proxy: set `REELO_COOKIE_SECURE=true`,
keep the app on a private network, back up the H2 data directory and key file (or
use an external key and managed database), and tighten `app.cors.allowed-origins`.

## Original editor capabilities (preserved)

- Project dashboard, create/delete, templates gallery, multi-track timeline with drag/drop, trim, split, undo/redo, snapping, autosave
- Video/audio/image uploads, thumbnails, filmstrips, waveforms, stock search via Pexels/Jamendo keys
- Real-time preview; filters, transitions, speed/reverse, Ken Burns, chroma key, text/shapes, picture-in-picture
- Browser screen/webcam/mic recording
- Async `ffmpeg` export to MP4/GIF/MP3 at 480p/720p/1080p/4K
- Optional AI features: Anthropic-powered edit assistant with deterministic rule-engine fallback, auto-captions via Whisper CLI, background removal via `rembg`, macOS `say` voiceovers, thumbnail scene labels

## Limitations and not yet included

Reelo is an early-stage project. It does not yet have SSO/SAML/OIDC or SCIM,
MFA/passkeys, fine-grained per-project ACLs, multi-tenant isolation, external
KMS/Vault integration or key rotation, Postgres/Flyway migrations, object storage,
antivirus scanning, email notifications, distributed rate limiting, or formal
load/penetration testing. The CSP allows inline styles/scripts because the existing
React UI and Vite dev tooling use them. H2 is a local file database and not a
clustered production database, and the project has no SOC 2 or ISO 27001
certification.

## License

Released under the [MIT License](./LICENSE). Copyright © 2026 Rajneesh Kumar Aggarwal.
You may use, modify, distribute and commercialize the software subject to
including the copyright notice and permission notice.

## Continuous integration

Every push and pull request to `main` runs [GitHub Actions CI](./.github/workflows/ci.yml):

- **Backend tests** — Java 21, `mvn clean verify` (security lifecycle, real-HTTP CSRF cookie flow, encryption-at-rest tests)
- **Frontend build** — Node 22, `npm ci` and strict TypeScript + Vite production build
- **Docker image & smoke test** — builds the production image, starts it, waits for a healthy actuator status, verifies the bundled SPA and protected API, confirms ffmpeg is present and the runtime is non-root

## Manual API examples (curl)

Cookie-authenticated writes need the CSRF header. The browser SPA does this
automatically. Script:

```bash
BASE=http://localhost:8080
JAR=/tmp/reelo-cookies.txt; rm -f "$JAR"
curl -sS -c "$JAR" -b "$JAR" "$BASE/api/auth/status" >/dev/null
CSRF=$(awk '$6=="REELO_CSRF"{print $7}' "$JAR")
curl -sS -c "$JAR" -b "$JAR" -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
  -d '{"name":"Local Admin","email":"admin@example.com","password":"Reelo#Admin2026!"}' \
  "$BASE/api/auth/setup"
curl -sS -b "$JAR" "$BASE/api/admin/audit?limit=20"
```

See [`API_CONTRACT.md`](./API_CONTRACT.md) for editor endpoints and the
authentication/admin endpoints.
