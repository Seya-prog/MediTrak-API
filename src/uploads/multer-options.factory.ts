import { BadRequestException } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  BANNER_ALLOWED_MIME_TYPES,
  MAX_UPLOAD_SIZE_BYTES,
  MIME_TO_EXTENSION,
  REPORT_ALLOWED_MIME_TYPES,
  type UploadMode,
} from './uploads.constants.js';

export function resolveUploadsDirectory(): string {
  const configured = process.env.UPLOADS_DIR?.trim() || './uploads';
  return path.resolve(configured);
}

export function createMulterOptions(mode: UploadMode): MulterOptions {
  const allowedMimes =
    mode === 'banner' ? BANNER_ALLOWED_MIME_TYPES : REPORT_ALLOWED_MIME_TYPES;

  return {
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        const dir = resolveUploadsDirectory();
        mkdir(dir, { recursive: true })
          .then(() => cb(null, dir))
          .catch((error: unknown) =>
            cb(error instanceof Error ? error : new Error(String(error)), dir),
          );
      },
      filename: (_req, file, cb) => {
        const ext = MIME_TO_EXTENSION[file.mimetype] ?? '.bin';
        const unique = `${Date.now()}-${randomBytes(8).toString('hex')}${ext}`;
        cb(null, unique);
      },
    }),
    limits: {
      fileSize: MAX_UPLOAD_SIZE_BYTES,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!allowedMimes.has(file.mimetype)) {
        const allowedList = [...allowedMimes].join(', ');
        cb(
          new BadRequestException(
            `Unsupported file type. Allowed MIME types: ${allowedList}`,
          ),
          false,
        );
        return;
      }
      cb(null, true);
    },
  };
}
