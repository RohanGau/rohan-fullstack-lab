import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/constant';
import {
  blogPath,
  failStaticBuild,
  getAllProjects,
  getAllPublishedBlogs,
} from '@/lib/server/staticContent';

export const dynamic = 'force-static';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified: now, changeFrequency: 'weekly', priority: 1.0 },
    { url: `${siteUrl}/about`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${siteUrl}/blog`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${siteUrl}/project`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${siteUrl}/contact`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
  ];

  const [blogs, projects] = await Promise.all([getAllPublishedBlogs(), getAllProjects()]).catch(
    (err: unknown) => {
      failStaticBuild('sitemap', err);
      return [[], []] as const;
    }
  );

  const blogRoutes: MetadataRoute.Sitemap = blogs.map((post) => ({
    url: `${siteUrl}${blogPath(post)}`,
    lastModified: new Date(post.updatedAt || post.publishedAt || post.createdAt),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const projectRoutes: MetadataRoute.Sitemap = projects.map((project) => ({
    url: `${siteUrl}/project/${project.id}`,
    lastModified: new Date(project.updatedAt || project.createdAt),
    changeFrequency: 'monthly',
    priority: 0.7,
  }));

  return [...staticRoutes, ...blogRoutes, ...projectRoutes];
}
