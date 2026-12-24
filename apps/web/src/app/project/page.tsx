import type { Metadata } from 'next';
import ProjectListContent from '@/components/project/list/ProjectListContent';
import { getProjectList } from '@/lib/server/projectApi';
import { failStaticBuild } from '@/lib/server/staticContent';
import { siteUrl } from '@/lib/constant';
import { parseProjectSearchParams } from '@/lib/query';

// Static export: page 1 (default filters) is prerendered; the client applies any URL filters after load.
export const metadata: Metadata = {
  title: 'Projects',
  description:
    'Portfolio of production-grade projects, open-source contributions, and side projects by Rohan Kumar.',
  alternates: {
    canonical: `${siteUrl}/project`,
  },
  openGraph: {
    title: 'Projects - Rohan Kumar',
    description: 'Portfolio of production-grade projects and open-source contributions.',
    url: `${siteUrl}/project`,
    type: 'website',
  },
};

export default async function ProjectListPage() {
  const initialQuery = parseProjectSearchParams({});
  let data: Awaited<ReturnType<typeof getProjectList>>['data'] = [];
  let total = 0;
  try {
    const res = await getProjectList(initialQuery);
    data = res.data;
    total = res.total;
  } catch (err) {
    failStaticBuild('project list', err);
  }

  return <ProjectListContent initialQuery={initialQuery} initialResult={{ data, total }} />;
}
