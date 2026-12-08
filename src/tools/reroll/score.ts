/**
 * Keep-or-reroll scoring: our own tier points for what a fresh account pulls (src/data/tiers.json),
 * and the exact distribution of that score on a new reroll (from packs.json, Com2uS's Chance rates).
 *
 * Pure module: no DOM, no JSON imports (callers pass the data in), so it runs in tests and in the
 * Odds & EV tab (MCA-4 imports scoreDistribution / expectedPoints from here so the two tabs agree).
 *
 * Port of ~/Documents/ML9I/flows/reroll/score.py (scoring only, no OCR). Like score.py:
 *  - a Legend from the Ultimate Vintage pack scores +1 for being a Legend, plus its own S/A tier points;
 *  - the Diamond-grade point counts the Legend-pack and Supreme-pack pulls only (not a Diamond Legend from
 *    the Vintage pack) and is worth 1 point at most, even when both are Diamond.
 * No stat-based criteria: tiers are fixed name lists.
 */

export type Grade = 'Normal' | 'Bronze' | 'Silver' | 'Gold' | 'Diamond';
export type Tier = 'S' | 'A';
export type TrainerLevel = 'I' | 'II' | 'III';

export interface TierList { S: string[]; A: string[] }

export interface Tiers {
  legend: TierList;
  supreme: TierList;
  points: Record<string, number>;
  rules: Record<string, string>;
  pause_at_points: number;
  new_account_packs: {
    legend: string;
    supreme: string;
    vintage: string;
    diamond_skill_trainer_ticket: string;
    ultimate_skill_trainer_ticket: string;
  };
}

export interface PackPlayer { name: string; type: string; rates: Partial<Record<Grade, number>>; dup?: number } // dup = 2 marks a second row of the same name (its own rates)
export interface PackSection { section?: string; total: number; players: PackPlayer[] }
export interface PlayerPack { id: string; title: string; family: string; sections: PackSection[] }
export interface Ticket {
  id: string;
  title: string;
  kind: string;
  grade_rates: Partial<Record<Grade, number>>;
  legend_option_level_rates?: Partial<Record<TrainerLevel, number>>;
}
export interface Packs { player_packs: PlayerPack[]; tickets: Ticket[] }

/** What one new account pulled. `null` = not entered (scores nothing). */
export interface Pulls {
  legend: { name: string; grade: Grade | null } | null;
  supreme: { name: string; grade: Grade | null } | null;
  /** The Ultimate Vintage pack: a Legend's name, 'vintage' for a non-Legend card, or null. */
  vintage: string | 'vintage' | null;
  /** Diamond Skill Trainer Recruit Ticket: the trainer's Legend Option level. */
  diamondTrainerLevel: TrainerLevel | null;
  /** Ultimate Skill Trainer Recruit Ticket: the trainer's grade. */
  ultimateTrainerGrade: 'Gold' | 'Diamond' | null;
}

/** One reason in a verdict. points = 0 lines explain what didn't score. */
export interface Reason { rule: string | null; points: number; text: string }

export interface Score { points: number; keep: boolean; threshold: number; reasons: Reason[] }

export function tierOf(list: TierList, name: string): Tier | null {
  if (list.S.includes(name)) return 'S';
  if (list.A.includes(name)) return 'A';
  return null;
}

/** Points a card earns for its tier (S = 2, A = 1, else 0). */
export function tierPoints(tiers: Tiers, list: TierList, name: string): number {
  const t = tierOf(list, name);
  if (t === 'S') return tiers.points.S_tier_legend_or_supreme;
  if (t === 'A') return tiers.points.A_tier_legend_or_supreme;
  return 0;
}

const tierRule = (t: Tier) => (t === 'S' ? 'S_tier_legend_or_supreme' : 'A_tier_legend_or_supreme');

/** Score one account's pulls, with a reason line for every input (scored or not). */
export function scorePulls(p: Pulls, tiers: Tiers): Score {
  const P = tiers.points;
  const reasons: Reason[] = [];
  const add = (rule: string | null, points: number, text: string) => reasons.push({ rule, points, text });

  const card = (label: string, list: TierList, name: string) => {
    const t = tierOf(list, name);
    if (t) add(tierRule(t), P[tierRule(t)], `${label} ${name} is ${t}-tier`);
    else add(null, 0, `${label} ${name} isn't on our S/A tier list`);
  };

  if (p.legend) card('Legend', tiers.legend, p.legend.name);
  if (p.supreme) card('Supreme', tiers.supreme, p.supreme.name);

  if (p.vintage && p.vintage !== 'vintage') {
    add('vintage_pack_gives_legend', P.vintage_pack_gives_legend, `Ultimate Vintage pack gave a Legend (${p.vintage})`);
    card('Vintage-pack Legend', tiers.legend, p.vintage);
  } else if (p.vintage === 'vintage') {
    add(null, 0, 'Ultimate Vintage pack gave a Vintage card, not a Legend');
  }

  const diamonds = [p.legend && p.legend.grade === 'Diamond' ? 'Legend' : null,
    p.supreme && p.supreme.grade === 'Diamond' ? 'Supreme' : null].filter(Boolean);
  if (diamonds.length) {
    add('legend_or_supreme_is_diamond_grade', P.legend_or_supreme_is_diamond_grade,
      `${diamonds.join(' and ')} ${diamonds.length > 1 ? 'are' : 'is'} Diamond grade` +
        (diamonds.length > 1 ? ' (this point counts once)' : ''));
  } else if (p.legend?.grade || p.supreme?.grade) {
    add(null, 0, 'No Diamond-grade Legend or Supreme');
  }

  if (p.ultimateTrainerGrade === 'Diamond') {
    add('ultimate_ticket_gives_diamond_trainer', P.ultimate_ticket_gives_diamond_trainer,
      'Ultimate Skill Trainer ticket gave a Diamond trainer');
  } else if (p.ultimateTrainerGrade) {
    add(null, 0, 'Ultimate Skill Trainer ticket gave a Gold trainer');
  }

  if (p.diamondTrainerLevel === 'III') {
    add('diamond_skill_trainer_level_III', P.diamond_skill_trainer_level_III, 'Diamond Skill Trainer is level III');
  } else if (p.diamondTrainerLevel) {
    add(null, 0, `Diamond Skill Trainer is level ${p.diamondTrainerLevel} (only III scores)`);
  }

  const points = reasons.reduce((s, r) => s + r.points, 0);
  return { points, keep: points >= tiers.pause_at_points, threshold: tiers.pause_at_points, reasons };
}

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Resolve what a player typed in a card picker to a card name from `list`: an exact match ignoring case,
 * spaces and punctuation ("gibson 68" -> "B.Gibson '68"), else a unique partial match ("gehrig"), else null.
 */
export function resolveCard(text: string, list: string[]): string | null {
  const q = normName(text);
  if (!q) return null;
  const exact = list.find((n) => normName(n) === q);
  if (exact) return exact;
  const partial = list.filter((n) => normName(n).includes(q));
  return partial.length === 1 ? partial[0] : null;
}

/* ---------- Distribution of the score on a fresh reroll ---------- */

/** A discrete distribution: dist[k] = P(score = k). Sums to 1. */
export type Dist = number[];

function findPack(packs: Packs, id: string): PlayerPack {
  const pack = packs.player_packs.find((x) => x.id === id);
  if (!pack) throw new Error(`pack ${id} not in packs.json`);
  if (pack.sections.length !== 1) throw new Error(`pack ${id}: expected one section, got ${pack.sections.length}`);
  return pack;
}

function findTicket(packs: Packs, id: string): Ticket {
  const t = packs.tickets.find((x) => x.id === id);
  if (!t) throw new Error(`ticket ${id} not in packs.json`);
  return t;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function bump(d: Dist, k: number, p: number) {
  while (d.length <= k) d.push(0);
  d[k] += p;
}

/** Convolution of two independent point distributions. */
export function convolve(a: Dist, b: Dist): Dist {
  const out: Dist = [];
  a.forEach((pa, i) => b.forEach((pb, j) => bump(out, i + j, pa * pb)));
  return out;
}

/** Distribution of [tier points, isDiamond] for one pull of a Legend or Supreme pack. Probabilities as fractions. */
function cardPackJoint(pack: PlayerPack, list: TierList, tiers: Tiers): { plain: Dist; diamond: Dist } {
  const s = pack.sections[0];
  const plain: Dist = [];
  const diamond: Dist = [];
  for (const pl of s.players) {
    const pts = tierPoints(tiers, list, pl.name);
    for (const [g, r] of Object.entries(pl.rates) as [Grade, number][]) {
      bump(g === 'Diamond' ? diamond : plain, pts, r / s.total);
    }
  }
  return { plain, diamond };
}

/** Points from one Legend-pack pull (tier points only, no Diamond point). */
export function legendPackDist(packs: Packs, tiers: Tiers): Dist {
  const j = cardPackJoint(findPack(packs, tiers.new_account_packs.legend), tiers.legend, tiers);
  return mergeDists(j.plain, j.diamond);
}

/** Points from one ALL Supreme pack pull (tier points only, no Diamond point). */
export function supremePackDist(packs: Packs, tiers: Tiers): Dist {
  const j = cardPackJoint(findPack(packs, tiers.new_account_packs.supreme), tiers.supreme, tiers);
  return mergeDists(j.plain, j.diamond);
}

/** Points from one Ultimate Vintage pack pull: Legend +1 plus that Legend's tier points. */
export function vintagePackDist(packs: Packs, tiers: Tiers): Dist {
  const s = findPack(packs, tiers.new_account_packs.vintage).sections[0];
  const d: Dist = [];
  for (const pl of s.players) {
    const pts = pl.type === 'Legend' ? tiers.points.vintage_pack_gives_legend + tierPoints(tiers, tiers.legend, pl.name) : 0;
    bump(d, pts, (sum(Object.values(pl.rates) as number[])) / s.total);
  }
  return d;
}

/** Chance (fraction) the Diamond Skill Trainer ticket gives level III. */
export function diamondTrainerIIIChance(packs: Packs, tiers: Tiers): number {
  return (findTicket(packs, tiers.new_account_packs.diamond_skill_trainer_ticket).legend_option_level_rates?.III ?? 0) / 100;
}

/** Chance (fraction) the Ultimate Skill Trainer ticket gives a Diamond trainer. */
export function ultimateDiamondChance(packs: Packs, tiers: Tiers): number {
  return (findTicket(packs, tiers.new_account_packs.ultimate_skill_trainer_ticket).grade_rates.Diamond ?? 0) / 100;
}

function mergeDists(a: Dist, b: Dist): Dist {
  const out: Dist = [];
  a.forEach((p, k) => bump(out, k, p));
  b.forEach((p, k) => bump(out, k, p));
  return out;
}

const bernoulli = (p: number, pts: number): Dist => {
  const d: Dist = [];
  bump(d, 0, 1 - p);
  bump(d, pts, p);
  return d;
};

/**
 * Exact distribution of the new-account reroll score: dist[k] = P(score = k).
 * The five pulls are independent; the Diamond-grade point is shared by the Legend and Supreme pulls.
 */
export function scoreDistribution(packs: Packs, tiers: Tiers): Dist {
  const leg = cardPackJoint(findPack(packs, tiers.new_account_packs.legend), tiers.legend, tiers);
  const sup = cardPackJoint(findPack(packs, tiers.new_account_packs.supreme), tiers.supreme, tiers);
  const dPt = tiers.points.legend_or_supreme_is_diamond_grade;

  // Legend + Supreme, with the Diamond point if either is Diamond.
  const ls: Dist = [];
  for (const [lt, l] of [['plain', leg.plain], ['diamond', leg.diamond]] as const) {
    for (const [st, s] of [['plain', sup.plain], ['diamond', sup.diamond]] as const) {
      const bonus = lt === 'diamond' || st === 'diamond' ? dPt : 0;
      convolve(l, s).forEach((p, k) => bump(ls, k + bonus, p));
    }
  }

  let d = convolve(ls, vintagePackDist(packs, tiers));
  d = convolve(d, bernoulli(diamondTrainerIIIChance(packs, tiers), tiers.points.diamond_skill_trainer_level_III));
  d = convolve(d, bernoulli(ultimateDiamondChance(packs, tiers), tiers.points.ultimate_ticket_gives_diamond_trainer));
  // Com2uS truncates rates to 10 decimals; renormalise so the total is exactly 1.
  const total = sum(d);
  return d.map((p) => p / total);
}

/** P(score >= k) */
export const chanceAtLeast = (d: Dist, k: number): number => sum(d.slice(Math.max(0, k)));
/** P(score > k): the chance another reroll beats a score of k. */
export const chanceAbove = (d: Dist, k: number): number => chanceAtLeast(d, k + 1);
/** Expected score of one reroll. */
export const expectedPoints = (d: Dist): number => d.reduce((s, p, k) => s + k * p, 0);
/** Expected number of rerolls until one reaches score k (1 / P(score >= k)), or Infinity. */
export const expectedRerolls = (d: Dist, k: number): number => {
  const p = chanceAtLeast(d, k);
  return p > 0 ? 1 / p : Infinity;
};
