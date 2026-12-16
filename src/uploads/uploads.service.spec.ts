import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UploadsService } from './uploads.service.js';

describe('UploadsService', () => {
  let tempDir: string;
  let service: UploadsService;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'meditrack-uploads-'));
    const configService = {
      get: (key: string) => (key === 'UPLOADS_DIR' ? tempDir : undefined),
    } as unknown as ConfigService;
    service = new UploadsService(configService);
    await service.onModuleInit();
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('validates a real PDF by magic bytes', async () => {
    const filename = 'test-report.pdf';
    const filePath = path.join(tempDir, filename);
    await writeFile(filePath, Buffer.from('%PDF-1.7\n%MediTrack lab report\n'));

    const meta = await service.validateAndProcessUpload(
      { filename, path: filePath, mimetype: 'application/pdf' } as Express.Multer.File,
      'report',
    );

    expect(meta.mimeType).toBe('application/pdf');
    expect(meta.filename).toBe(filename);
    expect(meta.size).toBeGreaterThan(0);
  });

  it('rejects a disguised .exe pretending to be a PNG and deletes the orphan file', async () => {
    const filename = 'disguised.png';
    const filePath = path.join(tempDir, filename);
    // MZ executable header disguised as PNG
    await writeFile(filePath, Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]));

    await expect(
      service.validateAndProcessUpload(
        { filename, path: filePath, mimetype: 'image/png' } as Express.Multer.File,
        'report',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(access(filePath)).rejects.toThrow();
  });

  it('processes and resizes oversized banner images asynchronously with sharp', async () => {
    const filename = 'huge-banner.png';
    const filePath = path.join(tempDir, filename);
    const oversizedPng = await sharp({
      create: {
        width: 2400,
        height: 900,
        channels: 3,
        background: { r: 20, g: 120, b: 200 },
      },
    })
      .png()
      .toBuffer();

    await writeFile(filePath, oversizedPng);

    const meta = await service.validateAndProcessUpload(
      { filename, path: filePath, mimetype: 'image/png' } as Express.Multer.File,
      'banner',
    );

    expect(meta.mimeType).toBe('image/png');
    const processedMeta = await sharp(filePath).metadata();
    expect(processedMeta.width).toBeLessThanOrEqual(1200);
    expect(processedMeta.height).toBeLessThanOrEqual(400);
  });

  it('blocks path traversal attempts in resolveSafePath', () => {
    expect(() => service.resolveSafePath('../etc/passwd')).toThrow(BadRequestException);
    expect(() => service.resolveSafePath('nested/file.pdf')).toThrow(BadRequestException);
  });
});
