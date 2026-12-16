export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const REPORT_ALLOWED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

export const BANNER_ALLOWED_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
]);

export const MIME_TO_EXTENSION: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

export type UploadMode = 'report' | 'banner';
