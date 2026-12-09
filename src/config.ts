// Site-wide settings. Change values here, not in components.

export const SITE_NAME = 'ML9I Pack & Reroll Advisor';
export const SITE_TAGLINE = 'Pack odds, keep-or-reroll checks and pitch arsenals for MLB 9 Innings players.';

/** Ko-fi supporter tip page. */
export const KOFI_URL = 'https://ko-fi.com/starberrypi';
export const KOFI_LABEL = 'Tip $3 on Ko-fi';

/**
 * The one ad slot. While `enabled` is false it renders an empty, fixed-size placeholder
 * (no network script). To switch on AdSense later: set enabled, client (ca-pub-…) and slot.
 */
export const AD = {
  enabled: true,
  client: 'ca-pub-9731248979992415',
  slot: '3043590874', // responsive display unit, pinned to the slot's fixed size in styles.css
} as const;

export const UNOFFICIAL_NOTICE =
  'Unofficial fan site, not affiliated with MLB, MLBPA or Com2uS.';
