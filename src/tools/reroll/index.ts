import type { Tool } from '../types';
import packsJson from '../../data/packs.json';
import tiersJson from '../../data/tiers.json';
import {
  scorePulls, scoreDistribution, resolveCard as resolve, chanceAbove, chanceAtLeast, expectedRerolls, tierOf, tierPoints,
  type Grade, type Packs, type Pulls, type Tiers, type TrainerLevel, type TierList, type PlayerPack,
} from './score';
import './reroll.css';

const packs = packsJson as unknown as Packs & { grade_order: Grade[] };
const tiers = tiersJson as unknown as Tiers;
const NA = tiers.new_account_packs;

const pack = (id: string): PlayerPack => packs.player_packs.find((p) => p.id === id)!;
const ticket = (id: string) => packs.tickets.find((t) => t.id === id)!;

const LEGEND_PACK = pack(NA.legend);
const SUPREME_PACK = pack(NA.supreme);
const VINTAGE_PACK = pack(NA.vintage);
const DST = ticket(NA.diamond_skill_trainer_ticket);
const UST = ticket(NA.ultimate_skill_trainer_ticket);

const names = (p: PlayerPack, type?: string) =>
  [...new Set(p.sections[0].players.filter((x) => !type || x.type === type).map((x) => x.name))].sort((a, b) =>
    a.localeCompare(b));
const gradesOf = (p: PlayerPack): Grade[] => {
  const present = new Set(p.sections[0].players.flatMap((x) => Object.keys(x.rates)));
  return packs.grade_order.filter((g) => present.has(g));
};

const LEGENDS = names(LEGEND_PACK);
const SUPREMES = names(SUPREME_PACK);
const VINTAGE_LEGENDS = names(VINTAGE_PACK, 'Legend');
const LEVELS: TrainerLevel[] = (['I', 'II', 'III'] as const).filter((l) => (DST.legend_option_level_rates?.[l] ?? 0) > 0);
const UST_GRADES = (['Gold', 'Diamond'] as const).filter((g) => (UST.grade_rates[g] ?? 0) > 0);

/** Score distribution of a fresh reroll: computed once from the Chance data. */
const DIST = scoreDistribution(packs, tiers);

const pct = (p: number) => {
  const v = p * 100;
  if (v === 0) return '0%';
  if (v < 0.01) return '<0.01%';
  return `${v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : v.toFixed(0)}%`;
};
const oneIn = (n: number) => (Number.isFinite(n) ? `about 1 in ${n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString()}` : 'never');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
}

let uid = 0;

/** Segmented radio group. Returns the fieldset and a getter/setter. */
function segmented<T extends string>(legend: string, options: readonly T[], labels: Partial<Record<T, string>> = {}) {
  const name = `rr-${++uid}`;
  const fs = el('fieldset', { class: 'rr-seg' }, el('legend', { class: 'rr-sublabel', text: legend }));
  const inputs = options.map((o) => {
    const input = el('input', { type: 'radio', name, value: o });
    fs.append(el('label', {}, input, el('span', { text: labels[o] ?? o })));
    return input;
  });
  return {
    node: fs,
    get: () => (inputs.find((i) => i.checked)?.value as T | undefined) ?? null,
    set: (v: T | null) => inputs.forEach((i) => (i.checked = i.value === v)),
  };
}

/** Searchable card picker: a text input with a datalist; shows the card's tier once resolved. */
function cardPicker(label: string, list: string[], tierList: TierList) {
  const id = `rr-${++uid}`;
  const dl = el('datalist', { id: `${id}-list` });
  for (const n of list) {
    const t = tierOf(tierList, n);
    dl.append(el('option', t ? { value: n, label: `${t}-tier` } : { value: n }));
  }
  const input = el('input', {
    id, type: 'search', list: `${id}-list`, autocomplete: 'off', spellcheck: 'false',
    placeholder: `Type to search ${list.length} cards`,
  });
  const status = el('span', { class: 'rr-status', 'aria-live': 'polite' });
  const node = el('div', { class: 'rr-picker' }, el('label', { for: id, class: 'rr-sublabel', text: label }),
    el('div', { class: 'rr-picker-row' }, input, status), dl);
  let value: string | null = null;
  const show = () => {
    status.className = 'rr-status';
    if (value) {
      const t = tierOf(tierList, value);
      status.textContent = t ? `${t}-tier · +${tierPoints(tiers, tierList, value)}` : 'Not tiered · +0';
      status.classList.add(t ? `rr-tier-${t}` : 'rr-tier-none');
    } else if (input.value.trim()) {
      status.textContent = 'Pick a card from the list';
      status.classList.add('rr-warn');
    } else status.textContent = '';
  };
  return {
    node, input,
    /** Re-read the text; canonicalise it on commit (change/blur). */
    read(commit: boolean) {
      value = resolve(input.value, list);
      if (commit && value) input.value = value;
      show();
    },
    get: () => value,
    set(v: string | null) { input.value = v ?? ''; value = v && list.includes(v) ? v : null; show(); },
  };
}

function section(title: string, hint: string, ...kids: Node[]) {
  return el('section', { class: 'rr-item' }, el('h2', { text: title }), el('p', { class: 'rr-hint', text: hint }), ...kids);
}

/* ---------- URL state (#/reroll?l=..&lg=..) so a result can be shared ---------- */
type State = { l: string | null; lg: Grade | null; s: string | null; sg: Grade | null; v: string | null; d: TrainerLevel | null; u: 'Gold' | 'Diamond' | null };
const KEYS = ['l', 'lg', 's', 'sg', 'v', 'd', 'u'] as const;

function readHash(): Partial<State> {
  const q = location.hash.split('?')[1];
  if (!q) return {};
  const p = new URLSearchParams(q);
  return Object.fromEntries(KEYS.map((k) => [k, p.get(k)])) as Partial<State>;
}
function writeHash(s: State) {
  const p = new URLSearchParams();
  for (const k of KEYS) if (s[k]) p.set(k, s[k]!);
  const q = p.toString();
  history.replaceState(null, '', `#/reroll${q ? `?${q}` : ''}`);
}

const tool: Tool = {
  id: 'reroll',
  label: 'Keep or reroll',
  title: 'Keep or reroll?',
  intro: "Enter what your new account pulled from its welcome packs and tickets. We score it with our own tier points and tell you whether to keep it or reroll, and the odds of doing better.",
  mount(root) {
    const leg = cardPicker('Legend', LEGENDS, tiers.legend);
    const legGrade = segmented('Grade', gradesOf(LEGEND_PACK));
    const sup = cardPicker('Supreme', SUPREMES, tiers.supreme);
    const supGrade = segmented('Grade', gradesOf(SUPREME_PACK));
    const vinKind = segmented('It gave', ['vintage', 'legend'] as const, { vintage: 'A Vintage card', legend: 'A Legend' });
    const vin = cardPicker('Which Legend', VINTAGE_LEGENDS, tiers.legend);
    const dst = segmented('Legend Option level', LEVELS);
    const ust = segmented('Trainer grade', UST_GRADES);

    const vinPickerWrap = el('div', { class: 'rr-vin-legend' }, vin.node);

    const form = el('form', { class: 'rr-form', autocomplete: 'off' },
      section(LEGEND_PACK.title, 'The Legend you got and its grade (Legends print it on the card).', leg.node, legGrade.node),
      section(SUPREME_PACK.title, 'The Supreme and its grade (a Diamond Supreme has a blue frame, Gold amber, Silver grey).', sup.node, supGrade.node),
      section(VINTAGE_PACK.title, 'Did it give a Legend? About 3% do.', vinKind.node, vinPickerWrap),
      section(DST.title, 'The skill trainer\'s Legend Option level (I, II or III).', dst.node),
      section(UST.title, 'Gold (95%) or Diamond (5%) skill trainer.', ust.node),
      el('div', { class: 'rr-actions' }, el('button', { type: 'reset', class: 'rr-reset', text: 'Clear all' })),
    );

    const result = el('aside', { class: 'rr-result', 'aria-live': 'polite' });
    root.append(el('div', { class: 'rr-layout' }, form, result));

    const pulls = (): Pulls => ({
      legend: leg.get() ? { name: leg.get()!, grade: legGrade.get() } : null,
      supreme: sup.get() ? { name: sup.get()!, grade: supGrade.get() } : null,
      vintage: vinKind.get() === 'vintage' ? 'vintage' : vinKind.get() === 'legend' ? vin.get() : null,
      diamondTrainerLevel: dst.get(),
      ultimateTrainerGrade: ust.get(),
    });

    const missing = (): string[] => {
      const m: string[] = [];
      if (!leg.get()) m.push('the Legend');
      else if (!legGrade.get()) m.push("the Legend's grade");
      if (!sup.get()) m.push('the Supreme');
      else if (!supGrade.get()) m.push("the Supreme's grade");
      if (!vinKind.get() || (vinKind.get() === 'legend' && !vin.get())) m.push('the Vintage pack');
      if (!dst.get()) m.push('the Diamond Skill Trainer level');
      if (!ust.get()) m.push('the Ultimate ticket');
      return m;
    };

    const render = () => {
      vinPickerWrap.hidden = vinKind.get() !== 'legend';
      const s = scorePulls(pulls(), tiers);
      const miss = missing();
      const done = miss.length === 0;
      const verdict = s.keep ? 'Keep' : done ? 'Reroll' : 'Reroll so far';

      const reasons = el('ul', { class: 'rr-reasons' });
      for (const r of s.reasons) {
        reasons.append(el('li', { class: r.points ? 'rr-scored' : 'rr-zero' },
          el('span', { class: 'rr-pts', text: r.points ? `+${r.points}` : '0' }), el('span', { text: r.text })));
      }
      if (!s.reasons.length) reasons.append(el('li', { class: 'rr-zero' }, el('span', { class: 'rr-pts', text: '–' }), el('span', { text: 'Nothing entered yet.' })));

      const beat = chanceAbove(DIST, s.points);
      const bar = chanceAtLeast(DIST, s.threshold);
      const odds = el('dl', { class: 'rr-odds' },
        el('dt', { text: `A fresh reroll beats ${s.points} point${s.points === 1 ? '' : 's'}` }),
        el('dd', { text: `${pct(beat)} (${oneIn(1 / beat)})` }),
        el('dt', { text: `A fresh reroll reaches the keep bar (${s.threshold}+)` }),
        el('dd', { text: `${pct(bar)} (${oneIn(expectedRerolls(DIST, s.threshold))})` }),
      );

      const table = el('table', { class: 'rr-dist' },
        el('caption', { text: 'Score of a fresh reroll' }),
        el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Points' }), el('th', { scope: 'col', text: 'Chance' }))));
      const tb = el('tbody');
      let last = 0;
      DIST.forEach((p, k) => { if (p >= 1e-6) last = k; });
      DIST.forEach((p, k) => {
        if (k > Math.max(last, s.points)) return;
        const row = el('tr', k === s.points ? { class: 'rr-you' } : {},
          el('td', { text: `${k}${k === s.points ? ' (yours)' : ''}` }), el('td', { text: pct(p) }));
        if (k >= s.threshold) row.classList.add('rr-keeprow');
        tb.append(row);
      });
      table.append(tb);

      result.replaceChildren(
        el('div', { class: `rr-verdict ${s.keep ? 'rr-keep' : 'rr-reroll'}` },
          el('div', { class: 'rr-verdict-word', text: verdict }),
          el('div', { class: 'rr-verdict-score', text: `${s.points} / ${s.threshold} points to keep` })),
        ...(done || s.keep ? [] : [el('p', { class: 'rr-missing', text: `Still to enter: ${miss.join(', ')}.` })]),
        el('h3', { text: 'Why' }), reasons,
        el('h3', { text: 'Odds on another reroll' }), odds, table,
        el('p', { class: 'rr-foot' },
          'Points are our own tier scoring: S-tier Legend or Supreme +2, A-tier +1, Vintage pack Legend +1 (plus its tier), Diamond-grade Legend or Supreme +1, Ultimate ticket Diamond trainer +1, Diamond skill trainer level III +1. Odds come from Com2uS\'s published Chance rates.'),
      );

      writeHash({ l: leg.get(), lg: legGrade.get(), s: sup.get(), sg: supGrade.get(),
        v: vinKind.get() === 'legend' ? (vin.get() ?? 'legend') : vinKind.get(), d: dst.get(), u: ust.get() });
    };

    // Restore from the URL.
    const h = readHash();
    leg.set(h.l ?? null);
    legGrade.set(h.lg ?? null);
    sup.set(h.s ?? null);
    supGrade.set(h.sg ?? null);
    if (h.v === 'vintage') vinKind.set('vintage');
    else if (h.v) { vinKind.set('legend'); vin.set(h.v === 'legend' ? null : h.v); }
    dst.set(h.d ?? null);
    ust.set(h.u ?? null);

    for (const p of [leg, sup, vin]) {
      p.input.addEventListener('input', () => { p.read(false); render(); });
      p.input.addEventListener('change', () => { p.read(true); render(); });
    }
    form.addEventListener('change', render);
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('reset', () => setTimeout(() => {
      for (const p of [leg, sup, vin]) p.set(null);
      render();
    }));
    render();
  },
};

export default tool;
