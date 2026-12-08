import { KOFI_LABEL, KOFI_URL } from '../config';

/** Supporter tip button. The URL comes from KOFI_URL in src/config.ts. */
export function createKofiButton(): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = 'kofi-button';
  a.href = KOFI_URL;
  a.target = '_blank';
  a.rel = 'noopener';
  a.innerHTML = '<span aria-hidden="true">☕</span> ';
  a.append(KOFI_LABEL);
  return a;
}
