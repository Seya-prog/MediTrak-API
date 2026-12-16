# MediTrack API Standard & Specification

## 1. Error Response Envelope

Every error response (4xx, 413, 429, 500) is formatted by `AllExceptionsFilter`:

```json
{
  "statusCode": 404,
  "message": "Appointment not found",
  "requestId": "9f8c2c52-8871-4e7a-a9d4-6e3f0fd39a7d",
  "timestamp": "2026-12-16T08:00:00.000Z"
}
```

- `X-Request-Id` is propagated from incoming safe headers or generated as a UUID v4 in `RequestIdMiddleware`.
- Unhandled `500` errors always return `"message": "Internal server error"` with zero stack trace or internal error details leaked.

---

## 2. 403 vs 404 Privacy Standard

- **403 Forbidden**: Returned by `RolesGuard` when the authenticated user's role is *never* permitted to perform the action (e.g., `PATIENT` calling `PATCH /api/clinics/:id`, `PATCH /api/appointments/:id/status`, or `POST /api/appointments/:id/report`; `DOCTOR`/`STAFF` calling `POST /api/appointments`).
- **404 Not Found**: Returned with an identical message to a missing ID when an authenticated user targets a specific private resource they do not own or are not assigned to (e.g., `PATIENT` reading/cancelling another patient's appointment, `DOCTOR` editing an unassigned clinic/appointment or calling `DELETE /api/appointments/:id`, non-owners viewing an unpublished clinic draft).

### Roles & Permissions Matrix

| Action | PATIENT | DOCTOR | STAFF |
| --- | --- | --- | --- |
| Browse published clinics & schedules | Allowed | Allowed | Allowed |
| View unpublished clinic / draft | `404` | Own department only, else `404` | Allowed |
| Create / update clinic listing | `403` | Own clinic only, else `404` | Allowed |
| Book appointment | Allowed (`patientId = user.id`) | `403` | `403` |
| List appointments (`GET /api/appointments`) | Own only | Assigned only | All |
| Read single appointment | If `patientId === user.id`, else `404` | If `doctorId === user.id`, else `404` | Allowed |
| Cancel appointment (`DELETE /api/appointments/:id`) | If owner & `BOOKED` (`COMPLETED -> 409`), else `404` | `404` | Allowed (`COMPLETED -> 409`) |
| Advance appointment status | `403` | If assigned & valid transition, else `404` | Allowed |
| Upload lab report | `403` | If assigned, else `404` | Allowed |
| Download lab report | If owner, else `404` | If assigned, else `404` | Allowed |

---

## 3. Clinics Querying, Sorting & Pagination

`GET /api/clinics` supports:
- **Filters**: `specialty`, `building`, `isPublished` (`true`/`false`), `search` (matches name/specialty/building), `dateFrom`, `dateTo` (ISO-8601).
- **Sorting**: `sortBy=nextAvailableAt|name`, `sortOrder=asc|desc` (non-mutating copy).
- **Pagination**: `page` (default `1`), `limit` (default `10`, max `100`). Total matching count is returned in the `X-Total-Count` response header.
- **Static routes**: `/api/clinics/published` and `/api/clinics/upcoming` are declared before dynamic `:id` routes.

---

## 4. Appointment State Machine

```text
BOOKED ──> CHECKED_IN ──> COMPLETED   (terminal — cancel or update -> 409 Conflict)
  │            │
  └──> CANCELLED <──┘                 (terminal — update or re-cancel -> 409 Conflict)
```

- Invalid state jumps (e.g., `BOOKED -> COMPLETED`) throw `409 ConflictException`.
- Cancelling a `COMPLETED` appointment throws `409 ConflictException` even for `STAFF`.
- Patients can only cancel appointments in the `BOOKED` state (`CHECKED_IN -> 409`).

---

## 5. Private File Uploads & Sharp Processing

- Stored locally under `./uploads` (configurable via `UPLOADS_DIR`, gitignored, never exposed via static file middleware).
- Filenames are server-generated (`${Date.now()}-${randomHex}${ext}`); `file.originalname` is never used on disk.
- Maximum size: `5 MB` (`LIMIT_FILE_SIZE` mapped to `413 Payload Too Large`).
- Allowed MIME types:
  - Lab reports: `application/pdf`, `image/jpeg`, `image/png`
  - Clinic banners: `image/jpeg`, `image/png`
- Real magic-byte verification checks file headers (`%PDF-`, PNG signature, JPEG SOI) after upload; spoofed files are deleted immediately and rejected with `400 Bad Request`.
- JPEG and PNG uploads are processed asynchronously with `sharp` (auto-rotate, EXIF/metadata stripped, resized within max bounds without enlargement, cleanly re-encoded).
- Orphan cleanup deletes files immediately if authorization or validation fails; replacement/deletion removes previous files.

---

## 6. Real-Time WebSocket Contract (`/notifications`)

- Connect via Socket.IO to namespace `/notifications` with `{ auth: { token: "<accessToken>" } }` or `Authorization: Bearer <accessToken>`.
- Unauthenticated or invalid tokens are disconnected immediately.
- Events emitted only to authorized rooms (`user:<patientId>`, `user:<doctorId>`, `role:staff`):
  - `appointment.created`
  - `appointment.updated`
  - `appointment.cancelled`
  - `appointment.reportUploaded`
- Utility event: emit `ping` with `{ message }` to receive `pong`.

---

## 7. AI Triage Contract (`POST /api/ai/triage`)

- Request: `{ symptoms: string, age?: number, durationDays?: number, strict?: boolean }`.
- Response: `{ recommendedSpecialty, urgencyLevel, summary, preVisitChecklist, disclaimer, source: "ai" | "fallback", degraded: boolean }`.
- Timeout enforced via `AbortController` (`AI_TIMEOUT_MS`, default `5000` ms).
- When `strict` is `false`/omitted, failures degrade safely to rule-based specialty routing (`degraded: true`); when `strict: true`, timeouts return `504 Gateway Timeout` and upstream failures return `503 Service Unavailable`.
