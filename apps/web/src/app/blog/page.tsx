import type { Metadata } from 'next';
import BlogListContent from '@/components/blog/list/BlogListContent';
import { getBlogList } from '@/lib/server/blogApi';
import { failStaticBuild } from '@/lib/server/staticContent';
import { siteUrl } from '@/lib/constant';
import { parseBlogSearchParams } from '@/lib/query';

// Static export: page 1 (default filters) is prerendered; the client applies any URL filters after load.
export const metadata: Metadata = {
  title: 'Blog',
  description:
    'Technical articles on frontend development, React, Next.js, TypeScript, system design, and software architecture by Rohan Kumar.',
  alternates: {
    canonical: `${siteUrl}/blog`,
  },
  openGraph: {
    title: 'Blog - Rohan Kumar',
    description:
      'Technical articles on frontend development, React, Next.js, TypeScript, system design, and software architecture.',
    url: `${siteUrl}/blog`,
    type: 'website',
  },
};

export default async function BlogListPage() {
  const initialQuery = parseBlogSearchParams({});
  let data: Awaited<ReturnType<typeof getBlogList>>['data'] = [];
  let total = 0;
  try {
    const res = await getBlogList(initialQuery);
    data = res.data;
    total = res.total;
  } catch (err) {
    failStaticBuild('blog list', err);
  }

  return <BlogListContent initialQuery={initialQuery} initialResult={{ data, total }} />;
}
