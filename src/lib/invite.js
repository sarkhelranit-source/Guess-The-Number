import { cleanCode } from './names';

export const inviteUrl = (roomId) => `${window.location.origin}${window.location.pathname}?room=${roomId}`;

/** Reads ?room=ABCD (or a pasted invite link). */
export function codeFromUrl(url) {
  try {
    const code = cleanCode(new URL(url).searchParams.get('room') || '');
    return code.length === 4 ? code : '';
  } catch {
    return '';
  }
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/** Opens the share sheet if there is one, else copies the link. Returns 'shared' | 'copied' | 'cancelled' | 'failed'. */
export async function shareInvite(roomId) {
  const url = inviteUrl(roomId);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Guess The Number', text: `Help me crack the safe. Room code ${roomId}`, url });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed';
}
