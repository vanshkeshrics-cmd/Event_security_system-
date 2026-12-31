// Server-side file validation: extension, MIME type, file size, and magic bytes.
// Generates safe canonical filenames (e.g. NOC.pdf, STUDENT_ID.jpg) for Google Drive.

const EXTENSION_BY_MIME = Object.freeze({
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
});

const ALLOWED_EXTENSIONS = Object.freeze({
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
});

export function hasValidMagicBytes(bytes, mimeType) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (buf.length < 4) return false;

  if (mimeType === 'application/pdf') {
    // %PDF
    return buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;
  }
  if (mimeType === 'image/jpeg') {
    // FF D8 FF
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    // 89 50 4E 47 0D 0A 1A 0A
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  return false;
}

export function validateDocumentUpload({ documentType, originalFileName, mimeType, bytes }, env) {
  if (!['NOC', 'STUDENT_ID'].includes(documentType)) {
    return { valid: false, error: 'Document type must be NOC or STUDENT_ID.' };
  }

  const normalizedMime = String(mimeType || '').trim().toLowerCase();
  if (!env.allowedMimeTypes.includes(normalizedMime) || !EXTENSION_BY_MIME[normalizedMime]) {
    return { valid: false, error: 'Only PDF, JPG, and PNG files are allowed.' };
  }

  const ext = String(originalFileName || '').split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED_EXTENSIONS[ext] || ALLOWED_EXTENSIONS[ext] !== normalizedMime) {
    return { valid: false, error: 'File extension does not match file MIME type.' };
  }

  const fileBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (fileBytes.byteLength === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (fileBytes.byteLength > env.maxDocumentSizeBytes) {
    const limitMb = Math.round(env.maxDocumentSizeBytes / (1024 * 1024));
    return { valid: false, error: `File exceeds maximum allowed size of ${limitMb} MB.` };
  }

  if (!hasValidMagicBytes(fileBytes, normalizedMime)) {
    return { valid: false, error: 'File content does not match its declared format.' };
  }

  const safeCanonicalName = `${documentType}.${EXTENSION_BY_MIME[normalizedMime]}`;
  return { valid: true, mimeType: normalizedMime, fileSize: fileBytes.byteLength, safeCanonicalName };
}
