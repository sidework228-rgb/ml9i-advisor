import { UNOFFICIAL_NOTICE } from '../config';

/** The "unofficial fan site" notice, shown on every page. */
export function createNotice(): HTMLElement {
  const p = document.createElement('p');
  p.className = 'notice';
  p.setAttribute('role', 'note');
  p.innerHTML = '<strong>Unofficial</strong> ';
  p.append(UNOFFICIAL_NOTICE.replace(/^Unofficial /, ''));
  return p;
}
