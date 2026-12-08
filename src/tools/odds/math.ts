// Pure odds / expected-value math for the Odds & EV tool. No DOM, no data imports: callers pass the data in.
// Rates in packs.json are PERCENT as Com2uS publishes them; everything returned here is a PROBABILITY (0..1).
// "Points" are OUR reroll tier points (tiers.json), not money and not anything Com2uS publishes.

export type Rates = Record<string, number>;
export type CardType = 'Legend' | 'Supreme' | 'Vintage';
export type Family = 'legend' | 'supreme' | 'vintage';
export type Tier = 'S' | 'A' | null;

export interface PlayerRow {
  name: string;
  type: CardType;
  /** percent per pull of exactly this card at this grade */
  rates: Rates;
  dup?: number;
}

export interface Section {
  section?: string;
  total: number;
  grade_rates: Rates;
  players: PlayerRow[];
}

export interface TierLists {
  legend: { S: string[]; A: string[] };
  supreme: { S: string[]; A: string[] };
  points: Record<string, number>;
  pause_at_points: number;
}

export interface Ticket {
  id: string;
  title: string;
  grade_rates: Rates;
  legend_option_level_rates?: Rates;
  diamond_legend_option_level_rates?: Rates;
}

const p = (percent: number | undefined): number => (percent ?? 0) / 100;

// ---------------------------------------------------------------- grades

/** Grade odds in the game's grade order (only grades the pack can give). */
export function gradeOdds(rates: Rates, gradeOrder: string[]): { grade: string; p: number }[] {
  const known = gradeOrder.filter((g) => g in rates);
  const extra = Object.keys(rates).filter((g) => !gradeOrder.includes(g));
  return [...known, ...extra].map((grade) => ({ grade, p: p(rates[grade]) }));
}

/**
 * Pity cap from the Chance doc's notes, e.g. "...your Diamond Player acquisition rate will increase up to 3%."
 * Returns the grade and the capped probability, or null if the pack has no such rule.
 */
export function pityRule(notes: string[]): { grade: string; capP: number; text: string } | null {
  for (const text of notes) {
    const m = /fail to acquire an? (\w+) .*?increase up to (\d+(?:\.\d+)?)\s*%/i.exec(text);
    if (m) return { grade: m[1], capP: Number(m[2]) / 100, text };
  }
  return null;
}

// ---------------------------------------------------------------- repeated pulls

/** Chance of at least one hit in n independent pulls with per-pull chance q. */
export function chanceWithin(q: number, n: number): number {
  if (q <= 0 || n <= 0) return 0;
  if (q >= 1) return 1;
  return 1 - Math.pow(1 - q, n);
}

/** Fewest packs n so that P(at least one hit in n) >= target. Infinity if q is 0. */
export function packsForChance(q: number, target: number): number {
  if (target <= 0) return 0;
  if (q <= 0) return Infinity;
  if (q >= 1) return 1;
  // log1p keeps tiny q (e.g. one Diamond Vintage card, 0.0012%) accurate
  let n = Math.ceil(Math.log1p(-target) / Math.log1p(-q) - 1e-9);
  if (n < 1) n = 1;
  // guard the float edge: make sure n really reaches the target and n-1 doesn't
  while (chanceWithin(q, n) < target) n++;
  while (n > 1 && chanceWithin(q, n - 1) >= target) n--;
  return n;
}

// ---------------------------------------------------------------- tiers and points

export function tierOf(type: CardType, name: string, tiers: TierLists): Tier {
  const list = type === 'Legend' ? tiers.legend : type === 'Supreme' ? tiers.supreme : null;
  if (!list) return null;
  return list.S.includes(name) ? 'S' : list.A.includes(name) ? 'A' : null;
}

function tierPoints(tier: Tier, tiers: TierLists): number {
  return tier === 'S' ? tiers.points.S_tier_legend_or_supreme : tier === 'A' ? tiers.points.A_tier_legend_or_supreme : 0;
}

/**
 * Our points for one pull, scored as the reroll scorer does it (flows/reroll/score.py):
 * - Legend / Supreme packs: tier points (S 2, A 1), +1 if the card is Diamond grade.
 * - Vintage packs: a Legend scores +1, plus its tier points. Vintage players score nothing,
 *   and a Vintage-pack Legend gets no Diamond bonus (that bonus is for the Legend and Supreme packs).
 */
export function pullPoints(family: Family, type: CardType, tier: Tier, grade: string, tiers: TierLists): number {
  const P = tiers.points;
  if (family === 'vintage') return type === 'Legend' ? P.vintage_pack_gives_legend + tierPoints(tier, tiers) : 0;
  return tierPoints(tier, tiers) + (grade === 'Diamond' && type !== 'Vintage' ? P.legend_or_supreme_is_diamond_grade : 0);
}

// ---------------------------------------------------------------- per-player

export interface PlayerOdds {
  name: string;
  type: CardType;
  tier: Tier;
  /** number of separate cards with this name in the pack (e.g. two B.Ruth cards) */
  cards: number;
  /** probability per pull, by grade */
  byGrade: Rates;
  /** probability per pull, any grade */
  total: number;
}

/** Per-player odds, merging cards that share a name (summing their rates). Sorted by chance, then name. */
export function playerOdds(section: Section, tiers: TierLists): PlayerOdds[] {
  const map = new Map<string, PlayerOdds>();
  for (const row of section.players) {
    const key = `${row.type}|${row.name}`;
    let o = map.get(key);
    if (!o) {
      o = { name: row.name, type: row.type, tier: tierOf(row.type, row.name, tiers), cards: 0, byGrade: {}, total: 0 };
      map.set(key, o);
    }
    o.cards++;
    for (const [g, r] of Object.entries(row.rates)) {
      o.byGrade[g] = (o.byGrade[g] ?? 0) + p(r);
      o.total += p(r);
    }
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export interface PackSummary {
  /** P(the pull is an S-tier Legend/Supreme) */
  pS: number;
  /** P(S- or A-tier) */
  pAPlus: number;
  /** P(the pull is a Legend), useful for Vintage packs */
  pLegend: number;
  /** P(Diamond grade) */
  pDiamond: number;
  /** expected tier points per pack */
  ev: number;
  /** distribution of points per pack: points -> probability */
  dist: Map<number, number>;
}

export function summarize(section: Section, family: Family, tiers: TierLists): PackSummary {
  const s: PackSummary = { pS: 0, pAPlus: 0, pLegend: 0, pDiamond: 0, ev: 0, dist: new Map() };
  for (const row of section.players) {
    const tier = tierOf(row.type, row.name, tiers);
    for (const [grade, r] of Object.entries(row.rates)) {
      const q = p(r);
      if (tier === 'S') s.pS += q;
      if (tier) s.pAPlus += q;
      if (row.type === 'Legend') s.pLegend += q;
      if (grade === 'Diamond') s.pDiamond += q;
      const pts = pullPoints(family, row.type, tier, grade, tiers);
      s.ev += q * pts;
      addTo(s.dist, pts, q);
    }
  }
  // rates are truncated by Com2uS; whatever is missing scores 0
  const covered = sumDist(s.dist);
  if (covered < 1) addTo(s.dist, 0, 1 - covered);
  return s;
}

// ---------------------------------------------------------------- distributions

function addTo(d: Map<number, number>, k: number, q: number): void {
  d.set(k, (d.get(k) ?? 0) + q);
}
function sumDist(d: Map<number, number>): number {
  let t = 0;
  for (const q of d.values()) t += q;
  return t;
}

export function convolve(a: Map<number, number>, b: Map<number, number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const [x, qa] of a) for (const [y, qb] of b) addTo(out, x + y, qa * qb);
  return out;
}

export function bernoulli(q: number, pts: number): Map<number, number> {
  const d = new Map<number, number>();
  if (q < 1) addTo(d, 0, 1 - q);
  if (q > 0) addTo(d, pts, q);
  return d;
}

export function expectation(d: Map<number, number>): number {
  let e = 0;
  for (const [k, q] of d) e += k * q;
  return e;
}

export function atLeast(d: Map<number, number>, k: number): number {
  let t = 0;
  for (const [x, q] of d) if (x >= k) t += q;
  return Math.min(1, t);
}

// ---------------------------------------------------------------- the new-account inbox (one reroll)

export interface NewAccountInput {
  legend: Section;
  supreme: Section;
  vintage: Section;
  diamondSkillTicket: Ticket;
  ultimateSkillTicket: Ticket;
}

export interface NewAccountResult {
  /** EV of each scored item; the Diamond-grade point is its own line (it is shared by the Legend and Supreme packs) */
  parts: { label: string; ev: number }[];
  ev: number;
  dist: Map<number, number>;
  pause: number;
  pPause: number;
}

/** Tier-point distribution (no Diamond bonus) and P(Diamond) of a Legend or Supreme pack, as a joint table. */
function tierAndDiamond(section: Section, tiers: TierLists): Map<string, number> {
  const joint = new Map<string, number>(); // `${tierPts}|${diamond?1:0}` -> probability
  let covered = 0;
  for (const row of section.players) {
    const tp = tierPoints(tierOf(row.type, row.name, tiers), tiers);
    for (const [grade, r] of Object.entries(row.rates)) {
      const key = `${tp}|${grade === 'Diamond' ? 1 : 0}`;
      joint.set(key, (joint.get(key) ?? 0) + p(r));
      covered += p(r);
    }
  }
  if (covered < 1) joint.set('0|0', (joint.get('0|0') ?? 0) + (1 - covered));
  return joint;
}

/**
 * One new account's scored items, scored like flows/reroll/score.py:
 * Legend pack + ALL Supreme pack tier points, ONE point if either of them is Diamond grade,
 * the Ultimate Vintage pack (Legend +1, plus its tier points), the Ultimate skill-trainer ticket (+1 if Diamond)
 * and the Diamond skill-trainer ticket (+1 if Legend Option level III).
 */
export function newAccount(input: NewAccountInput, tiers: TierLists): NewAccountResult {
  const P = tiers.points;
  const leg = tierAndDiamond(input.legend, tiers);
  const sup = tierAndDiamond(input.supreme, tiers);

  let legTierEv = 0, supTierEv = 0, pLegD = 0, pSupD = 0;
  for (const [k, q] of leg) { const [t, d] = k.split('|').map(Number); legTierEv += t * q; pLegD += d * q; }
  for (const [k, q] of sup) { const [t, d] = k.split('|').map(Number); supTierEv += t * q; pSupD += d * q; }

  // Legend + Supreme together, so the shared Diamond point is counted once
  const ls = new Map<number, number>();
  for (const [kl, ql] of leg) {
    const [tl, dl] = kl.split('|').map(Number);
    for (const [ks, qs] of sup) {
      const [ts, ds] = ks.split('|').map(Number);
      addTo(ls, tl + ts + (dl || ds ? P.legend_or_supreme_is_diamond_grade : 0), ql * qs);
    }
  }
  const pAnyDiamond = 1 - (1 - pLegD) * (1 - pSupD);

  const vin = summarize(input.vintage, 'vintage', tiers);
  const ultD = p(input.ultimateSkillTicket.grade_rates.Diamond);
  const dstIII = p(input.diamondSkillTicket.grade_rates.Diamond) * p(input.diamondSkillTicket.legend_option_level_rates?.III);

  let dist = convolve(ls, vin.dist);
  dist = convolve(dist, bernoulli(ultD, P.ultimate_ticket_gives_diamond_trainer));
  dist = convolve(dist, bernoulli(dstIII, P.diamond_skill_trainer_level_III));

  const parts = [
    { label: 'Legend Player Pack: S/A-tier Legend', ev: legTierEv },
    { label: 'ALL Supreme Player Pack: S/A-tier Supreme', ev: supTierEv },
    { label: 'Legend or Supreme is Diamond grade (one point)', ev: pAnyDiamond * P.legend_or_supreme_is_diamond_grade },
    { label: 'Ultimate Vintage Player Pack: a Legend (+ its tier)', ev: vin.ev },
    { label: 'Ultimate Skill Trainer ticket: Diamond trainer', ev: ultD * P.ultimate_ticket_gives_diamond_trainer },
    { label: 'Diamond Skill Trainer ticket: level III', ev: dstIII * P.diamond_skill_trainer_level_III },
  ];
  return {
    parts,
    ev: parts.reduce((t, x) => t + x.ev, 0),
    dist,
    pause: tiers.pause_at_points,
    pPause: atLeast(dist, tiers.pause_at_points),
  };
}
