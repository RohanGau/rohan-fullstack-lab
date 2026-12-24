import { cache } from 'react';
import { BLOG_STATUS, getErrorMessage } from '@fullstack-lab/constants';
import type { IBlogDto, IProjectDto } from '@fullstack-lab/types';
import { getBlogList } from './blogApi';
import { getProjectList } from './projectApi';

const PAGE_SIZE = 50;

// The site is a static export: every page is rendered once during `next build` and shipped as a file.
// A failed API call must fail the build (the previous deployment stays live) instead of baking an
// error state or an empty list into the site. Dev and tests keep the soft fallback.
const isStaticBuild = () => process.env.NODE_ENV === 'production';

export function failStaticBuild(scope: string, err: unknown): void {
  if (isStaticBuild()) {
    throw new Error(`[static build] ${scope}: ${getErrorMessage(err)}`, { cause: err });
  }
}

// Also required by `output: 'export'`: a dynamic route with no params fails the build.
function assertNotEmpty<T>(scope: string, items: T[]): T[] {
  if (isStaticBuild() && items.length === 0) {
    throw new Error(
      `[static build] ${scope}: the API returned no items. Refusing to publish an empty site.`
    );
  }
  return items;
}

async function collectPages<T>(
  fetchPage: (page: number) => Promise<{ data: T[]; total: number }>
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const { data, total } = await fetchPage(page);
    items.push(...data);
    if (items.length >= total || data.length < PAGE_SIZE) return items;
  }
}

export const getAllPublishedBlogs = cache(
  async (): Promise<IBlogDto[]> =>
    assertNotEmpty(
      'published blogs',
      await collectPages((page) =>
        getBlogList({
          page,
          perPage: PAGE_SIZE,
          status: BLOG_STATUS.PUBLISHED,
          sort: ['publishedAt', 'DESC'],
        })
      )
    )
);

export const getAllProjects = cache(
  async (): Promise<IProjectDto[]> =>
    assertNotEmpty(
      'projects',
      await collectPages((page) =>
        getProjectList({ page, perPage: PAGE_SIZE, sort: ['createdAt', 'DESC'] })
      )
    )
);

export function blogPath(blog: Pick<IBlogDto, 'id' | 'slug'>): string {
  return `/blog/${blog.slug || blog.id}`;
}

export async function blogStaticParams(): Promise<{ id: string }[]> {
  const blogs = await getAllPublishedBlogs();
  return blogs.map((blog) => ({ id: blog.slug || blog.id }));
}

export async function projectStaticParams(): Promise<{ id: string }[]> {
  const projects = await getAllProjects();
  return projects.map((project) => ({ id: project.id }));
}
