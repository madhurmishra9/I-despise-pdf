import DOMPurify from 'dompurify';

/**
 * Turn untrusted HTML (rendered Markdown, pasted HTML) into safe DOM nodes.
 * Scripts, event handlers, forms, frames and remote resources are removed; the
 * app's CSP blocks anything that slips through as well.
 */
export function sanitizeHtml(html: string): DocumentFragment {
  const frag = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'link', 'meta', 'base'],
    FORBID_ATTR: ['style', 'srcset'],
    // DOMPurify's default URL rule plus blob:, so pictures we unpacked locally (e-books, emails) survive.
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  }) as DocumentFragment;
  // Only keep images that are inline data, never remote URLs (the app is offline).
  frag.querySelectorAll('img').forEach((img) => { if (!/^(data|blob):/i.test(img.getAttribute('src') ?? '')) img.removeAttribute('src'); });
  frag.querySelectorAll('a').forEach((a) => { a.removeAttribute('target'); if (!/^#/.test(a.getAttribute('href') ?? '')) a.setAttribute('data-href', a.getAttribute('href') ?? ''), a.removeAttribute('href'); });
  return frag;
}
