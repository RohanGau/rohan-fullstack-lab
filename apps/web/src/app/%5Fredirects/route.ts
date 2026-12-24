import { blogPath, getAllPublishedBlogs } from '@/lib/server/staticContent';

// Emits `out/_redirects` for Cloudflare Pages (the `%5F` folder prefix is Next's escape for a literal `_`).
// Old id-based blog URLs keep 301-ing to the canonical slug URL, as the SSR page did with permanentRedirect.
export const dynamic = 'force-static';

export async function GET() {
  const blogs = await getAllPublishedBlogs();
  const rules = blogs
    .filter((blog) => blog.slug && blog.slug !== blog.id)
    .map((blog) => `/blog/${blog.id} ${blogPath(blog)} 301`);

  return new Response(`${rules.join('\n')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
