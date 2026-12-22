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
};

export type ByIdOptions<T> = {
  ns: string;
  model: Model<T>;
  transform?: Transform<T>;
  ttlSeconds?: number;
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
