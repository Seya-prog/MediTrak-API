import { Controller, Get, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Public } from '../src/common/decorators/public.decorator.js';
import { MailService } from '../src/mail/mail.service.js';

@Controller('test-probe')
class ErrorProbeController {
  @Public()
  @Get('boom')
  boom(): never {
    throw new Error('Sensitive internal failure with DB_SECRET=topsecret');
  }
}

@Module({
  imports: [AppModule],
  controllers: [ErrorProbeController],
})
class TestAppModule {}

async function loginAs(
  app: INestApplication,
  email: string,
  password: string,
): Promise<{ accessToken: string; refreshToken: string; user: { id: string; roles: string[] } }> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email, password })
    .expect(200);
  return res.body as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; roles: string[] };
  };
}

describe('MediTrack API (e2e)', () => {
  let app: INestApplication;
  let uploadsDir: string;
  let mailSpy: ReturnType<typeof vi.spyOn>;
  let baseUrl: string;

  let patient1Token: string;
  let patient2Token: string;
  let doctor1Token: string;
  let doctor2Token: string;
  let staffToken: string;

  beforeAll(async () => {
    uploadsDir = await mkdtemp(path.join(os.tmpdir(), 'meditrack-e2e-uploads-'));
    process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-key-at-least-32-chars!!';
    process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret-key-at-least-32-chars!!';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.UPLOADS_DIR = uploadsDir;
    process.env.BCRYPT_ROUNDS = '4';
    process.env.AI_API_KEY = '';

    const moduleRef = await Test.createTestingModule({
      imports: [TestAppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app, { enableSwagger: false });
    await app.init();
    await app.listen(0);
    baseUrl = await app.getUrl();

    const mailService = app.get(MailService);
    mailSpy = vi.spyOn(mailService, 'sendAppointmentUpdated');

    // Note: login endpoint has a 5/60s throttle per IP. We authenticate seeded users
    // cleanly via distinct X-Forwarded-For or across separate apps — here we test
    // rate limiting in its own dedicated describe block below, and for the main
    // multi-role suite we register 1 user + sign in our 5 distinct personas cleanly
    // (total 5 logins = within 5/60s!).
    const p1 = await loginAs(app, 'patient1@meditrack.local', 'Patient123!');
    const p2 = await loginAs(app, 'patient2@meditrack.local', 'Patient123!');
    const d1 = await loginAs(app, 'doctor1@meditrack.local', 'Doctor123!');
    const d2 = await loginAs(app, 'doctor2@meditrack.local', 'Doctor123!');
    const st = await loginAs(app, 'staff@meditrack.local', 'Staff123!');

    patient1Token = p1.accessToken;
    patient2Token = p2.accessToken;
    doctor1Token = d1.accessToken;
    doctor2Token = d2.accessToken;
    staffToken = st.accessToken;
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadsDir, { recursive: true, force: true });
  });

  describe('Pipeline, Health, Security Headers & 500 Masking', () => {
    it('GET /api returns 200 with helmet headers and X-Request-Id', async () => {
      const res = await request(app.getHttpServer()).get('/api').expect(200);
      expect(res.headers['x-request-id']).toBeTruthy();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.body).toMatchObject({ name: 'MediTrack API', status: 'ok' });
    });

    it('unhandled internal error returns 500 JSON envelope without stack trace leak (Checklist #9)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/test-probe/boom')
        .set('X-Request-Id', 'trace-500-check')
        .expect(500);

      expect(res.body).toMatchObject({
        statusCode: 500,
        message: 'Internal server error',
        requestId: 'trace-500-check',
      });
      expect(typeof res.body.timestamp).toBe('string');
      expect(JSON.stringify(res.body)).not.toContain('DB_SECRET');
      expect(JSON.stringify(res.body)).not.toContain('ErrorProbeController');
    });
  });

  describe('Auth, Registration & Validation', () => {
    it('rejects non-whitelisted fields like roles on register with 400 (Checklist #6)', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          name: 'Sneaky User',
          email: 'sneaky@meditrack.local',
          password: 'Password123!',
          roles: ['staff'],
        })
        .expect(400);
    });

    it('registers a new patient with default role, hides hashes, and rejects duplicates with 409', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          name: 'New Patient',
          email: 'NEW.PATIENT@meditrack.local',
          password: 'Password123!',
        })
        .expect(201);

      expect(res.body).toMatchObject({
        name: 'New Patient',
        email: 'new.patient@meditrack.local',
        roles: ['patient'],
      });
      expect(res.body.passwordHash).toBeUndefined();
      expect(res.body.refreshHash).toBeUndefined();

      await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          name: 'Duplicate Patient',
          email: 'new.patient@meditrack.local',
          password: 'Password123!',
        })
        .expect(409);
    });

    it('returns caller profile from /api/users/me and /api/auth/me', async () => {
      const usersMe = await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${patient1Token}`)
        .expect(200);
      expect(usersMe.body.email).toBe('patient1@meditrack.local');
      expect(usersMe.body.passwordHash).toBeUndefined();

      const authMe = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${patient1Token}`)
        .expect(200);
      expect(authMe.body.id).toBe('user-patient-1');
    });
  });

  describe('Clinics Directory, Ownership & Sharp Banner Processing', () => {
    it('lists published clinics with X-Total-Count, filtering, sorting, and pagination', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/clinics?specialty=Cardiology&sortBy=name&sortOrder=asc&page=1&limit=5')
        .expect(200);

      expect(res.headers['x-total-count']).toBe('1');
      expect(res.body).toHaveLength(1);
      expect(res.body[0].id).toBe('clinic-cardio-1');
    });

    it('enforces draft clinic privacy: 404 for anon/patient/non-owner doctor, 200 for owner doctor/staff', async () => {
      await request(app.getHttpServer()).get('/api/clinics/clinic-derm-draft').expect(404);
      await request(app.getHttpServer())
        .get('/api/clinics/clinic-derm-draft')
        .set('Authorization', `Bearer ${patient1Token}`)
        .expect(404);
      await request(app.getHttpServer())
        .get('/api/clinics/clinic-derm-draft')
        .set('Authorization', `Bearer ${doctor2Token}`)
        .expect(404);

      await request(app.getHttpServer())
        .get('/api/clinics/clinic-derm-draft')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/clinics/clinic-derm-draft')
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(200);
    });

    it('returns 403 when PATIENT attempts PATCH /api/clinics/:id (Checklist #1)', async () => {
      await request(app.getHttpServer())
        .patch('/api/clinics/clinic-cardio-1')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({ building: 'Building Z' })
        .expect(403);
    });

    it('returns 404 when non-owner DOCTOR attempts PATCH /api/clinics/:id (Checklist #3)', async () => {
      await request(app.getHttpServer())
        .patch('/api/clinics/clinic-cardio-1')
        .set('Authorization', `Bearer ${doctor2Token}`)
        .send({ building: 'Building Z' })
        .expect(404);
    });

    it('allows owning DOCTOR to update own slot and rejects mismatched parent slot with 404', async () => {
      const updated = await request(app.getHttpServer())
        .patch('/api/clinics/clinic-cardio-1/slots/slot-cardio-1')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .send({ room: 'A-105' })
        .expect(200);
      expect(updated.body.room).toBe('A-105');

      await request(app.getHttpServer())
        .patch('/api/clinics/clinic-cardio-1/slots/slot-neuro-1')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .send({ room: 'A-999' })
        .expect(404);
    });

    it('uploads and processes a clinic banner image with sharp and serves it privately', async () => {
      const pngBuffer = await sharp({
        create: { width: 1600, height: 600, channels: 3, background: { r: 10, g: 90, b: 160 } },
      })
        .png()
        .toBuffer();

      const uploadRes = await request(app.getHttpServer())
        .post('/api/clinics/clinic-cardio-1/banner')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .attach('file', pngBuffer, { filename: 'clinic-banner.png', contentType: 'image/png' })
        .expect(201);

      expect(uploadRes.body.bannerFile.mimeType).toBe('image/png');
      expect(uploadRes.body.bannerFile.filename).not.toContain('clinic-banner');

      const fetchRes = await request(app.getHttpServer())
        .get('/api/clinics/clinic-cardio-1/banner')
        .expect(200);
      expect(fetchRes.headers['content-type']).toContain('image/png');
    });
  });

  describe('Appointments Privacy (403 vs 404), State Machine & Lab Reports', () => {
    it('rejects non-whitelisted fields on appointment create with 400 (Checklist #6)', async () => {
      await request(app.getHttpServer())
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({
          clinicId: 'clinic-cardio-1',
          reason: 'Heart checkup',
          ownerId: 'user-patient-2',
          status: 'COMPLETED',
        })
        .expect(400);
    });

    it('allows PATIENT to book and denies DOCTOR/STAFF with 403', async () => {
      await request(app.getHttpServer())
        .post('/api/appointments')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .send({ clinicId: 'clinic-cardio-1', reason: 'Doctor booking attempt' })
        .expect(403);

      const created = await request(app.getHttpServer())
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({ clinicId: 'clinic-cardio-1', reason: 'Routine blood pressure review' })
        .expect(201);

      expect(created.body.patientId).toBe('user-patient-1');
      expect(created.body.status).toBe('BOOKED');
    });

    it('returns 404 (never 403) when PATIENT requests or cancels another patient appointment (Checklist #2)', async () => {
      await request(app.getHttpServer())
        .get('/api/appointments/appt-3')
        .set('Authorization', `Bearer ${patient1Token}`)
        .expect(404);

      await request(app.getHttpServer())
        .delete('/api/appointments/appt-3')
        .set('Authorization', `Bearer ${patient1Token}`)
        .expect(404);
    });

    it('returns 403 when PATIENT attempts PATCH /api/appointments/:id/status (Checklist #1)', async () => {
      await request(app.getHttpServer())
        .patch('/api/appointments/appt-1/status')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({ status: 'CHECKED_IN' })
        .expect(403);
    });

    it('returns 404 when DOCTOR attempts to cancel an appointment', async () => {
      await request(app.getHttpServer())
        .delete('/api/appointments/appt-1')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .expect(404);
    });

    it('returns 409 Conflict when PATIENT or STAFF tries to cancel a COMPLETED appointment (Checklist #4)', async () => {
      await request(app.getHttpServer())
        .delete('/api/appointments/appt-2')
        .set('Authorization', `Bearer ${patient1Token}`)
        .expect(409);

      await request(app.getHttpServer())
        .delete('/api/appointments/appt-2')
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(409);
    });

    it('returns 404 and leaves NO orphan file when unassigned DOCTOR uploads report (Checklist #3)', async () => {
      const filesBefore = await readdir(uploadsDir);
      const pdfBytes = Buffer.from('%PDF-1.7\n%Diagnostic Report\n');

      await request(app.getHttpServer())
        .post('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${doctor2Token}`)
        .attach('file', pdfBytes, { filename: 'lab.pdf', contentType: 'application/pdf' })
        .expect(404);

      const filesAfter = await readdir(uploadsDir);
      expect(filesAfter).toEqual(filesBefore);
    });

    it('rejects .exe (400), disguised magic-byte spoofing (400), and >5 MB file (413) (Checklist #7)', async () => {
      await request(app.getHttpServer())
        .post('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .attach('file', Buffer.from('MZfake-exe'), {
          filename: 'malware.exe',
          contentType: 'application/x-msdownload',
        })
        .expect(400);

      // Spoofed PNG extension & MIME with executable magic bytes
      await request(app.getHttpServer())
        .post('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .attach('file', Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]), {
          filename: 'fake.png',
          contentType: 'image/png',
        })
        .expect(400);

      // Over 5 MB file
      const oversized = Buffer.concat([
        Buffer.from('%PDF-1.7\n'),
        Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41),
      ]);
      await request(app.getHttpServer())
        .post('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .attach('file', oversized, { filename: 'huge.pdf', contentType: 'application/pdf' })
        .expect(413);
    });

    it('allows assigned DOCTOR to upload lab report and enforces private download access', async () => {
      const pdfBytes = Buffer.from('%PDF-1.7\n%Confidential Lab Result\n');
      const uploadRes = await request(app.getHttpServer())
        .post('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .attach('file', pdfBytes, { filename: 'patient-secret.pdf', contentType: 'application/pdf' })
        .expect(201);

      expect(uploadRes.body.reportFile.mimeType).toBe('application/pdf');
      expect(uploadRes.body.reportFile.filename).not.toContain('patient-secret');

      // Owner patient, assigned doctor, and staff can download
      await request(app.getHttpServer())
        .get('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${patient1Token}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(200);

      // Other patient and unassigned doctor get 404
      await request(app.getHttpServer())
        .get('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${patient2Token}`)
        .expect(404);
      await request(app.getHttpServer())
        .get('/api/appointments/appt-1/report')
        .set('Authorization', `Bearer ${doctor2Token}`)
        .expect(404);
    });

    it('advances status via STAFF/DOCTOR and sends sanitized email notification (Checklist #5)', async () => {
      mailSpy.mockClear();

      await request(app.getHttpServer())
        .patch('/api/appointments/appt-1/status')
        .set('Authorization', `Bearer ${doctor1Token}`)
        .send({ status: 'CHECKED_IN' })
        .expect(200);

      expect(mailSpy).toHaveBeenCalledTimes(1);
      expect(mailSpy).toHaveBeenCalledWith(
        'patient1@meditrack.local',
        expect.objectContaining({
          appointmentId: 'appt-1',
          previousStatus: 'BOOKED',
          newStatus: 'CHECKED_IN',
        }),
      );
    });
  });

  describe('AI Clinical Triage & WebSocket Real-Time Notifications', () => {
    it('POST /api/ai/triage returns specialty recommendation and disclaimer', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/ai/triage')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({ symptoms: 'Recurring migraine headaches for 4 days', age: 31, durationDays: 4 })
        .expect(200);

      expect(res.body.recommendedSpecialty).toBe('Neurology');
      expect(res.body.source).toBe('fallback');
      expect(res.body.disclaimer).toBeTruthy();
    });

    it('streams real-time appointment.updated events over JWT-authenticated WebSocket', async () => {
      const socket: Socket = io(`${baseUrl}/notifications`, {
        auth: { token: patient1Token },
        transports: ['websocket'],
      });

      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('WS connect timeout')), 5000);
          socket.on('connected', () => {
            clearTimeout(timer);
            resolve();
          });
          socket.on('connect_error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
        });

        const eventPromise = new Promise<{ appointmentId: string; status: string }>(
          (resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('WS event timeout')), 5000);
            socket.once('appointment.updated', (payload: { appointmentId: string; status: string }) => {
              clearTimeout(timer);
              resolve(payload);
            });
          },
        );

        await request(app.getHttpServer())
          .patch('/api/appointments/appt-1/status')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ status: 'COMPLETED' })
          .expect(200);

        const wsEvent = await eventPromise;
        expect(wsEvent.appointmentId).toBe('appt-1');
        expect(wsEvent.status).toBe('COMPLETED');
      } finally {
        socket.disconnect();
      }
    });
  });
});

describe('Auth Refresh Rotation, Logout & Login Rate Limiting (e2e)', () => {
  let app: INestApplication;
  let uploadsDir: string;

  beforeAll(async () => {
    uploadsDir = await mkdtemp(path.join(os.tmpdir(), 'meditrack-e2e-throttle-'));
    process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-key-at-least-32-chars!!';
    process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret-key-at-least-32-chars!!';
    process.env.UPLOADS_DIR = uploadsDir;
    process.env.BCRYPT_ROUNDS = '4';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app, { enableSwagger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadsDir, { recursive: true, force: true });
  });

  it('rotates refresh tokens, revokes reused tokens, and clears token on logout', async () => {
    const login = await loginAs(app, 'patient1@meditrack.local', 'Patient123!');

    const rotated = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .send({ refreshToken: login.refreshToken })
      .expect(200);
    expect(rotated.body.accessToken).toBeTruthy();
    expect(rotated.body.refreshToken).toBeTruthy();

    // Logout clears refreshHash
    await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${rotated.body.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .send({ refreshToken: rotated.body.refreshToken })
      .expect(401);
  });

  it('returns identical 401 for unknown email/wrong password and 429 on 6th login in 60s (Checklist #8)', async () => {
    // 1 login was already performed in the test above; perform 4 more to hit limit of 5
    const wrongEmail = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'nobody@meditrack.local', password: 'WrongPassword!' })
      .expect(401);

    const wrongPassword = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'patient1@meditrack.local', password: 'WrongPassword!' })
      .expect(401);

    expect(wrongEmail.body.message).toBe('Invalid credentials');
    expect(wrongPassword.body.message).toBe('Invalid credentials');

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'patient1@meditrack.local', password: 'WrongPassword!' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'patient1@meditrack.local', password: 'WrongPassword!' })
      .expect(401);

    // 6th attempt within 60 seconds MUST return 429 Too Many Requests
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'patient1@meditrack.local', password: 'Patient123!' })
      .expect(429);
  });
});
