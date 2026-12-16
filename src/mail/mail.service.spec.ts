import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { escapeHtml, MailService } from './mail.service.js';

describe('MailService', () => {
  function createConfigService(): ConfigService {
    return {
      get: vi.fn().mockReturnValue(undefined),
    } as unknown as ConfigService;
  }

  it('escapes HTML special characters to prevent email XSS injection', () => {
    const malicious = `<script>alert("xss")</script> & 'single'`;
    const escaped = escapeHtml(malicious);
    expect(escaped).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;single&#39;',
    );
  });

  it('escapes user and domain fields in appointment update emails', async () => {
    const service = new MailService(createConfigService());
    const transporter = (service as unknown as { transporter: { sendMail: ReturnType<typeof vi.fn> } }).transporter;
    const sendSpy = vi.spyOn(transporter, 'sendMail').mockResolvedValue({});

    await service.sendAppointmentUpdated('patient1@meditrack.local', {
      appointmentId: 'appt-1',
      clinicName: '<img src=x onerror=alert(1)>',
      doctorName: 'Dr. "Evil" & Co',
      previousStatus: 'BOOKED',
      newStatus: 'CHECKED_IN',
      updatedByRole: 'staff',
    });

    expect(sendSpy).toHaveBeenCalledTimes(1);
    const payload = sendSpy.mock.calls[0][0] as { html: string };
    expect(payload.html).not.toContain('<img');
    expect(payload.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(payload.html).toContain('Dr. &quot;Evil&quot; &amp; Co');
  });

  it('catches provider errors internally so API mutations never roll back', async () => {
    const service = new MailService(createConfigService());
    const transporter = (service as unknown as { transporter: { sendMail: ReturnType<typeof vi.fn> } }).transporter;
    vi.spyOn(transporter, 'sendMail').mockRejectedValue(new Error('SMTP connection refused'));

    await expect(
      service.sendWelcomeEmail('patient@example.com', 'Alice'),
    ).resolves.toBeUndefined();
  });
});
