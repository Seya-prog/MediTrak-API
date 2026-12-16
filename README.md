# MediTrack API

**Outpatient Clinic, Appointment & Lab Report Management Backend (NestJS + TypeScript ESM)**

MediTrack API is a secure, modular NestJS backend that enables patients to discover clinic departments and doctors, book and track medical appointments, and access private lab reports, while empowering doctors and clinic staff to manage schedules, appointment states, diagnostic uploads, real-time notifications, and AI-assisted clinical triage behind a unified security and authorization pipeline.

---

## Architecture & Request Lifecycle

### Layer Responsibilities

| Layer | Folder / Files | Responsibility | Never Does |
| --- | --- | --- | --- |
| **Pipeline** | `src/common/` | Request IDs, structured Nest Logger, timing, global exception envelope, rate limiting, JWT & role guards | Domain / business rules |
| **Controllers** | `*.controller.ts` | Parse `@Param`, `@Query`, `@Body`, `@UploadedFile`, apply route decorators, delegate to one service call | Read/write arrays or hold ownership logic |
| **Policies** | `src/common/policies/` | Pure boolean decision functions (`ClinicPolicy`, `AppointmentPolicy`) with exhaustive `never` checks | Touch arrays, read HTTP objects, throw exceptions |
| **Services** | `*.service.ts` | Business invariants, state-machine validation, service-level policy re-checks, storage & mail/realtime triggers | Know about Express `Request`/`Response` |
| **DTOs** | `*/dto/` | Input validation & transformation via `class-validator` + Swagger `@ApiProperty` | Hold business logic |
| **Storage** | In-memory arrays + `./uploads` | Hold domain records and private uploaded files (never served statically) | Accessed outside a service |

### Request Lifecycle Order

```text
Request
  -> RequestIdMiddleware & LoggerMiddleware   (assign X-Request-Id, log request)
  -> ThrottlerGuard -> JwtAuthGuard -> RolesGuard -> Ownership/Policy Guard   (can this caller enter?)
  -> RequestTimeInterceptor (before)          (start timer)
  -> ValidationPipe                           (whitelist, forbidNonWhitelisted, transform DTOs)
  -> Controller -> Service -> Policy re-check (domain invariants & storage)
  -> RequestTimeInterceptor (after)           (log execution duration)
  -> Response

* Any error thrown at any stage is caught by AllExceptionsFilter and normalized to:
  { statusCode, message, requestId, timestamp } (masking internal details & stacks on 500)
```

---

## Quick Start

### Prerequisites

- **Node.js** 20+ (LTS recommended; tested with Node 22/26 via `nvm`)
- **npm** 10+

### Install & Run

```bash
# 1. Install dependencies
npm install

# 2. Create your local environment file (never committed to Git)
cp .env.example .env

# 3. Start the API in watch mode
npm run start:dev
```

Once running:
- **Health endpoint**: `http://localhost:3000/api`
- **Swagger / OpenAPI UI**: `http://localhost:3000/api/docs`
- **Postman Collection**: import [docs/MediTrack.postman_collection.json](docs/MediTrack.postman_collection.json)
- **WebSocket Gateway**: `ws://localhost:3000/notifications` (Socket.IO, JWT required)

### Build, Test & Lint

```bash
npm test            # Vitest unit tests (policies, guards, services, filters, interceptors, mail, uploads, AI)
npm run test:e2e    # Supertest E2E suite (authorization, 403 vs 404, uploads, sharp, WS, AI, throttling)
npm run build       # TypeScript production build (dist/)
npm run lint        # oxlint static analysis (0 warnings / 0 errors)
npm start           # Run compiled dist/main.js
```

---

## Environment Variables (`.env.example`)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | No | `3000` | HTTP server port |
| `CORS_ORIGIN` | No | `http://localhost:3000,http://localhost:5173` | Comma-separated allowed browser origins |
| `JWT_ACCESS_SECRET` (or `JWT_SECRET`) | **Yes** | — | Access JWT signing secret (app fails fast via `getOrThrow` if missing) |
| `JWT_REFRESH_SECRET` | **Yes** | — | Separate secret for rotating refresh JWTs (`getOrThrow`) |
| `JWT_EXPIRES_IN` | No | `15m` | Access token TTL |
| `JWT_REFRESH_EXPIRES_IN` | No | `7d` | Refresh token TTL |
| `SEED_STAFF_EMAIL` / `SEED_STAFF_PASSWORD` | No | — | Optional extra staff account hashed with bcrypt at startup |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | No | JSON transport | Sandbox SMTP (Mailtrap/Ethereal); `secure: port === 465` |
| `UPLOADS_DIR` | No | `./uploads` | Private local disk storage directory (gitignored) |
| `AI_API_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_MS` | No | Fallback triage | OpenAI-compatible AI endpoint; `AbortController` timeout (`5000` ms) |

---

## Seeded Demo Accounts

Passwords are hashed asynchronously at startup with **bcrypt (cost 12)**:

| Persona | Email | Password | Role |
| --- | --- | --- | --- |
| Patient 1 | `patient1@meditrack.local` | `Patient123!` | `patient` |
| Patient 2 | `patient2@meditrack.local` | `Patient123!` | `patient` |
| Doctor 1 (Cardiology lead) | `doctor1@meditrack.local` | `Doctor123!` | `doctor` |
| Doctor 2 (Neurology lead) | `doctor2@meditrack.local` | `Doctor123!` | `doctor` |
| Staff Admin | `staff@meditrack.local` | `Staff123!` | `staff` |

---

## Endpoint Reference

See [docs/api-standard.md](docs/api-standard.md) for the complete 403 vs 404 privacy rules, error envelope schema, and state-machine specification.

| Method & Path | Access | Success | Common Errors |
| --- | --- | --- | --- |
| `GET /api` | Public (`@SkipThrottle()`) | `200` | — |
| `POST /api/auth/register` | Public | `201` | `400, 409, 429` |
| `POST /api/auth/login` | Public (`5/60s` throttle) | `200` | `400, 401, 429` |
| `POST /api/auth/refresh` | Public | `200` | `400, 401` |
| `POST /api/auth/logout` | Signed in | `200` | `401` |
| `GET /api/auth/me` | Signed in | `200` | `401` |
| `GET /api/users/me` | Signed in | `200` | `401` |
| `GET /api/clinics` | Public (published) / Signed in (`X-Total-Count`) | `200` | `400, 429` |
| `GET /api/clinics/published` | Public | `200` | `429` |
| `GET /api/clinics/upcoming` | Public | `200` | `429` |
| `GET /api/clinics/:id` | Public if published, else `staff` or owning `doctor` | `200` | `404` |
| `POST /api/clinics` | `staff`, `doctor` (`30/60s`) | `201` | `400, 401, 403, 429` |
| `PATCH /api/clinics/:id` | `staff`, owning `doctor` (`30/60s`) | `200` | `400, 401, 403, 404, 429` |
| `DELETE /api/clinics/:id` | `staff`, owning `doctor` (`30/60s`) | `200` | `401, 403, 404, 429` |
| `PATCH /api/clinics/:id/slots/:slotId` | `staff`, owning `doctor` (`30/60s`) | `200` | `400, 401, 403, 404, 429` |
| `POST /api/clinics/:id/banner` | `staff`, owning `doctor` (`10/60s`, JPEG/PNG + Sharp) | `201` | `400, 401, 403, 404, 413, 429` |
| `GET /api/clinics/:id/banner` | Public if published, else `staff` or owning `doctor` | `200` | `404` |
| `GET /api/appointments` | Signed in (filtered by role) | `200` | `401, 429` |
| `POST /api/appointments` | `patient` (`30/60s`, `patientId` from JWT) | `201` | `400, 401, 403, 429` |
| `GET /api/appointments/:id` | Owner `patient`, assigned `doctor`, `staff` | `200` | `401, 404` |
| `PATCH /api/appointments/:id/status` | Assigned `doctor`, `staff` (`30/60s`) | `200` | `400, 401, 403, 404, 409` |
| `DELETE /api/appointments/:id` | Owner `patient` (`BOOKED`), `staff` (`30/60s`) | `200` | `401, 404, 409` |
| `POST /api/appointments/:id/report` | Assigned `doctor`, `staff` (`10/60s`, PDF/JPEG/PNG <= 5 MB) | `201` | `400, 401, 403, 404, 413, 429` |
| `GET /api/appointments/:id/report` | Owner `patient`, assigned `doctor`, `staff` | `200` | `401, 404` |
| `POST /api/ai/triage` | Signed in (`15/60s`, AI + timeout + fallback) | `200` | `400, 401, 429, 503, 504` |
| `WS /notifications` | Signed in (`auth.token` or `Bearer` header) | Events: `appointment.created`, `appointment.updated`, `appointment.cancelled`, `appointment.reportUploaded`, `ping`/`pong` | Disconnected on invalid JWT |

---

## Security & Threat Model

| Threat | Mitigation Implemented |
| --- | --- |
| **Brute-force & credential stuffing** | Global `@nestjs/throttler` (`100/60s`) plus strict `5/60s` throttle on `POST /api/auth/login`; identical `401 Invalid credentials` for unknown email and wrong password. |
| **Password & secret exposure** | Passwords hashed asynchronously with `bcrypt` (cost 12); `toSafeUser()` strips `passwordHash` and `refreshHash`; `.env` is gitignored; JWT secrets fail fast via `ConfigService.getOrThrow`. |
| **Refresh token replay / theft** | Separate `JWT_REFRESH_SECRET`; tokens carry `tokenType: 'access' \| 'refresh'`; refresh tokens are SHA-256 digested + bcrypt-hashed, rotated on every `/refresh`, revoked on reuse or `/logout`. |
| **IDOR & Medical Record Enumeration** | Strict **403 vs 404 Privacy Rule**: roles never allowed to perform an action receive `403`, while unauthorized access to a specific private record returns `404 Not Found` (indistinguishable from a non-existent ID). Enforced in both Guards and Services via pure `AppointmentPolicy` & `ClinicPolicy`. |
| **Mass assignment & privilege escalation** | Global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` rejects unexpected fields (`roles`, `ownerId`, `patientId`, `status` on create) with `400`; registration hardcodes `['patient']`; appointment booking derives `patientId` strictly from `req.user.id`. |
| **Malicious / polyglot uploads & EXIF leaks** | 5 MB cap (`413`), Multer MIME allowlist (`400`), real **magic-byte signature verification** (`%PDF-`, PNG, JPEG) rejecting disguised `.exe` files, asynchronous `sharp` re-encoding & EXIF metadata stripping, server-generated filenames (never `originalname`), path-traversal guards, private `./uploads` storage (never served statically), and immediate orphan & replacement file cleanup. |
| **Email HTML injection / XSS** | `escapeHtml()` sanitizes all user and clinic/doctor names before HTML interpolation; email provider errors are caught and logged so mail outages never roll back API state changes. |
| **WebSocket unauthorized eavesdropping** | `/notifications` gateway verifies access JWT on `handleConnection` and routes events strictly to `user:<patientId>`, `user:<doctorId>`, and `role:staff` rooms. |
| **AI provider downtime / hanging sockets** | `AiService` enforces an `AbortController` timeout (`AI_TIMEOUT_MS`), logs failures cleanly, and degrades gracefully to rule-based specialty triage (or returns `503`/`504` when `strict: true`). |
| **Stack trace leakage & missing HTTP headers** | `AllExceptionsFilter` masks 5xx internals; `helmet()` sets security headers; CORS is restricted to `CORS_ORIGIN`. |

---

## Defense & Engineering Notes

- **Why a Guard instead of Middleware for auth/ownership?** Middleware runs before NestJS resolves the route handler and metadata, so it cannot read `@Public()`, `@Roles()`, or `@RequireAppointmentAction()` via `Reflector`. Guards have `ExecutionContext`, making them the right place for auth and authorization decisions.
- **What happens if two concurrent requests hit an endpoint?** Because Node.js is single-threaded for JS execution and in-memory mutations are synchronous between awaits, status transitions are atomic in-memory. With a real relational database (PostgreSQL), we would wrap state transitions in transactions with optimistic locking (`WHERE id = $1 AND status = $2`) or `SELECT ... FOR UPDATE` and add unique constraints on user emails.
- **What happens when the AI service is down or slow?** `AiService` aborts the upstream HTTP request after `AI_TIMEOUT_MS` using `AbortController`, logs the failure via Nest `Logger`, and returns a deterministic clinical routing fallback (`source: 'fallback', degraded: true`) so patients are never blocked—or returns `504`/`503` when `strict: true` is requested.
- **Why async I/O and Sharp instead of synchronous work?** Password hashing (`bcrypt`), file reads/deletes (`fs/promises`), and image processing (`sharp` via libvips thread pool) all execute off the Node.js event loop so concurrent API requests stay responsive.
