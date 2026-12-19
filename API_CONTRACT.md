# Reelo Enterprise — API Contract

Base URL: `http://localhost:8080/api`
Static files: `http://localhost:8080/files/**` (uploaded media, thumbnails, exports)

All request/response bodies are JSON unless noted (media upload is `multipart/form-data`).

## Data model

### Project
```json
{
  "id": "uuid",
  "name": "Summer Trip 2026",
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "createdAt": "ISO-8601",
  "updatedAt": "ISO-8601",
  "timeline": { "version": 1, "tracks": [ /* Track[] */ ] }
}
```

### MediaAsset
```json
{
  "id": "uuid",
  "projectId": "uuid",
  "originalName": "clip.mp4",
  "type": "VIDEO | AUDIO | IMAGE",
  "mimeType": "video/mp4",
  "sizeBytes": 12345678,
  "durationSec": 18.4,
  "width": 1920,
  "height": 1080,
  "url": "/files/media/uuid.mp4",
  "thumbnailUrl": "/files/thumbnails/uuid.jpg",
  "createdAt": "ISO-8601"
}
```

### Timeline / Track / Clip
```json
{
  "version": 1,
  "tracks": [
    {
      "id": "track-1",
      "type": "VIDEO | AUDIO | TEXT",
      "clips": [
        {
          "id": "clip-1",
          "type": "VIDEO | AUDIO | IMAGE | TEXT",
          "assetId": "uuid",        // null for TEXT clips
          "start": 0.0,              // position on timeline (sec)
          "duration": 6.0,           // clip length on timeline (sec)
          "inPoint": 2.0,            // trim start within the source (sec)
          "volume": 1.0,             // 0..1 (audio/video)
          "x": 40, "y": 900,         // overlay position (TEXT/IMAGE)
          "scale": 1.0,
          "text": "Summer 2026",     // TEXT only
          "fontSize": 48,            // TEXT only
          "color": "#FFFFFF",        // TEXT only
          "fontFamily": "Inter"      // TEXT only
        }
      ]
    }
  ]
}
```

### ExportJob
```json
{
  "id": "uuid",
  "projectId": "uuid",
  "status": "QUEUED | RENDERING | DONE | FAILED",
  "progress": 0.35,                 // 0..1
  "format": "MP4 | GIF | MP3",
  "resolution": "480p | 720p | 1080p | 4K",
  "fps": 30,
  "downloadUrl": "/files/exports/uuid.mp4",
  "error": null,
  "createdAt": "ISO-8601"
}
```

## Endpoints

### Projects
| Method | Path | Body | Returns |
|---|---|---|---|
| GET    | `/projects` | — | `Project[]` |
| POST   | `/projects` | `{ name, width?, height?, fps? }` | `Project` |
| GET    | `/projects/{id}` | — | `Project` |
| PUT    | `/projects/{id}` | `{ name?, timeline? }` | `Project` |
| DELETE | `/projects/{id}` | — | `204` |

### Media
| Method | Path | Body | Returns |
|---|---|---|---|
| POST   | `/projects/{id}/media` | `multipart: file` | `MediaAsset` |
| GET    | `/projects/{id}/media` | — | `MediaAsset[]` |
| DELETE | `/media/{id}` | — | `204` |

### Export (ffmpeg)
| Method | Path | Body | Returns |
|---|---|---|---|
| POST   | `/projects/{id}/export` | `{ format, resolution, fps, compression }` * | `ExportJob` (QUEUED) |

\* `compression` is one of `"low" | "medium" | "high"` (amount of compression applied — `high` = smaller file/lower quality).
| GET    | `/exports/{jobId}` | — | `ExportJob` (poll for `progress`/`status`) |

Front end flow: create project → upload media → edit timeline (PUT) → POST export → poll GET export → download `downloadUrl`.

---

# Enterprise API (authentication, RBAC, audit)

All `/api/**` and `/files/**` endpoints now require an authenticated session unless
noted public. The previous editor endpoints are unchanged for authorized users.

## Sessions and CSRF

- Sign-in issues an opaque random token in the `REELO_SESSION` cookie:
  `HttpOnly; SameSite=Lax; Path=/; Max-Age=<ttl>` (adds `Secure` when configured/HTTPS).
- A readable `REELO_CSRF` cookie is issued on safe requests. Every `POST`, `PUT`,
  `PATCH` or `DELETE` must send the same value in the `X-CSRF-Token` header; otherwise
  the API returns `403`. API clients may alternatively present `Authorization: Bearer <token>`
  for reads, but unsafe methods still require the CSRF header.
- Unauthenticated API requests return `401` JSON; insufficient role returns `403` JSON.
- Error shape: `{"timestamp":"ISO-8601","status":401,"error":"Unauthorized","message":"..."}`.

## Auth endpoints

| Method | Path | Access | Body | Returns |
|---|---|---|---|---|
| GET | `/api/auth/status` | public | — | `{ initialized, authenticated, user }` (`user` is `{id,name,email,role}` or null) |
| POST | `/api/auth/setup` | public only while no users exist | `{ name, email, password }` | `201 { user, expiresAt }` + session cookie. `409` once initialized. |
| POST | `/api/auth/login` | public | `{ email, password }` | `200 { user, expiresAt }` + session cookie. `401` invalid credentials; `423` locked. |
| POST | `/api/auth/logout` | authenticated | — | `204`, revokes current server-side session and expires cookie |
| PUT | `/api/auth/password` | authenticated | `{ currentPassword, newPassword }` | `200 { user, expiresAt }` + rotated cookie; revokes all other sessions |

Password policy: 12–128 characters with uppercase, lowercase, a digit and a symbol.
Default lockout: 5 failed attempts → 15 minutes (`REELO_MAX_FAILED_LOGINS`, `REELO_LOCKOUT_DURATION`).

## Administration endpoints (ADMIN role only)

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/admin/users` | — | `AdminUser[]` (`id,name,email,role,active,locked,createdAt,lastLoginAt,updatedAt`) |
| POST | `/api/admin/users` | `{ name, email, password, role }` role = `ADMIN\|EDITOR\|VIEWER` | `AdminUser`; `409` duplicate email |
| PATCH | `/api/admin/users/{id}` | partial `{ name?, role?, active? }` | updated `AdminUser`; revokes the user's sessions when role/active changes |
| POST | `/api/admin/users/{id}/reset-password` | `{ password }` | `204`; updates hash, clears lockout and revokes sessions |
| GET | `/api/admin/audit?limit=100&action=&outcome=` | — | newest-first `AuditEvent[]` (`limit` 1–500, action exact match, outcome `SUCCESS\|FAILURE`) |

Governance rules: the last active ADMIN cannot be demoted/deactivated; admins cannot
demote/deactivate themselves (`409`). Accounts are deactivated, never hard-deleted.

## Authorization matrix

| Endpoint area | ADMIN | EDITOR | VIEWER | Anonymous |
|---|---|---|---|---|
| `GET /api/auth/status`, `POST /api/auth/login`, `POST /api/auth/setup` (first run only) | yes | yes | yes | yes |
| `GET /api/projects/**`, `GET /api/media/**`, `GET /files/**`, capability GETs | yes | yes | yes | `401` |
| Project/media/export/stock/assist/voiceover/captions mutations (`POST/PUT/PATCH/DELETE /api/**`) | yes | yes | `403` | `401` |
| `/api/admin/**`, `/api/settings/**`, `/api/oauth/**` | yes | `403` | `403` | `401` |
| `GET /actuator/health` | public status only | public | public | public |
| other `/actuator/**` (info, metrics, prometheus) | yes | `403` | `403` | `401` |

`POST /api/auth/logout` and `PUT /api/auth/password` require any authenticated role.

## Audit actions recorded

`auth.setup`, `auth.login` (SUCCESS/FAILURE incl. lockout), `auth.logout`,
`auth.password.changed`, `user.created`, `user.updated`, `user.password_reset`,
`project.created`, `project.updated`, `project.deleted`, `media.uploaded`,
`media.deleted`, `export.started`, `settings.provider.connected`,
`settings.provider.disconnected`.

Each event carries actor id/email/role (or the attempted email for failed login),
action, resource type/id, outcome, details, source IP and user agent. Passwords,
hashes, session tokens and provider credential values are never recorded.

## Provider credentials at rest

`PUT /api/settings/providers/{id}` with `{ method: "key"|"account", value }` stores
the value encrypted with AES-256-GCM. `GET /api/settings/providers` returns only
connection state/method/verification status. Legacy plaintext files are encrypted on
startup. The master key comes from `REELO_SECRET_KEY` (base64, 32 bytes) or a
generated `storage/.reelo-master.key` (`0600`).
