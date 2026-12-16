import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { AppointmentStatus } from '../common/types/domain.types.js';

export interface AppointmentUpdateEmailSummary {
  appointmentId: string;
  clinicName: string;
  doctorName: string;
  previousStatus: AppointmentStatus;
  newStatus: AppointmentStatus;
  updatedByRole: string;
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly fromAddress: string;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('SMTP_HOST')?.trim();
    const portRaw = this.configService.get<string>('SMTP_PORT');
    const port = portRaw ? Number(portRaw) : 587;
    const user = this.configService.get<string>('SMTP_USER')?.trim();
    const pass = this.configService.get<string>('SMTP_PASS')?.trim();
    this.fromAddress =
      this.configService.get<string>('SMTP_FROM')?.trim() || 'no-reply@meditrack.local';

    if (host) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user && pass ? { user, pass } : undefined,
      });
    } else {
      this.transporter = nodemailer.createTransport({
        jsonTransport: true,
      });
    }
  }

  async sendWelcomeEmail(to: string, name: string): Promise<void> {
    const safeName = escapeHtml(name);
    const html = [
      '<h2>Welcome to MediTrack</h2>',
      `<p>Hello ${safeName},</p>`,
      '<p>Your patient account is ready. You can now browse outpatient clinics, book appointments, and access your lab reports securely.</p>',
    ].join('');

    await this.safeSend({
      from: this.fromAddress,
      to,
      subject: 'Welcome to MediTrack API',
      text: `Hello ${name}, your MediTrack patient account is ready.`,
      html,
    });
  }

  async sendAppointmentUpdated(
    to: string,
    summary: AppointmentUpdateEmailSummary,
  ): Promise<void> {
    const safeClinic = escapeHtml(summary.clinicName);
    const safeDoctor = escapeHtml(summary.doctorName);
    const safeId = escapeHtml(summary.appointmentId);
    const safePrev = escapeHtml(summary.previousStatus);
    const safeNext = escapeHtml(summary.newStatus);
    const safeRole = escapeHtml(summary.updatedByRole);

    const html = [
      '<h2>MediTrack Appointment Update</h2>',
      `<p>Your appointment <strong>${safeId}</strong> at <strong>${safeClinic}</strong> (${safeDoctor}) has been updated by ${safeRole}.</p>`,
      `<p>Status: <strong>${safePrev}</strong> &rarr; <strong>${safeNext}</strong></p>`,
    ].join('');

    await this.safeSend({
      from: this.fromAddress,
      to,
      subject: `MediTrack Appointment Update (${summary.newStatus})`,
      text: `Appointment ${summary.appointmentId} at ${summary.clinicName} (${summary.doctorName}) changed from ${summary.previousStatus} to ${summary.newStatus}.`,
      html,
    });
  }

  private async safeSend(mailOptions: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<void> {
    try {
      await this.transporter.sendMail(mailOptions);
      this.logger.log(`Email queued for ${mailOptions.to}: ${mailOptions.subject}`);
    } catch (error: unknown) {
      const details = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to send email to ${mailOptions.to}: ${details}`);
    }
  }
}
