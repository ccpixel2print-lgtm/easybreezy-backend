import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

// AES-256-GCM. Key comes from FIELD_ENCRYPTION_KEY (base64, 32 bytes).
@Injectable()
export class CryptoService {
  private key: Buffer;

  constructor() {
    const raw = process.env.FIELD_ENCRYPTION_KEY;
    if (!raw) {
      throw new Error('FIELD_ENCRYPTION_KEY is not set.');
    }
    this.key = Buffer.from(raw, 'base64');
    if (this.key.length !== 32) {
      throw new Error('FIELD_ENCRYPTION_KEY must decode to 32 bytes (base64).');
    }
  }

  // Returns "iv:authTag:ciphertext", all base64.
  encrypt(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  }

  decrypt(payload: string): string {
    const [ivB64, tagB64, dataB64] = payload.split(':');
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString(
      'utf8',
    );
  }
}
