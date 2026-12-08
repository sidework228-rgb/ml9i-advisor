// Unit tests for src/tools/odds/math.ts, checked against hand calculations.
// Run: npm test   (node:test; Node >= 23 runs .ts directly)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  atLeast, chanceWithin, expectation, gradeOdds, newAccount, packsForChance, pityRule, playerOdds, pullPoints,
  summarize, type Section, type TierLists,
} from '../src/tools/odds/math.ts';

const load = (f: string) => JSON.parse(readFileSync(new URL(`../src/data/${f}`, import.meta.url), 'utf8'));
const packs = load('packs.json');
const tiers: TierLists = load('tiers.json');
const pack = (id: string) => packs.player_packs.find((x: { id: string }) => x.id === id);
const section = (id: string): Section => pack(id).sections[0];
const close = (a: number, b: number, eps = 1e-7) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('packsForChance / chanceWithin: hand values', () => {
  // 1 - 0.99^n >= 0.5  ->  n >= ln 0.5 / ln 0.99 = 68.97
  assert.equal(packsForChance(0.01, 0.5), 69);
  assert.equal(packsForChance(0.01, 0.9), 230); // ln 0.1 / ln 0.99 = 229.1
  assert.equal(packsForChance(0.03, 0.5), 23); // 22.76
  assert.equal(packsForChance(0.03, 0.9), 76); // 75.6
  assert.equal(packsForChance(0.5, 0.5), 1); // exact boundary
  assert.equal(packsForChance(0.5, 0.75), 2); // 1 - 0.25 exactly
  assert.equal(packsForChance(1, 0.9), 1);
  assert.equal(packsForChance(0, 0.5), Infinity);
  close(chanceWithin(0.01, 69), 1 - 0.99 ** 69);
  assert.ok(chanceWithin(0.01, 68) < 0.5);
  // tiny rates stay accurate (one Diamond Vintage card in the Ultimate Vintage pack is ~0.036%)
  const q = 0.00035926;
  const n = packsForChance(q, 0.9);
  assert.ok(chanceWithin(q, n) >= 0.9 && chanceWithin(q, n - 1) < 0.9);
});

test('gradeOdds keeps the game grade order and converts percent', () => {
  const g = gradeOdds({ Diamond: 1, Gold: 19, Silver: 80 }, packs.grade_order);
  assert.deepEqual(g.map((x) => x.grade), ['Silver', 'Gold', 'Diamond']);
  close(g[2].p, 0.01);
});

test('pityRule reads the Premium pack note (Diamond rate rises up to 3%)', () => {
  const prem = packs.grade_packs.find((x: { id: string }) => x.id === 'all-premium-player-pack');
  const r = pityRule(prem.notes);
  assert.ok(r);
  assert.equal(r.grade, 'Diamond');
  close(r.capP, 0.03);
  const basic = packs.grade_packs.find((x: { id: string }) => x.id === 'all-basic-player-pack');
  assert.equal(pityRule(basic.notes), null);
});

test('Legend Player Pack: 76 Legends at 1/76, S=2, A=5', () => {
  const s = summarize(section('legend-player-pack'), 'legend', tiers);
  close(s.pS, 2 / 76);
  close(s.pAPlus, 7 / 76);
  close(s.pDiamond, 0.01);
  // EV = (2 S * 2 pts + 5 A * 1 pt) / 76 + P(Diamond) * 1
  close(s.ev, 9 / 76 + 0.01);
  close(expectation(s.dist), s.ev);
  close([...s.dist.values()].reduce((a, b) => a + b, 0), 1);
  const gibson = playerOdds(section('legend-player-pack'), tiers).find((x) => x.name === "B.Gibson '68")!;
  assert.equal(gibson.tier, 'S');
  close(gibson.total, 1 / 76);
  close(gibson.byGrade.Diamond, 0.01 / 76);
});

test('ALL Supreme Player Pack: 82 Supremes at 1/82, S=5, A=33', () => {
  const s = summarize(section('all-supreme-player-pack'), 'supreme', tiers);
  close(s.pS, 5 / 82);
  close(s.pAPlus, 38 / 82);
  close(s.ev, (5 * 2 + 33) / 82 + 0.05);
});

test('Ultimate Vintage pack: Legend 3%, scored +1 plus tier, no Diamond bonus', () => {
  const s = summarize(section('ultimate-vintage-player-pack'), 'vintage', tiers);
  close(s.pLegend, 0.03);
  close(s.pS, 0.03 * 2 / 76);
  // EV = 3% * 1 + 3% * (2*2 + 5*1) / 76
  close(s.ev, 0.03 + 0.03 * 9 / 76);
  assert.equal(pullPoints('vintage', 'Legend', 'S', 'Diamond', tiers), 3);
  assert.equal(pullPoints('vintage', 'Vintage', null, 'Diamond', tiers), 0);
  assert.equal(pullPoints('legend', 'Legend', 'S', 'Diamond', tiers), 3);
  assert.equal(pullPoints('supreme', 'Supreme', null, 'Diamond', tiers), 1);
});

test('Supreme Player Pack: the two B.Ruth cards merge into one row at 2/6', () => {
  const rows = playerOdds(section('supreme-player-pack'), tiers);
  const ruth = rows.find((x) => x.name === 'B.Ruth')!;
  assert.equal(ruth.cards, 2);
  close(ruth.total, 2 / 6, 1e-6);
  close(rows.reduce((t, r) => t + r.total, 0), 1, 1e-6);
});

test('new-account inbox: EV is the sum of the hand-calculated parts', () => {
  const t = (id: string) => packs.tickets.find((x: { id: string }) => x.id === id);
  const r = newAccount({
    legend: section('legend-player-pack'),
    supreme: section('all-supreme-player-pack'),
    vintage: section('ultimate-vintage-player-pack'),
    diamondSkillTicket: t('diamond-skill-trainer-recruit-ticket'),
    ultimateSkillTicket: t('ultimate-skill-trainer-recruit-ticket'),
  }, tiers);
  const hand = 9 / 76 + 43 / 82 + (1 - 0.99 * 0.95) + (0.03 + 0.03 * 9 / 76) + 0.05 + 0.15;
  close(r.ev, hand);
  close(expectation(r.dist), hand); // the distribution agrees with the parts
  close([...r.dist.values()].reduce((a, b) => a + b, 0), 1);
  assert.equal(r.pause, 3);
  assert.ok(r.pPause > 0 && r.pPause < 0.1);
});

test('new-account: the Diamond point is counted once when both packs are Diamond', () => {
  const one = (name: string, type: 'Legend' | 'Supreme'): Section =>
    ({ total: 100, grade_rates: { Diamond: 100 }, players: [{ name, type, rates: { Diamond: 100 } }] });
  const never = { id: 'x', title: 'x', grade_rates: { Gold: 100 } };
  const r = newAccount({
    legend: one("D.McLain '68", 'Legend'), // A-tier: 1
    supreme: one('L.Gehrig', 'Supreme'), // S-tier: 2
    vintage: { total: 100, grade_rates: { Gold: 100 }, players: [{ name: 'V', type: 'Vintage', rates: { Gold: 100 } }] },
    diamondSkillTicket: never,
    ultimateSkillTicket: never,
  }, tiers);
  assert.deepEqual([...r.dist.entries()], [[4, 1]]); // 1 + 2 + one Diamond point
  assert.equal(atLeast(r.dist, 3), 1);
});
