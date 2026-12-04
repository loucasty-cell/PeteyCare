import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AnnotationTask } from '../types/annotation.ts';
import type {
  StorageVerificationAdapter,
  VerifiedAssetEvidence,
} from '../engine/releaseVerification.ts';

/**
 * Server-side private original-image object store with strict path confinement and SHA-256 content addressing.
 * Fails closed whenever PETEY_PRIVATE_STORAGE_DIR is unset or bytes are missing/tampered.
 * Never logs file contents, absolute private paths, or credentials.
 */

export interface StoredOriginalObject {
  objectKey: string;
  objectVersion: string;
  sha256: string;
  byteLength: number;
}

const SAFE_KEY_SEGMENT = /^[a-zA-Z0-9._-]+$/;

export function sha256Hex(content: Buffer | string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function getConfiguredPrivateStorageDir(overrideDir?: string): string | null {
  const raw = (overrideDir ?? process.env.PETEY_PRIVATE_STORAGE_DIR ?? '').trim();
  if (!raw) return null;
  return path.resolve(raw);
}

/**
 * Confinement guard preventing path traversal outside baseDir.
 */
function resolveConfinedPath(baseDir: string, relativeKey: string): string {
  const normalizedBase = path.resolve(baseDir);
  const cleaned = relativeKey.replace(/^\/+/, '');
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error('Invalid storage object key.');
  }
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || !SAFE_KEY_SEGMENT.test(seg)) {
      throw new Error('Unsafe storage object key segment rejected.');
    }
  }
  const target = path.resolve(normalizedBase, ...segments);
  const baseWithSep = normalizedBase.endsWith(path.sep)
    ? normalizedBase
    : `${normalizedBase}${path.sep}`;
  if (!target.startsWith(baseWithSep)) {
    throw new Error('Resolved object path escapes private storage directory.');
  }
  return target;
}

/**
 * Decodes a base64 data URL (e.g. data:image/jpeg;base64,...) into raw bytes + safe extension.
 */
export function decodeImageDataUrl(dataUrl: string): {
  buffer: Buffer;
  ext: string;
} | null {
  const match = /^data:image\/(jpeg|jpg|png|webp|heic);base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength === 0) return null;
  return { buffer, ext };
}

/**
 * Stores immutable original photo bytes under a content-addressed versioned key:
 * originals/<safeSampleId>/<sha256-prefix-16>.<ext>
 */
export async function putOriginalPhotoBytes(
  sampleId: string,
  bytes: Buffer,
  ext = 'jpg',
  overrideDir?: string
): Promise<StoredOriginalObject> {
  const baseDir = getConfiguredPrivateStorageDir(overrideDir);
  if (!baseDir) {
    throw new Error('Private original-image storage is not configured (PETEY_PRIVATE_STORAGE_DIR).');
  }
  if (!Buffer.isBuffer(bytes) || bytes.byteLength === 0) {
    throw new Error('Original image bytes must be non-empty.');
  }
  const safeSample = sampleId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
  const digest = sha256Hex(bytes);
  const objectVersion = `sha256:${digest}`;
  const objectKey = `originals/${safeSample}/${digest.slice(0, 16)}.${safeExt}`;

  const fullPath = resolveConfinedPath(baseDir, objectKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, bytes, { mode: 0o600 });

  return {
    objectKey,
    objectVersion,
    sha256: digest,
    byteLength: bytes.byteLength,
  };
}

/**
 * Reads original photo bytes from private storage and validates SHA-256 integrity.
 */
export async function readVerifiedOriginalBytes(
  objectKey: string,
  expectedSha256?: string | null,
  overrideDir?: string
): Promise<{ ok: boolean; bytes?: Buffer; sha256?: string; byteLength?: number; reason?: string }> {
  const baseDir = getConfiguredPrivateStorageDir(overrideDir);
  if (!baseDir) {
    return { ok: false, reason: 'Private original-image storage is not configured.' };
  }
  let fullPath: string;
  try {
    fullPath = resolveConfinedPath(baseDir, objectKey);
  } catch {
    return { ok: false, reason: 'Invalid storage object key.' };
  }

  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile() || stat.size === 0) {
      return { ok: false, reason: 'Original object file is missing or empty.' };
    }
    const bytes = await fs.readFile(fullPath);
    const actualSha256 = sha256Hex(bytes);
    if (expectedSha256 && expectedSha256.toLowerCase() !== actualSha256.toLowerCase()) {
      return {
        ok: false,
        sha256: actualSha256,
        byteLength: bytes.byteLength,
        reason: 'SHA-256 digest mismatch against persisted asset record.',
      };
    }
    return {
      ok: true,
      bytes,
      sha256: actualSha256,
      byteLength: bytes.byteLength,
    };
  } catch {
    return { ok: false, reason: 'Original photo bytes not found in private storage.' };
  }
}

/**
 * Synchronous verified read helper used by StorageVerificationAdapter.verifyAsset().
 */
export function readVerifiedOriginalBytesSync(
  objectKey: string,
  expectedSha256?: string | null,
  overrideDir?: string
): { ok: boolean; bytes?: Buffer; sha256?: string; byteLength?: number; reason?: string } {
  const baseDir = getConfiguredPrivateStorageDir(overrideDir);
  if (!baseDir) {
    return { ok: false, reason: 'Private original-image storage is not configured.' };
  }
  let fullPath: string;
  try {
    fullPath = resolveConfinedPath(baseDir, objectKey);
  } catch {
    return { ok: false, reason: 'Invalid storage object key.' };
  }

  try {
    const stat = fsSync.statSync(fullPath);
    if (!stat.isFile() || stat.size === 0) {
      return { ok: false, reason: 'Original object file is missing or empty.' };
    }
    const bytes = fsSync.readFileSync(fullPath);
    const actualSha256 = sha256Hex(bytes);
    if (expectedSha256 && expectedSha256.toLowerCase() !== actualSha256.toLowerCase()) {
      return {
        ok: false,
        sha256: actualSha256,
        byteLength: bytes.byteLength,
        reason: 'SHA-256 digest mismatch against persisted asset record.',
      };
    }
    return {
      ok: true,
      bytes,
      sha256: actualSha256,
      byteLength: bytes.byteLength,
    };
  } catch {
    return { ok: false, reason: 'Original photo bytes not found in private storage.' };
  }
}

/**
 * Creates a StorageVerificationAdapter consumed by evaluatePersistedReleaseAudit().
 * Strictly verifies bytes on disk and rejects missing or altered originals.
 */
export function createPrivateStorageVerificationAdapter(
  overrideDir?: string
): StorageVerificationAdapter {
  const baseDir = getConfiguredPrivateStorageDir(overrideDir);
  return {
    configured: Boolean(baseDir),
    verifyAsset(task: AnnotationTask): VerifiedAssetEvidence {
      const objectKey = task.storageObjectKey?.trim() || '';
      const objectVersion = task.storageObjectVersion?.trim() || '';
      if (!baseDir) {
        return {
          sampleId: task.sampleId,
          objectKey,
          objectVersion,
          sha256: '',
          byteLength: 0,
          verified: false,
          reason: 'Private original-image storage is not configured.',
        };
      }
      if (!objectKey) {
        return {
          sampleId: task.sampleId,
          objectKey: '',
          objectVersion: '',
          sha256: '',
          byteLength: 0,
          verified: false,
          reason: 'Task has no private storage object key.',
        };
      }

      const expectedHash = task.assetSha256?.trim() || null;
      const result = readVerifiedOriginalBytesSync(objectKey, expectedHash, baseDir);
      if (!result.ok || !result.sha256) {
        return {
          sampleId: task.sampleId,
          objectKey,
          objectVersion,
          sha256: result.sha256 ?? '',
          byteLength: result.byteLength ?? 0,
          verified: false,
          reason: result.reason ?? 'Asset verification failed.',
        };
      }

      return {
        sampleId: task.sampleId,
        objectKey,
        objectVersion: objectVersion || `sha256:${result.sha256}`,
        sha256: result.sha256,
        byteLength: result.byteLength ?? 0,
        verified: true,
      };
    },
  };
}
