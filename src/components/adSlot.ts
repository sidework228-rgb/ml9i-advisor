import { AD } from '../config';

/**
 * The site's single ad slot. Its box has a fixed height per breakpoint (see .ad-slot in
 * styles.css: 320×100 on phones, 728×90 from 768px), so filling it later causes no layout shift.
 * While AD.enabled is false nothing is loaded from the network.
 */
export function createAdSlot(): HTMLElement {
  const slot = document.createElement('aside');
  slot.className = 'ad-slot';
  slot.setAttribute('aria-label', 'Advertisement');

  if (!AD.enabled || !AD.client || !AD.slot) {
    slot.classList.add('ad-slot--placeholder');
    slot.textContent = 'Ad space';
    return slot;
  }

  // AdSense unit. index.html already loads adsbygoogle.js (AdSense wants it in <head>); add it
  // here only if it is missing, so it is never loaded twice.
  if (!document.querySelector('script[src*="adsbygoogle.js"]')) {
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(AD.client)}`;
    s.crossOrigin = 'anonymous';
    document.head.append(s);
  }
  const ins = document.createElement('ins');
  ins.className = 'adsbygoogle';
  // Fixed size, set in styles.css (.ad-slot .adsbygoogle), and no data-ad-format: this is how
  // AdSense pins a responsive unit to an exact size, so it can't grow past the reserved box.
  ins.dataset.adClient = AD.client;
  ins.dataset.adSlot = AD.slot;
  slot.append(ins);
  queueMicrotask(() => {
    const w = window as unknown as { adsbygoogle?: unknown[] };
    (w.adsbygoogle = w.adsbygoogle || []).push({});
  });
  return slot;
}
