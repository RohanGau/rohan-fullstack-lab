# `apps/web` End-to-End Portal Audit & Remediation Backlog (Nov 2026)

> **Benchmark:** Top-ranking web portal standards (Nov 2026) — Core Web Vitals, Technical SEO + GEO (AI search), Edge SSR/RSC architecture, Security/CSP, Accessibility (WCAG 2.2 AA), and Automated Quality Gates.  
> **Overall Score at Audit:** ~62 / 100  
> **Companion Standards Skill:** [`.claude/skills/web-portal-standards/SKILL.md`](../.claude/skills/web-portal-standards/SKILL.md)

Use this document as the **task backlog** to close every gap identified during the Nov 2026 audit. Check off items as they are completed and verified against the Phase 3 gates in [`MIGRATION-FEATURE-GATES.md`](../.claude/skills/web-portal-standards/MIGRATION-FEATURE-GATES.md).

---

## Phase 1: Immediate Quick Wins (Highest Ranking & Hygiene ROI)

- [x] **1.1 Export `generateMetadata` on `/blog/[id]`**
  - **File:** `apps/web/src/app/blog/[id]/page.tsx` (imports from `./generateMetadata.tsx`)
  - **Gap:** `generateMetadata.tsx` is a standalone sibling file and is never re-exported from `page.tsx`, so Next.js ignores it and falls back to root layout metadata/canonical (`/`).
  - **Fix:** Re-export `export { generateMetadata } from './generateMetadata';` in `page.tsx` and verify `<title>`, `<meta name="description">`, `<link rel="canonical">`, and `og:*` tags render per post.

- [x] **1.2 Add `generateMetadata` to `/project/[id]`**
  - **File:** `apps/web/src/app/project/[id]/page.tsx`
  - **Gap:** Project detail pages have no `generateMetadata`, falling back to root metadata.
  - **Fix:** Export `generateMetadata` using `getProjectById` (wrapped with `React.cache` in `src/lib/server/projectApi.ts` to deduplicate with the page render), setting title, `stripMarkdown(description).slice(0, 160)`, canonical `/project/${project.id}`, and OpenGraph tags.

- [x] **1.3 Fix Root Layout JSON-LD & Twitter Handle**
  - **File:** `apps/web/src/app/layout.tsx`
  - **Gap:**
    - `twitter.creator` is placeholder `'@yourhandle'`.
    - `ld-website` declares `SearchAction` pointing to `${siteUrl}/search?q={query}`, which does not exist.
    - `ld-navigation` reuses `'@id': '${siteUrl}/#navigation'` across 4 `SiteNavigationElement` nodes in `@graph`, collapsing them into one node.
  - **Fix:** Set real Twitter/X handle (or omit `creator`), remove `SearchAction` (unless `/search` is implemented), and give each `SiteNavigationElement` a unique `@id` (e.g. `#nav-about`, `#nav-blog`, `#nav-project`, `#nav-contact`).

- [x] **1.4 Replace Static `next-sitemap` with Dynamic `src/app/sitemap.ts`**
  - **Files:** `apps/web/src/app/sitemap.ts` (new), `apps/web/next-sitemap.config.js`, `apps/web/package.json` (`postbuild`)
  - **Gap:** `public/sitemap-0.xml` only contains `/`, `/about`, `/contact` — missing `/blog`, `/project`, and all dynamic blog/project URLs.
  - **Fix:** Implement Edge/ISR `src/app/sitemap.ts` fetching all published blogs (using `slug ?? id`) and projects, keeping static routes, and removing `next-sitemap` from `postbuild`.

- [x] **1.5 Replace Build-Time `generate-rss.js` with Dynamic `/rss.xml` Route**
  - **Files:** `apps/web/src/app/rss.xml/route.ts` (new), `apps/web/scripts/generate-rss.js`
  - **Gap:** `public/rss.xml` is only generated at build time, links to `/blog/${post.id}` instead of `post.slug`, and includes raw Markdown in `<description>`.
  - **Fix:** Serve `/rss.xml` from an Edge Route Handler (`Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`) using canonical `/blog/${post.slug ?? post.id}` URLs and `stripMarkdown`.

- [x] **1.6 Fix Contact Form Accessibility (`ContactCard.tsx`)**
  - **File:** `apps/web/src/components/contact/ContactCard.tsx`
  - **Gap:** `name`, `email`, and `message` inputs rely on `placeholder` only, without `<Label htmlFor>` or `aria-describedby` / `aria-invalid` error linkage.
  - **Fix:** Add explicit `<Label htmlFor="...">`, matching `id`s, `aria-invalid={Boolean(fieldErrors.x)}`, and `aria-describedby` pointing to error `<p id="...">`.

- [x] **1.7 Clean Up Minor Code Hygiene**
  - Rename `apps/web/src/components/blog/ BlogCover.tsx` (leading space) → `BlogCover.tsx` and update imports in `BlogArticle.tsx` and `detail.tsx`.
  - Fix stray `•` separator before `user.location` in `apps/web/src/components/profile/ProfileCard.tsx`.

---

## Phase 2: High-Impact Architecture & CWV Upgrades

- [x] **2.1 Convert Home (`/`) and About (`/about`) from CSR-Only to Server Components**
  - **Files:** `apps/web/src/app/page.tsx`, `apps/web/src/app/about/page.tsx`, `apps/web/src/components/home/*`, `apps/web/src/components/about/*`
  - **Gap:** Both pages use `'use client'` + `withClientFallback(..., { ssr: false })`, rendering skeleton loaders in initial HTML and delaying hero/content until client hydration + API fetch (hurts LCP, CLS, and SEO/AI crawlers).
  - **Fix:** Fetch profile, featured projects, and featured blogs on the server (Edge/ISR with `revalidate`), render HTML immediately, and keep only interactive widgets as small `'use client'` islands.

- [x] **2.2 Remove Google Maps `<iframe>` (`FooterMap`) from Global Footer**
  - **Files:** `apps/web/src/components/layout/footer.tsx`, `apps/web/src/components/custom/FooterMap.tsx`, `apps/web/src/app/contact/page.tsx`
  - **Gap:** Every route mounts a Google Maps `<iframe>` in the footer, adding third-party overhead and expanding `frame-src` surface globally.
  - **Fix:** Move `FooterMap` to `/contact` (or use a lightweight click-to-load map facade).

- [x] **2.3 Align Font Variables Between `layout.tsx` and `globals.css`**
  - **Files:** `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`
  - **Gap:** `globals.css` references `--font-geist-sans` and `--font-mono: var(--font-geist-mono)`, while `layout.tsx` loads `Inter` without a `variable` or mono font.
  - **Fix:** Configure `variable: '--font-sans'` on `Inter` (and load a mono font like `JetBrains_Mono` with `variable: '--font-mono'`) and wire them cleanly in `globals.css`.

- [x] **2.4 Optimize Project Images & Server-Render Blog Markdown**
  - **Files:** `apps/web/src/components/project/detail/ProjectArticle.tsx`, `apps/web/src/components/blog/MarkdownRenderer.tsx`
  - **Gap:** `ProjectArticle.tsx` uses raw `<img>` without dimensions/`sizes` (CLS risk). `MarkdownRenderer.tsx` ships `react-markdown` + `remark-gfm` to the client without syntax highlighting or code copy buttons.
  - **Fix:** Replace raw `<img>` with `next/image` (explicit dimensions/aspect container + `sizes`), and move Markdown rendering to the server (with Shiki syntax highlighting + lightweight client copy-code button).

- [x] **2.5 Add `/llms.txt` for AI Search / GEO Discoverability**
  - **File:** `apps/web/src/app/llms.txt/route.ts` (or `public/llms.txt`)
  - **Gap:** No `llms.txt` endpoint for AI search engines and developer agents.
  - **Fix:** Expose a concise Markdown index at `/llms.txt` linking to `/about`, `/project`, `/blog`, and top published articles/projects.

---

## Phase 3: 2026 Production Hardening & Quality Gates

- [x] **3.1 Consolidate CSP & Harden Security Headers**
  - **Files:** `apps/web/next.config.ts`, `apps/web/public/_headers`
  - **Gap:** CSP is duplicated across both files, includes `'unsafe-eval'`, allows broad `img-src https:`, and `public/_headers` sets deprecated `X-XSS-Protection: 1; mode=block`.
  - **Fix:** Single-source or automated sync for headers, remove `'unsafe-eval'` in production if not required, tighten `img-src` to known CDN/avatar domains, and remove `X-XSS-Protection`.

- [x] **3.2 Add Automated Test Suite & CI Quality Gates for `apps/web`**
  - **Files:** `apps/web/package.json`, `.github/workflows/*`
  - **Gap:** Zero unit/component/E2E tests exist in `apps/web` (`*.test.*` / `*.spec.*`).
  - **Fix:** Add Vitest + Testing Library for hooks/components and Playwright E2E + `@axe-core/playwright` + Lighthouse CI checks in GitHub Actions to gate SEO metadata, CWV budgets, and accessibility on every PR.
