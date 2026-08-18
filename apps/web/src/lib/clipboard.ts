/**
 * Copy text to the clipboard. Returns true on success, false otherwise.
 *
 * `navigator.clipboard` only exists in a secure context, which covers the two ways
 * this app is normally reached — localhost and HTTPS — but not a self-hosted instance
 * opened over plain HTTP on a LAN or VPN address. There the property is undefined, and
 * without a fallback every copy button silently does nothing, including the one offering
 * the 2FA recovery codes, which are shown once.
 *
 * The fallback is `execCommand('copy')`: deprecated, but the only thing that works
 * outside a secure context and supported everywhere. It is tried second, so a modern
 * browser never reaches it.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Denied permission or a transient failure: fall through rather than give up.
    }
  }
  return copyViaSelection(text);
}

function copyViaSelection(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  // readOnly rather than disabled: a disabled field cannot be selected.
  area.readOnly = true;
  // Off-screen but still rendered, since a hidden field cannot be selected either.
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.opacity = '0';
  area.style.pointerEvents = 'none';
  document.body.appendChild(area);
  try {
    area.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
