// Unit tests for src/tools/reroll/score.ts. Run: npm test (Node's built-in runner; Node 23.6+ runs .ts directly).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  scorePulls, scoreDistribution, resolveCard, convolve, chanceAbove, chanceAtLeast, expectedPoints, expectedRerolls,
  legendPackDist, supremePackDist, vintagePackDist, diamondTrainerIIIChance, ultimateDiamondChance,
  type Pulls, type Tiers, type Packs, type Grade, type Dist,
} from '../src/tools/reroll/score.ts';

const load = (f: string) => JSON.parse(readFileSync(new URL(`../src/data/${f}`, import.meta.url), 'utf8'));
const tiers: Tiers = load('tiers.json');
const packs: Packs = load('packs.json');

const none: Pulls = { legend: null, supreme: null, vintage: null, diamondTrainerLevel: null, ultimateTrainerGrade: null };
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('nothing entered scores 0 and says reroll', () => {
  const s = scorePulls(none, tiers);
  assert.equal(s.points, 0);
  assert.equal(s.keep, false);
  assert.equal(s.threshold, 3);
  assert.deepEqual(s.reasons, []);
});

test('S-tier Legend = 2, A-tier Supreme = 1, untiered = 0 with a reason', () => {
  assert.equal(scorePulls({ ...none, legend: { name: "B.Gibson '68", grade: 'Gold' } }, tiers).points, 2);
  assert.equal(scorePulls({ ...none, supreme: { name: 'W.Boggs', grade: 'Silver' } }, tiers).points, 1);
  const s = scorePulls({ ...none, legend: { name: "R.Kiner '49", grade: 'Silver' } }, tiers);
  assert.equal(s.points, 0);
  assert.match(s.reasons[0].text, /isn't on our S\/A tier list/);
});

test('Supreme tiers use the Supreme list, not the Legend list', () => {
  // "T.Seaver" (Supreme) is A-tier; the Legend "T.Seaver '71" is S-tier
  assert.equal(scorePulls({ ...none, supreme: { name: 'T.Seaver', grade: 'Gold' } }, tiers).points, 1);
  assert.equal(scorePulls({ ...none, legend: { name: "T.Seaver '71", grade: 'Gold' } }, tiers).points, 2);
});

test('Vintage pack Legend: +1, plus its own tier points', () => {
  assert.equal(scorePulls({ ...none, vintage: "R.Kiner '49" }, tiers).points, 1);
  assert.equal(scorePulls({ ...none, vintage: "G.Maddux '95" }, tiers).points, 2);
  assert.equal(scorePulls({ ...none, vintage: "B.Gibson '68" }, tiers).points, 3);
  const v = scorePulls({ ...none, vintage: 'vintage' }, tiers);
  assert.equal(v.points, 0);
  assert.equal(v.reasons.length, 1);
});

test('Diamond grade point counts once, from the Legend or Supreme pull', () => {
  const d = (lg: Grade, sg: Grade) =>
    scorePulls({ ...none, legend: { name: "R.Kiner '49", grade: lg }, supreme: { name: 'Z.Nobody', grade: sg } }, tiers).points;
  assert.equal(d('Silver', 'Gold'), 0);
  assert.equal(d('Diamond', 'Gold'), 1);
  assert.equal(d('Silver', 'Diamond'), 1);
  assert.equal(d('Diamond', 'Diamond'), 1);
  // a grade not yet picked scores nothing
  assert.equal(scorePulls({ ...none, legend: { name: "B.Gibson '68", grade: null } }, tiers).points, 2);
});

test('trainer tickets: Ultimate Diamond = 1, Diamond skill trainer III = 1, other levels 0', () => {
  assert.equal(scorePulls({ ...none, ultimateTrainerGrade: 'Diamond' }, tiers).points, 1);
  assert.equal(scorePulls({ ...none, ultimateTrainerGrade: 'Gold' }, tiers).points, 0);
  assert.equal(scorePulls({ ...none, diamondTrainerLevel: 'III' }, tiers).points, 1);
  assert.equal(scorePulls({ ...none, diamondTrainerLevel: 'II' }, tiers).points, 0);
  assert.equal(scorePulls({ ...none, diamondTrainerLevel: 'I' }, tiers).points, 0);
});

test('keep threshold is pause_at_points (3)', () => {
  const two = scorePulls({ ...none, legend: { name: "B.Gibson '68", grade: 'Gold' } }, tiers);
  assert.equal(two.keep, false);
  const three = scorePulls({ ...none, legend: { name: "B.Gibson '68", grade: 'Gold' }, diamondTrainerLevel: 'III' }, tiers);
  assert.equal(three.points, 3);
  assert.equal(three.keep, true);
});

test('best possible account scores 10', () => {
  const s = scorePulls({
    legend: { name: "B.Gibson '68", grade: 'Diamond' }, supreme: { name: 'L.Gehrig', grade: 'Diamond' },
    vintage: "T.Seaver '71", diamondTrainerLevel: 'III', ultimateTrainerGrade: 'Diamond',
  }, tiers);
  assert.equal(s.points, 2 + 2 + (1 + 2) + 1 + 1 + 1);
  assert.equal(s.reasons.reduce((a, r) => a + r.points, 0), s.points);
});

test('every tier-listed card is in its pack (names match packs.json)', () => {
  const names = (id: string) => packs.player_packs.find((p) => p.id === id)!.sections[0].players.map((p) => p.name);
  const leg = names(tiers.new_account_packs.legend);
  const sup = names(tiers.new_account_packs.supreme);
  for (const n of [...tiers.legend.S, ...tiers.legend.A]) assert.ok(leg.includes(n), n);
  for (const n of [...tiers.supreme.S, ...tiers.supreme.A]) assert.ok(sup.includes(n), n);
});

const total = (d: Dist) => d.reduce((a, b) => a + b, 0);

test('per-pack distributions match the Chance rates', () => {
  // Legend pack: 2 S + 5 A of 76 equally likely Legends
  const l = legendPackDist(packs, tiers);
  close(total(l), 1, 1e-8);
  close(l[2], 2 / 76, 1e-8);
  close(l[1], 5 / 76, 1e-8);
  // Supreme pack: 5 S + 33 A of 82
  const s = supremePackDist(packs, tiers);
  close(s[2], 5 / 82, 1e-8);
  close(s[1], 33 / 82, 1e-8);
  // Vintage: a Legend is 3% (2.55 Gold + 0.45 Diamond), spread evenly over the 76 Legends
  const v = vintagePackDist(packs, tiers);
  close(total(v), 1, 1e-8);
  close(v[1] + v[2] + v[3], 0.03, 1e-8);
  close(v[3], 0.03 * 2 / 76, 1e-8);
  close(diamondTrainerIIIChance(packs, tiers), 0.15);
  close(ultimateDiamondChance(packs, tiers), 0.05);
});

test('scoreDistribution agrees with brute force over scorePulls', () => {
  // Enumerate every Legend x Supreme pull (with grades) through scorePulls, then the other three pulls
  // separately (they're independent of it), and convolve.
  const sec = (id: string) => packs.player_packs.find((p) => p.id === id)!.sections[0];
  const L = sec(tiers.new_account_packs.legend);
  const S = sec(tiers.new_account_packs.supreme);
  const V = sec(tiers.new_account_packs.vintage);
  const ls: Dist = new Array(8).fill(0);
  for (const l of L.players) for (const [lg, lr] of Object.entries(l.rates))
    for (const s of S.players) for (const [sg, sr] of Object.entries(s.rates)) {
      const pts = scorePulls({ ...none, legend: { name: l.name, grade: lg as Grade }, supreme: { name: s.name, grade: sg as Grade } }, tiers).points;
      ls[pts] += (lr / L.total) * (sr / S.total);
    }
  const vin: Dist = new Array(4).fill(0);
  for (const v of V.players) {
    const pts = scorePulls({ ...none, vintage: v.type === 'Legend' ? v.name : 'vintage' }, tiers).points;
    vin[pts] += Object.values(v.rates).reduce((a, b) => a + b, 0) / V.total;
  }
  const dst: Dist = [0, 0];
  for (const [lvl, r] of Object.entries(packs.tickets.find((t) => t.id === tiers.new_account_packs.diamond_skill_trainer_ticket)!.legend_option_level_rates!))
    dst[scorePulls({ ...none, diamondTrainerLevel: lvl as 'I' }, tiers).points] += r / 100;
  const ust: Dist = [0, 0];
  for (const [g, r] of Object.entries(packs.tickets.find((t) => t.id === tiers.new_account_packs.ultimate_skill_trainer_ticket)!.grade_rates))
    ust[scorePulls({ ...none, ultimateTrainerGrade: g as 'Gold' }, tiers).points] += r / 100;

  const brute = convolve(convolve(convolve(ls, vin), dst), ust);
  const d = scoreDistribution(packs, tiers);
  close(total(d), 1, 1e-12);
  assert.equal(d.length, 11); // scores 0..10
  for (let k = 0; k < d.length; k++) close(d[k], (brute[k] ?? 0) / total(brute), 1e-9);
});

test('Diamond point probability is 1 - P(neither Diamond)', () => {
  // isolate: with no tiers, and only the grade point, P(score >= 1 from L+S) = 1 - 0.99 * 0.95
  const flat: Tiers = { ...tiers, legend: { S: [], A: [] }, supreme: { S: [], A: [] },
    points: { ...tiers.points, vintage_pack_gives_legend: 0, diamond_skill_trainer_level_III: 0, ultimate_ticket_gives_diamond_trainer: 0 } };
  const d = scoreDistribution(packs, flat);
  close(d[1], 1 - 0.99 * 0.95, 1e-8);
});

test('odds helpers', () => {
  const d: Dist = [0.5, 0.3, 0.2];
  close(chanceAtLeast(d, 1), 0.5);
  close(chanceAbove(d, 1), 0.2);
  close(chanceAbove(d, 2), 0);
  close(chanceAtLeast(d, 0), 1);
  close(expectedPoints(d), 0.7);
  close(expectedRerolls(d, 2), 5);
  assert.equal(expectedRerolls(d, 3), Infinity);
});

test('card picker matching', () => {
  const list = ["B.Gibson '68", "T.Seaver '71", 'T.Seaver', 'L.Gehrig'];
  assert.equal(resolveCard("b.gibson '68", list), "B.Gibson '68");
  assert.equal(resolveCard('gibson 68', list), "B.Gibson '68");
  assert.equal(resolveCard('gehrig', list), 'L.Gehrig');
  assert.equal(resolveCard('T.Seaver', list), 'T.Seaver'); // exact wins over the longer Legend name
  assert.equal(resolveCard('seaver', list), null); // ambiguous
  assert.equal(resolveCard('nobody', list), null);
  assert.equal(resolveCard('  ', list), null);
});
