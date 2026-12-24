import { SITE_URL } from '@fullstack-lab/constants';

/** Rendered only in stage builds (NEXT_PUBLIC_DEPLOY_ENV=stage) so stage is never mistaken for the live site. */
export function StageBanner() {
  return (
    <div className="w-full bg-amber-400 px-4 py-1 text-center text-xs font-semibold text-black">
      STAGE environment: test content, not the live site ({SITE_URL.replace(/^https?:\/\//, '')})
    </div>
  );
}
