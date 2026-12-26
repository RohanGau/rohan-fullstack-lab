import type { Request } from 'express';
import { BLOG_STATUS, PERMISSIONS } from '@fullstack-lab/constants';
import { operatorHoldsAny } from '../middleware/identifyOperator';
import { validateSchema } from '../validation';
import { blogSchema, blogUpdateSchema } from '../validation/blog';
import Blog from '../models/Blog';
import { normalizeBlogBody } from '../utils/blog';
import { buildBlogQuery } from '../utils/blog';

import {
  makeListHandler,
  makeGetByIdHandler,
  makeCreateHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from '../lib/controller';

export const validateBlogCreate = validateSchema(blogSchema);
export const validateBlogUpdate = validateSchema(blogUpdateSchema);

const NS = 'blogs';

const BLOG_EDITOR_PERMISSIONS = [
  PERMISSIONS.BLOG_CREATE,
  PERMISSIONS.BLOG_UPDATE,
  PERMISSIONS.BLOG_DELETE,
];

/** Drafts and archived posts are for Operators who can edit blogs; everyone else sees published. */
const seesUnpublished = (req: Request) => operatorHoldsAny(req, BLOG_EDITOR_PERMISSIONS);

export const getAllBlogs = makeListHandler({
  ns: NS,
  model: Blog,
  buildQuery: buildBlogQuery,
  allowedSort: ['createdAt', 'updatedAt', 'publishedAt', 'title'],
  // SECURITY: Explicit allowlist for filterable fields to prevent NoSQL injection
  allowedFilterFields: ['slug', 'status', 'isFeatured', 'tags', 'author', 'q'],
  scope: (req) => (seesUnpublished(req) ? {} : { status: BLOG_STATUS.PUBLISHED }),
});

export const getBlogById = makeGetByIdHandler({
  ns: NS,
  model: Blog,
  visible: (req, doc) => doc.status === BLOG_STATUS.PUBLISHED || seesUnpublished(req),
});

export const createBlog = makeCreateHandler({
  ns: NS,
  model: Blog,
  normalize: normalizeBlogBody,
  allowedFields: [], // not used in create
});

export const updateBlog = makeUpdateHandler({
  ns: NS,
  model: Blog,
  normalize: normalizeBlogBody,
  allowedFields: [
    'title',
    'slug',
    'content',
    'summary',
    'author',
    'tags',
    'links',
    'coverImageUrl',
    'readingTime',
    'isFeatured',
    'status',
    'publishedAt',
  ],
});

export const deleteBlog = makeDeleteHandler({
  ns: NS,
  model: Blog,
});
