import AboutContent from '@/components/about/AboutContent';
import { getProfilesCached, pickAboutProfile } from '@/lib/server/profileApi';
import { getErrorMessage } from '@fullstack-lab/constants';
import { failStaticBuild } from '@/lib/server/staticContent';

export default async function AboutPage() {
  let user = null;
  let error: string | null = null;

  try {
    const profiles = await getProfilesCached();
    user = pickAboutProfile(profiles);
  } catch (err) {
    failStaticBuild('about profile', err);
    error = getErrorMessage(err);
  }

  return <AboutContent user={user} error={error} />;
}
