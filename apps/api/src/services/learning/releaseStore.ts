import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

/** Where release snapshots live. Objects are written once and never changed. */
export interface ReleaseStore {
  put(key: string, body: string): Promise<void>;
  /** null when there is no such object. */
  get(key: string): Promise<string | null>;
}

export const releaseObjectKey = (prefix: string, track: string, number: number) =>
  `${prefix.replace(/\/+$/, '')}/${track}/releases/${number}.json`;

class R2ReleaseStore implements ReleaseStore {
  private async client() {
    // Imported on first use: tests and the importer never need an R2 connection.
    return import('../r2');
  }

  async put(key: string, body: string) {
    const { s3, BUCKET } = await this.client();
    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: body,
        ContentType: 'application/json; charset=utf-8',
        CacheControl: 'public, max-age=31536000, immutable',
        // Never overwrite a release that already exists.
        IfNoneMatch: '*',
      })
    );
  }

  async get(key: string) {
    const { s3, BUCKET } = await this.client();
    try {
      const out = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
      return (await out.Body?.transformToString('utf-8')) ?? null;
    } catch (err) {
      if ((err as { name?: string }).name === 'NoSuchKey') return null;
      throw err;
    }
  }
}

export class MemoryReleaseStore implements ReleaseStore {
  readonly objects = new Map<string, string>();
  async put(key: string, body: string) {
    if (this.objects.has(key)) throw new Error(`Release object already exists: ${key}`);
    this.objects.set(key, body);
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
}

let store: ReleaseStore | null = null;

export const getReleaseStore = (): ReleaseStore => (store ??= new R2ReleaseStore());

/** Tests swap in a MemoryReleaseStore; pass null to go back to R2. */
export function setReleaseStore(next: ReleaseStore | null) {
  store = next;
}
