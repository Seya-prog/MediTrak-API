import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, type ReadStream } from 'node:fs';
import { access, mkdir, open, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { FileMetadata } from '../common/types/domain.types.js';
import {
  BANNER_ALLOWED_MIME_TYPES,
  REPORT_ALLOWED_MIME_TYPES,
  type UploadMode,
} from './uploads.constants.js';

type DetectedMime = 'application/pdf' | 'image/jpeg' | 'image/png';

const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

@Injectable()
export class UploadsService implements OnModuleInit {
  private readonly logger = new Logger(UploadsService.name);
  private readonly uploadsDir: string;

  constructor(private readonly configService: ConfigService) {
    const configured = this.configService.get<string>('UPLOADS_DIR')?.trim() || './uploads';
    this.uploadsDir = path.resolve(configured);
  }

  async onModuleInit(): Promise<void> {
    await mkdir(this.uploadsDir, { recursive: true });
    this.logger.log(`Private uploads directory ready at ${this.uploadsDir}`);
  }

  getUploadsDir(): string {
    return this.uploadsDir;
  }

  resolveSafePath(filename: string): string {
    const safeName = path.basename(filename);
    if (!safeName || safeName === '.' || safeName === '..' || safeName !== filename) {
      throw new BadRequestException('Invalid file identifier');
    }

    const resolved = path.resolve(this.uploadsDir, safeName);
    if (!resolved.startsWith(`${this.uploadsDir}${path.sep}`)) {
      throw new BadRequestException('Invalid file path');
    }
    return resolved;
  }

  async detectRealFileType(filePath: string): Promise<DetectedMime | null> {
    const handle = await open(filePath, 'r');
    try {
      const header = Buffer.alloc(12);
      const { bytesRead } = await handle.read(header, 0, header.length, 0);

      if (bytesRead >= PDF_MAGIC.length && header.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
        return 'application/pdf';
      }
      if (bytesRead >= PNG_MAGIC.length && header.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
        return 'image/png';
      }
      if (
        bytesRead >= JPEG_MAGIC.length &&
        header.subarray(0, JPEG_MAGIC.length).equals(JPEG_MAGIC)
      ) {
        return 'image/jpeg';
      }
      return null;
    } finally {
      await handle.close();
    }
  }

  async validateAndProcessUpload(
    file: Express.Multer.File,
    mode: UploadMode,
  ): Promise<FileMetadata> {
    const safeFilename = path.basename(file.filename);
    const filePath = this.resolveSafePath(safeFilename);
    const allowedMimes =
      mode === 'banner' ? BANNER_ALLOWED_MIME_TYPES : REPORT_ALLOWED_MIME_TYPES;

    let detectedMime: DetectedMime | null;
    try {
      detectedMime = await this.detectRealFileType(filePath);
    } catch {
      await this.deleteFile(safeFilename);
      throw new BadRequestException('Unable to read uploaded file');
    }

    if (!detectedMime || !allowedMimes.has(detectedMime)) {
      await this.deleteFile(safeFilename);
      throw new BadRequestException(
        'File signature verification failed: uploaded file does not match an allowed format',
      );
    }

    if (detectedMime === 'image/jpeg' || detectedMime === 'image/png') {
      await this.processImageWithSharp(filePath, safeFilename, detectedMime, mode);
    }

    const fileStats = await stat(filePath);
    return {
      filename: safeFilename,
      mimeType: detectedMime,
      size: fileStats.size,
      uploadedAt: new Date().toISOString(),
    };
  }

  async createFileReadStream(filename: string): Promise<ReadStream> {
    const safePath = this.resolveSafePath(filename);
    try {
      await access(safePath);
    } catch {
      throw new NotFoundException('File not found');
    }
    return createReadStream(safePath);
  }

  async deleteFile(filename: string | undefined): Promise<void> {
    if (!filename) {
      return;
    }

    try {
      const safePath = this.resolveSafePath(path.basename(filename));
      await unlink(safePath);
    } catch (error: unknown) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Could not delete file ${filename}: ${message}`);
      }
    }
  }

  private async processImageWithSharp(
    filePath: string,
    safeFilename: string,
    mimeType: 'image/jpeg' | 'image/png',
    mode: UploadMode,
  ): Promise<void> {
    const tempPath = `${filePath}.processed`;
    const bounds =
      mode === 'banner'
        ? { width: 1200, height: 400 }
        : { width: 1920, height: 1920 };

    try {
      const pipeline = sharp(filePath, { failOn: 'error' })
        .rotate()
        .resize({
          width: bounds.width,
          height: bounds.height,
          fit: 'inside',
          withoutEnlargement: true,
        });

      if (mimeType === 'image/jpeg') {
        await pipeline.jpeg({ quality: 85, mozjpeg: true }).toFile(tempPath);
      } else {
        await pipeline.png({ compressionLevel: 8 }).toFile(tempPath);
      }

      await rename(tempPath, filePath);
    } catch {
      await unlink(tempPath).catch(() => undefined);
      await this.deleteFile(safeFilename);
      throw new BadRequestException('Uploaded image is corrupted or could not be processed');
    }
  }
}
