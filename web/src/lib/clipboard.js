/** Copy helper that also works on plain http:// where navigator.clipboard is absent. */
import { parseReasoning } from './reasoning';

export async function copyText(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch (error) {
    return false;
  }
}

/** Pure text of a message (images/faces and the reasoning block are skipped). */
export function messageText(segments) {
  return (segments || [])
    .filter((segment) => segment && segment.type === 'text')
    .map((segment) => {
      const parsed = parseReasoning(segment.text || '');
      return parsed ? parsed.body : segment.text || '';
    })
    .join('')
    .trim();
}
