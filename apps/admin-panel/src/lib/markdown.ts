const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

/** Links keep an href only for these; anything else (javascript:, data:) renders as text. */
const SAFE_HREF = /^(https?:\/\/|mailto:|\/|#|\.{0,2}\/)/i;

function inline(text: string): string {
  const codes: string[] = [];
  return text
    .replace(
      /`([^`]+)`/g,
      (_, code: string) => `\uE000${codes.push(`<code>${code}</code>`) - 1}\uE000`
    )
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) =>
      SAFE_HREF.test(href) ? `<a href="${href}">${label}</a>` : label
    )
    .replace(/\*\*(\S(?:[^*]*\S)?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])[*_](\S(?:[^*_]*\S)?)[*_](?![*\w])/g, '$1<em>$2</em>')
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => codes[Number(i)]!);
}

/**
 * A small Markdown subset (headings, paragraphs, lists, quotes, fenced and inline code,
 * emphasis, links) for previewing a note. Every character of the source is HTML-escaped
 * before any tag is added, so the note can never inject markup.
 */
export function markdownToHtml(markdown: string): string {
  const out: string[] = [];
  let paragraph: string[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;
  let fence: string | null = null;
  let code: string[] = [];

  const flush = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(' '))}</p>`);
    if (list) {
      const items = list.items.map((item) => `<li>${inline(item)}</li>`).join('');
      out.push(`<${list.tag}>${items}</${list.tag}>`);
    }
    paragraph = [];
    list = null;
  };

  for (const line of escapeHtml(markdown).split(/\r?\n/)) {
    if (fence) {
      if (line.trim().startsWith(fence)) {
        out.push(`<pre><code>${code.join('\n')}</code></pre>`);
        fence = null;
        code = [];
      } else {
        code.push(line);
      }
      continue;
    }
    const fenceOpen = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    const heading = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    const item = /^\s*(?:([-*+])|\d+[.)])\s+(.*)$/.exec(line);
    const quote = /^ {0,3}&gt;\s?(.*)$/.exec(line);
    if (fenceOpen) {
      flush();
      fence = fenceOpen[1]!;
    } else if (heading) {
      flush();
      const level = heading[1]!.length;
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
    } else if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (paragraph.length || (list && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      list.items.push(item[2]!);
    } else if (quote) {
      flush();
      out.push(`<blockquote>${inline(quote[1]!)}</blockquote>`);
    } else if (!line.trim()) {
      flush();
    } else if (list && /^\s/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else {
      if (list) flush();
      paragraph.push(line.trim());
    }
  }
  if (fence) out.push(`<pre><code>${code.join('\n')}</code></pre>`);
  flush();
  return out.join('\n');
}

const PREVIEW_STYLE =
  'body{font:14px/1.6 system-ui,sans-serif;margin:1rem;color:#1d1d1f}' +
  'pre{background:#f4f4f6;padding:.75rem;overflow:auto}' +
  'code{font-family:ui-monospace,monospace}blockquote{color:#555;border-left:3px solid #ccc;margin:0;padding-left:.75rem}';

/**
 * A complete document for a sandboxed iframe's srcdoc. The policy forbids every fetch and
 * script, in addition to the sandbox, so a preview can never reach the panel's origin.
 */
export function markdownPreviewDocument(markdown: string): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">` +
    `<style>${PREVIEW_STYLE}</style></head><body>${markdownToHtml(markdown)}</body></html>`
  );
}
