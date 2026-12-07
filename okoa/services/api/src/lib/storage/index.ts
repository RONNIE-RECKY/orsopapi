import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from '../../config';
import { hmac, safeEqual } from '../crypto';

export interface PresignedPut {
  url: string;
  headers: Record<string, string>;
  expiresIn: number;
}

export interface Storage {
  presignPut(key: string, contentType: string, sizeBytes: number): Promise<PresignedPut>;
  signedGetUrl(key: string, expiresIn?: number): Promise<string>;
  exists(key: string): Promise<boolean>;
}

const UPLOAD_TTL = 10 * 60;
const READ_TTL = 10 * 60;

class S3Storage implements Storage {
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    config: Config['storage'],
  ) {
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint || undefined,
      forcePathStyle: Boolean(config.endpoint),
      credentials:
        config.accessKeyId && config.secretAccessKey
          ? { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
          : undefined,
    });
  }

  async presignPut(key: string, contentType: string, sizeBytes: number) {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
      ServerSideEncryption: 'AES256',
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: UPLOAD_TTL });
    return { url, headers: { 'Content-Type': contentType }, expiresIn: UPLOAD_TTL };
  }

  async signedGetUrl(key: string, expiresIn = READ_TTL) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn });
  }

  async exists(key: string) {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Development storage on local disk. Upload and download URLs point back at
 * this API and carry an HMAC so they behave like real presigned URLs.
 */
export class LocalStorage implements Storage {
  constructor(
    private readonly dir: string,
    private readonly publicUrl: string,
    private readonly secret: string,
  ) {}

  private sign(op: 'put' | 'get', key: string, expires: number) {
    return hmac(this.secret, `${op}:${key}:${expires}`);
  }

  private url(op: 'put' | 'get', key: string, ttl: number) {
    const expires = Math.floor(Date.now() / 1000) + ttl;
    const qs = new URLSearchParams({ key, expires: String(expires), sig: this.sign(op, key, expires) });
    return `${this.publicUrl}/uploads/local?${qs}`;
  }

  verify(op: 'put' | 'get', key: string, expires: number, sig: string) {
    if (!Number.isFinite(expires) || expires < Date.now() / 1000) return false;
    return safeEqual(this.sign(op, key, expires), sig);
  }

  private resolve(key: string) {
    const full = path.resolve(this.dir, key);
    if (!full.startsWith(path.resolve(this.dir) + path.sep)) throw new Error('Invalid storage key');
    return full;
  }

  async presignPut(key: string, contentType: string) {
    return { url: this.url('put', key, UPLOAD_TTL), headers: { 'Content-Type': contentType }, expiresIn: UPLOAD_TTL };
  }

  async signedGetUrl(key: string, expiresIn = READ_TTL) {
    return this.url('get', key, expiresIn);
  }

  async exists(key: string) {
    try {
      await stat(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }

  async write(key: string, data: Buffer) {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
  }

  async read(key: string) {
    return readFile(this.resolve(key));
  }
}

export function createStorage(config: Config): Storage {
  if (config.storage.driver === 's3') return new S3Storage(config.storage.bucket!, config.storage);
  return new LocalStorage(path.resolve(config.storage.localDir), config.publicUrl, config.jwtSecret);
}
