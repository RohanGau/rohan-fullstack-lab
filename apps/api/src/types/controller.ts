import type { Request } from 'express';
import type { Model, QueryFilter, HydratedDocument } from 'mongoose';

export type BuildQuery<T> = (raw: Record<string, any>) => QueryFilter<T>;
type Transform<T> = (doc: any) => any;

export type ListOptions<T> = {
  ns: string;
  model: Model<T>;
  buildQuery: BuildQuery<T>;
  transform?: Transform<T>;
  allowedSort?: string[];
  allowedFilterFields?: string[]; // SECURITY: Explicit allowlist for filter fields
  ttlSeconds?: number;
  /**
   * Filter values forced for this caller, overriding the query's own (e.g. anonymous
   * callers only ever see `status: 'published'`). Part of the cache key.
   */
  scope?: (req: Request) => Record<string, unknown>;
};

export type ByIdOptions<T> = {
  ns: string;
  model: Model<T>;
  transform?: Transform<T>;
  ttlSeconds?: number;
  /** Returns false to answer 404 for a document this caller may not see. */
  visible?: (req: Request, doc: { status?: unknown }) => boolean;
};

export type WriteOptions<T> = {
  ns: string;
  model: Model<T>;
  allowedFields?: string[];
  normalize: (body: any) => any;
  afterCreate?: (doc: HydratedDocument<T>) => Promise<void>;
  afterUpdate?: (doc: HydratedDocument<T>) => Promise<void>;
  afterDelete?: (doc: HydratedDocument<T>) => Promise<void>;
};
