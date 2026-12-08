import type { Tool } from '../types';
import packsData from '../../data/packs.json';
import tiersData from '../../data/tiers.json';
import {
  atLeast, chanceWithin, gradeOdds, newAccount, packsForChance, pityRule, playerOdds, summarize,
  type Family, type PlayerOdds, type Rates, type Section, type Ticket, type TierLists,
} from './math';
import './odds.css';

// ---------------------------------------------------------------- data

interface GradePack { id: string; title: string; rates: Rates; same_rate_packs: string[]; notes: string[] }
interface PlayerPack { id: string; title: string; family: Family; grade_pack: string | null; sections: Section[] }

const DATA = packsData as unknown as {
  captured: string; published: string; grade_order: string[];
  grade_packs: GradePack[]; player_packs: PlayerPack[]; tickets: Ticket[];
};
const TIERS = tiersData as unknown as TierLists & {
  new_account_packs: Record<'legend' | 'supreme' | 'vintage' | 'diamond_skill_trainer_ticket' | 'ultimate_skill_trainer_ticket', string>;
};
const GRADES = DATA.grade_order;
const gradePackById = new Map(DATA.grade_packs.map((g) => [g.id, g]));
const playerPackById = new Map(DATA.player_packs.map((p) => [p.id, p]));
// grade tables already covered by a player-level pack aren't listed twice
const coveredGradePacks = new Set(DATA.player_packs.flatMap((p) => [p.id, p.grade_pack ?? '']));
const NEW_ACCOUNT = 'new-account';

// ---------------------------------------------------------------- formatting and DOM helpers

function pct(q: number): string {
  const v = q * 100;
  if (v <= 0) return '0%';
  if (v >= 100 - 1e-6) return '100%';
  if (v >= 99.995) return '>99.99%';
  if (v < 1e-4) return '<0.0001%';
  if (v >= 10) return `${+v.toFixed(1)}%`;
  if (v >= 1) return `${+v.toFixed(2)}%`;
  return `${+v.toPrecision(2)}%`;
}
const packs = (n: number) => (Number.isFinite(n) ? n.toLocaleString('en-US') : 'never');
const pts = (x: number) => x.toFixed(3);

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined && k !== false) el.append(k);
  return el;
}
const opt = (value: string, label: string, selected = false) => {
  const o = h('option', { value }, label);
  o.selected = selected;
  return o;
};
const tierBadge = (t: 'S' | 'A' | null) => (t ? h('span', { class: `odds-tier odds-tier--${t}` }, t) : '');

function tile(label: string, value: string, hint?: string): HTMLElement {
  return h('div', { class: 'odds-tile' },
    h('div', { class: 'odds-tile__value' }, value),
    h('div', { class: 'odds-tile__label' }, label),
    hint ? h('div', { class: 'odds-tile__hint' }, hint) : null);
}

function gradeTable(rates: Rates): HTMLElement {
  const rows = gradeOdds(rates, GRADES).reverse(); // best grade first
  return h('table', { class: 'odds-table odds-grades' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Grade'), h('th', { scope: 'col', class: 'num' }, 'Chance per pack'), h('th', { scope: 'col', 'aria-hidden': 'true' }, ''))),
    h('tbody', {}, ...rows.map(({ grade, p }) => {
      const bar = h('span', { class: `odds-bar odds-bar--${grade.toLowerCase()}` });
      bar.style.width = `${Math.max(p * 100, p > 0 ? 0.5 : 0)}%`;
      return h('tr', {}, h('th', { scope: 'row' }, grade), h('td', { class: 'num' }, pct(p)), h('td', { class: 'odds-barcell' }, bar));
    })));
}

// ---------------------------------------------------------------- targets ("how many packs?")

interface Target { key: string; label: string; q: number; pity?: { capP: number } }

function targetBlock(targets: Target[], selectedKey: string, onPick: (key: string) => void, extra?: Child): HTMLElement {
  const t = targets.find((x) => x.key === selectedKey) ?? targets[0];
  const select = h('select', { id: 'odds-target' }, ...targets.map((x) => opt(x.key, x.label, x.key === t.key)));
  select.addEventListener('change', () => onPick(select.value));

  const result = h('div', { class: 'odds-target-result' });
  if (t.q <= 0) {
    result.append(h('p', {}, 'This pack cannot give that.'));
  } else if (t.pity) {
    const lo = t.pity.capP;
    result.append(
      h('p', {}, 'Chance per pack: ', h('strong', {}, `${pct(t.q)} base`), `, rising after misses up to ${pct(lo)}.`),
      h('ul', { class: 'odds-packs' },
        h('li', {}, h('strong', {}, `${packs(packsForChance(lo, 0.5))}–${packs(packsForChance(t.q, 0.5))}`), ' packs for a 50% chance'),
        h('li', {}, h('strong', {}, `${packs(packsForChance(lo, 0.9))}–${packs(packsForChance(t.q, 0.9))}`), ' packs for a 90% chance')),
      h('p', { class: 'odds-fine' }, `Pity rule not fully modelled: Com2uS doesn't publish how fast the rate rises, so the true count lies between the ${pct(lo)}-every-pack figure (lower) and the ${pct(t.q)} base figure (upper).`));
  } else {
    result.append(
      h('p', {}, 'Chance per pack: ', h('strong', {}, pct(t.q)), ` · in 10 packs: ${pct(chanceWithin(t.q, 10))}`),
      h('ul', { class: 'odds-packs' },
        h('li', {}, h('strong', {}, packs(packsForChance(t.q, 0.5))), ' packs for a 50% chance'),
        h('li', {}, h('strong', {}, packs(packsForChance(t.q, 0.9))), ' packs for a 90% chance')));
  }
  return h('section', { class: 'odds-card' },
    h('h2', {}, 'How many packs for…'),
    h('label', { class: 'odds-field' }, h('span', {}, 'Target'), select),
    extra ?? null,
    result);
}

// ---------------------------------------------------------------- views

interface State { pack: string; section: number; target: string; player: string }

function readState(): State {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  return {
    pack: q.get('pack') ?? `p:${TIERS.new_account_packs.legend}`,
    section: Number(q.get('section') ?? 0) || 0,
    target: q.get('target') ?? '',
    player: q.get('player') ?? '',
  };
}
function writeState(s: State): void {
  const q = new URLSearchParams({ pack: s.pack });
  if (s.section) q.set('section', String(s.section));
  if (s.target) q.set('target', s.target);
  if (s.player && s.target === 'player') q.set('player', s.player);
  history.replaceState(null, '', `#/odds?${q}`);
}

function packPicker(state: State, onChange: (v: string) => void): HTMLElement {
  const sel = h('select', { id: 'odds-pack' },
    opt(NEW_ACCOUNT, 'New-account inbox (one reroll)', state.pack === NEW_ACCOUNT),
    h('optgroup', { label: 'Legend, Supreme & Vintage packs (per-player odds)' },
      ...DATA.player_packs.map((p) => opt(`p:${p.id}`, p.title, state.pack === `p:${p.id}`))),
    h('optgroup', { label: 'Other packs (grade odds)' },
      ...DATA.grade_packs.filter((g) => !coveredGradePacks.has(g.id))
        .map((g) => opt(`g:${g.id}`, g.title + (g.same_rate_packs.length ? ` (+${g.same_rate_packs.length} with the same odds)` : ''), state.pack === `g:${g.id}`))));
  sel.addEventListener('change', () => onChange(sel.value));
  return h('label', { class: 'odds-field odds-field--wide' }, h('span', {}, 'Pack'), sel);
}

function notesBlock(g: GradePack | undefined): HTMLElement | null {
  if (!g) return null;
  return h('details', { class: 'odds-notes' },
    h('summary', {}, 'Notes from the Chance document'),
    g.same_rate_packs.length ? h('p', {}, h('strong', {}, 'Same odds: '), g.same_rate_packs.join(', ')) : null,
    h('ul', {}, ...g.notes.map((n) => h('li', {}, n))));
}

function gradeTargets(rates: Rates, notes: string[]): Target[] {
  const pity = pityRule(notes);
  const present = gradeOdds(rates, GRADES).filter((g) => g.p > 0);
  const out: Target[] = [];
  for (let i = present.length - 1; i >= 1; i--) {
    const g = present[i].grade;
    const q = present.slice(i).reduce((t, x) => t + x.p, 0);
    const exact = i === present.length - 1;
    const t: Target = { key: `grade:${g}`, label: exact ? `${g} grade` : `${g} grade or better`, q };
    if (pity && exact && pity.grade === g) t.pity = { capP: pity.capP };
    out.push(t);
  }
  if (!out.length && present.length) out.push({ key: `grade:${present[0].grade}`, label: `${present[0].grade} grade`, q: present[0].p });
  return out;
}

function renderGradePack(g: GradePack, state: State, rerender: () => void): HTMLElement[] {
  const targets = gradeTargets(g.rates, g.notes);
  const pity = pityRule(g.notes);
  return [
    h('section', { class: 'odds-card' }, h('h2', {}, 'Grade odds'), gradeTable(g.rates),
      h('p', { class: 'odds-fine' }, 'Within a grade every player is equally likely (1/n), per the Chance document. Per-player odds and tier points are only shown for Legend, Supreme and Vintage packs.')),
    targets.length ? targetBlock(targets, state.target, (k) => { state.target = k; rerender(); }) : h('span'),
    pity ? h('p', { class: 'odds-pity' }, h('strong', {}, 'Pity rule: '), pity.text) : h('span'),
    notesBlock(g) ?? h('span'),
  ];
}

function playerTable(rows: PlayerOdds[], gradeCols: string[], onPick: (name: string) => void): HTMLElement {
  const filter = h('input', { type: 'search', placeholder: 'Filter players…', 'aria-label': 'Filter players', class: 'odds-filter' });
  const tbody = h('tbody');
  const mixed = new Set(rows.map((r) => r.type)).size > 1;
  const draw = () => {
    const f = filter.value.trim().toLowerCase();
    tbody.replaceChildren(...rows.filter((r) => !f || r.name.toLowerCase().includes(f)).map((r) => {
      const btn = h('button', { type: 'button', class: 'odds-linkbtn', title: 'Packs needed for this player' }, r.name);
      btn.addEventListener('click', () => onPick(r.name));
      return h('tr', {},
        h('th', { scope: 'row' }, btn, r.cards > 1 ? h('span', { class: 'odds-fine' }, ` (${r.cards} cards)`) : null, ' ', tierBadge(r.tier)),
        mixed ? h('td', {}, r.type) : null,
        ...gradeCols.map((g) => h('td', { class: 'num' }, r.byGrade[g] ? pct(r.byGrade[g]) : '–')),
        h('td', { class: 'num' }, h('strong', {}, pct(r.total))));
    }));
  };
  filter.addEventListener('input', draw);
  draw();
  return h('section', { class: 'odds-card' },
    h('h2', {}, `Per-player odds (${rows.length})`),
    filter,
    h('div', { class: 'odds-scroll' },
      h('table', { class: 'odds-table odds-players' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Player'), mixed ? h('th', { scope: 'col' }, 'Type') : null,
          ...gradeCols.map((g) => h('th', { scope: 'col', class: 'num' }, g)), h('th', { scope: 'col', class: 'num' }, 'Any grade'))),
        tbody)),
    h('p', { class: 'odds-fine' }, 'Chance per pack of exactly that card. Tap a name to see how many packs it takes. S / A = our tier list.'));
}

function renderPlayerPack(pk: PlayerPack, state: State, rerender: () => void): HTMLElement[] {
  const secIdx = Math.min(state.section, pk.sections.length - 1);
  const sec = pk.sections[secIdx];
  const out: HTMLElement[] = [];

  if (pk.sections.length > 1) {
    const sel = h('select', { id: 'odds-section' }, ...pk.sections.map((s, i) => opt(String(i), s.section ?? `Choice ${i + 1}`, i === secIdx)));
    sel.addEventListener('change', () => { state.section = Number(sel.value); state.player = ''; if (state.target === 'player') state.target = ''; rerender(); });
    out.push(h('label', { class: 'odds-field' }, h('span', {}, 'Your choice'), sel));
  }

  const s = summarize(sec, pk.family, TIERS);
  const rows = playerOdds(sec, TIERS);
  const isVintage = pk.family === 'vintage';
  out.push(h('section', { class: 'odds-card' },
    h('h2', {}, 'Per pack'),
    h('div', { class: 'odds-tiles' },
      tile('S-tier', pct(s.pS), isVintage ? 'S-tier Legend' : undefined),
      tile('A-tier or better', pct(s.pAPlus)),
      isVintage ? tile('Legend', pct(s.pLegend)) : tile('Diamond grade', pct(s.pDiamond)),
      tile('Expected tier points', pts(s.ev), 'our points, not money')),
    h('p', { class: 'odds-fine' }, isVintage
      ? 'Tier points here: a Legend scores 1, plus 2 if it is S-tier or 1 if A-tier. Vintage players score 0.'
      : 'Tier points here: S-tier 2, A-tier 1, plus 1 if the card is Diamond grade.')));

  const gp = pk.grade_pack ? gradePackById.get(pk.grade_pack) : undefined;
  const notes = gp?.notes ?? [];
  const targets: Target[] = [
    { key: 'S', label: 'an S-tier card', q: s.pS },
    { key: 'A', label: 'an A-tier or better card', q: s.pAPlus },
    ...(isVintage ? [{ key: 'legend', label: 'a Legend', q: s.pLegend }] : []),
    ...gradeTargets(sec.grade_rates, notes),
  ];
  const player = rows.find((r) => r.name === state.player) ?? rows[0];
  targets.push({ key: 'player', label: 'a specific player…', q: player?.total ?? 0 });

  let picker: HTMLElement | undefined;
  if (state.target === 'player' && rows.length) {
    const listId = 'odds-player-list';
    const input = h('input', { type: 'text', list: listId, value: player.name, 'aria-label': 'Player', class: 'odds-player-input' });
    input.addEventListener('change', () => {
      const hit = rows.find((r) => r.name.toLowerCase() === input.value.trim().toLowerCase());
      if (hit) { state.player = hit.name; rerender(); }
    });
    picker = h('label', { class: 'odds-field' }, h('span', {}, 'Player'), input,
      h('datalist', { id: listId }, ...rows.map((r) => h('option', { value: r.name }))),
      h('span', { class: 'odds-fine' }, ` ${player.type}`, player.tier ? `, ${player.tier}-tier` : ''));
  }
  out.push(targetBlock(targets, state.target || (targets.find((t) => t.q > 0) ?? targets[0]).key, (k) => { state.target = k; rerender(); }, picker));

  out.push(h('section', { class: 'odds-card' }, h('h2', {}, 'Grade odds'), gradeTable(sec.grade_rates)));
  const gradeCols = GRADES.filter((g) => (sec.grade_rates[g] ?? 0) > 0).reverse();
  out.push(playerTable(rows, gradeCols, (name) => { state.target = 'player'; state.player = name; rerender(); window.scrollTo({ top: 0 }); }));
  const pity = pityRule(notes);
  if (pity) out.push(h('p', { class: 'odds-pity' }, h('strong', {}, 'Pity rule: '), pity.text));
  const nb = notesBlock(gp);
  if (nb) out.push(nb);
  return out;
}

function renderNewAccount(): HTMLElement[] {
  const ids = TIERS.new_account_packs;
  const sec = (id: string) => playerPackById.get(id)!.sections[0];
  const ticket = (id: string) => DATA.tickets.find((t) => t.id === id)!;
  const r = newAccount({
    legend: sec(ids.legend), supreme: sec(ids.supreme), vintage: sec(ids.vintage),
    diamondSkillTicket: ticket(ids.diamond_skill_trainer_ticket), ultimateSkillTicket: ticket(ids.ultimate_skill_trainer_ticket),
  }, TIERS);
  const maxPts = Math.max(...r.dist.keys());
  const distRows: HTMLElement[] = [];
  for (let k = 0; k <= maxPts; k++) {
    const q = r.dist.get(k) ?? 0;
    distRows.push(h('tr', {}, h('th', { scope: 'row' }, String(k)), h('td', { class: 'num' }, pct(q)), h('td', { class: 'num' }, pct(atLeast(r.dist, k)))));
  }
  return [
    h('section', { class: 'odds-card' },
      h('h2', {}, 'One new account, all scored items'),
      h('div', { class: 'odds-tiles' },
        tile('Expected tier points', pts(r.ev), 'per reroll'),
        tile(`${r.pause}+ points (keep)`, pct(r.pPause), 'our pause threshold'),
        tile('Rerolls for 50%', packs(packsForChance(r.pPause, 0.5))),
        tile('Rerolls for 90%', packs(packsForChance(r.pPause, 0.9)))),
      h('table', { class: 'odds-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Item'), h('th', { scope: 'col', class: 'num' }, 'Expected points'))),
        h('tbody', {}, ...r.parts.map((x) => h('tr', {}, h('th', { scope: 'row' }, x.label), h('td', { class: 'num' }, pts(x.ev))))),
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Total'), h('td', { class: 'num' }, h('strong', {}, pts(r.ev)))))),
      h('p', { class: 'odds-fine' }, "The Signature, Team Selective and Wish Diamond Prime packs in the inbox aren't scored. Pick a pack above for per-player odds.")),
    h('section', { class: 'odds-card' },
      h('h2', {}, 'Points per reroll'),
      h('table', { class: 'odds-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Points'), h('th', { scope: 'col', class: 'num' }, 'Exactly'), h('th', { scope: 'col', class: 'num' }, 'At least'))),
        h('tbody', {}, ...distRows))),
  ];
}

// ---------------------------------------------------------------- tool

const tool: Tool = {
  id: 'odds',
  label: 'Odds & EV',
  title: 'Pack odds & expected value',
  intro: "Grade odds for every pack, plus per-player odds and expected tier points for Legend, Supreme, Vintage and new-account packs. Rates come from Com2uS's published in-game Chance document.",
  mount(root) {
    const state = readState();
    const valid = state.pack === NEW_ACCOUNT
      || (state.pack.startsWith('p:') && playerPackById.has(state.pack.slice(2)))
      || (state.pack.startsWith('g:') && gradePackById.has(state.pack.slice(2)));
    if (!valid) state.pack = `p:${TIERS.new_account_packs.legend}`;

    const controls = h('div', { class: 'odds-controls' });
    const body = h('div', { class: 'odds-body' });
    const footer = h('footer', { class: 'odds-source' },
      h('p', {}, h('strong', {}, '“EV” = expected value in our own reroll tier points '), '(S-tier Legend/Supreme 2, A-tier 1, Diamond grade +1, and so on), not money or anything Com2uS publishes.'),
      h('p', {}, `Source: Com2uS in-game Chance document, published ${DATA.published}, captured ${DATA.captured}. Rates are as published (truncated to 10 decimals by Com2uS). Each pack is treated as an independent pull.`));

    const rerender = () => {
      writeState(state);
      controls.replaceChildren(packPicker(state, (v) => {
        state.pack = v; state.section = 0; state.target = ''; state.player = '';
        rerender();
      }));
      let views: HTMLElement[];
      if (state.pack === NEW_ACCOUNT) views = renderNewAccount();
      else if (state.pack.startsWith('p:')) views = renderPlayerPack(playerPackById.get(state.pack.slice(2))!, state, rerender);
      else views = renderGradePack(gradePackById.get(state.pack.slice(2))!, state, rerender);
      body.replaceChildren(...views);
    };
    rerender();
    root.append(controls, body, footer);
  },
};

export default tool;
