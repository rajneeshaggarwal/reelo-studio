# Reelo — Frontend

React 18 + Vite + TypeScript single-page app for the Reelo self-hosted video
editor, wired to the Spring Boot backend described in [`../API_CONTRACT.md`](../API_CONTRACT.md).

## Stack

- React 18 + TypeScript, React Router, plain `fetch` (no axios)
- Vite dev server + production build
- Routes: `/` projects, `/templates`, `/editor/:projectId`, `/admin` (ADMIN only)

## Local development

Start the backend first on **http://localhost:8080** (see the root README).
Then:

```bash
npm install
npm run dev
# or from the repository root: ./scripts/run-frontend.sh
```

Open http://localhost:5173. Vite proxies `/api` and `/files` to the backend so
the `REELO_SESSION` HttpOnly cookie and `REELO_CSRF` cookie are first-party.
There is no default login: the first visit shows the administrator setup screen.

```bash
npm run build     # strict tsc type-check + production build to dist/
npm run preview   # preview the build (also needs API/file routing)
```

## Authentication-aware code

- `src/auth/AuthContext.tsx` owns session state, first-run setup, login/logout
  and handles `401` responses by returning to the sign-in screen.
- `src/api/client.ts` sends the `REELO_CSRF` cookie value as `X-CSRF-Token` on
  mutations and includes credentials on every request.
- `src/components/AuthScreen.tsx` renders setup/sign-in.
- `src/pages/AdminPage.tsx` renders the ADMIN-only user directory and audit log.
- `Sidebar.tsx` shows the signed-in user, role and sign-out; ADMIN additionally
  sees Administration.
- Viewers are read-only; the API enforces it independently of the UI.

## Configuration

Optional build-time variables:

- `VITE_API_BASE_URL` — API base (default `/api` via the dev proxy).
- `VITE_FILES_BASE_URL` — prefix for `/files/...` media URLs (default empty).

For a cross-origin deployment, allow the frontend origin in the backend's
`app.cors.allowed-origins` / `APP_CORS_ALLOWED_ORIGINS`, serve both over HTTPS,
and set `REELO_COOKIE_SECURE=true`.

## Structure

```
src/
  api/client.ts          Typed API client incl. auth, admin users and audit
  auth/AuthContext.tsx   Session provider/hook
  types.ts               Project / MediaAsset / Timeline / Track / Clip / ExportJob
  hooks/useProject.ts    Loads a project and autosaves timeline changes
  pages/
    ProjectHome.tsx      Role-aware project dashboard
    TemplatesGallery.tsx Template gallery
    Editor.tsx           Full editor workspace
    AdminPage.tsx        User administration + audit trail
  components/            Topbar, panels, preview, timeline, dialogs, auth screen
  timeline/              Timeline operations, templates, playback helpers
```
