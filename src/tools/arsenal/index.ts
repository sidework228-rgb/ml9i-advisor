import type { Tool } from '../types';
import data from '../../data/arsenals.json';
import './arsenal.css';

type Version = 'Legend' | 'Supreme';
type Grade = 'S' | 'A' | 'B';

interface Pitch {
  type: string;
  grade: Grade;
}

interface Row {
  version: Version;
  card: string; // as shown in game: "C.Kershaw '16" or "C.Kershaw"
  player: string; // "C.Kershaw", shared key between versions
  surname: string;
  pitches: Pitch[];
  count: number;
  /** Pitch count of the other version of the same player, if it exists */
  otherCount?: number;
}

type SortKey = 'card' | 'version' | 'count' | 'grade';

const PITCH_NAMES: Record<string, string> = data.pitch_types;
const GRADE_RANK: Record<string, number> = { S: 3, A: 2, B: 1 };

function playerKey(card: string): string {
  return card.replace(/\s+'\d+$/, '').trim();
}

function buildRows(): Row[] {
  const rows: Row[] = [];
  for (const [version, list] of [
    ['Legend', data.legend],
    ['Supreme', data.supreme],
  ] as const) {
    for (const p of list) {
      const player = playerKey(p.card);
      rows.push({
        version,
        card: p.card,
        player,
        surname: player.replace(/^.*\./, ''),
        pitches: p.pitches as Pitch[],
        count: p.pitch_count,
      });
    }
  }
  for (const r of rows) {
    const other = rows.find((o) => o.player === r.player && o.version !== r.version);
    if (other) r.otherCount = other.count;
  }
  return rows;
}

/** Sum of grade ranks: a rough "quality" tie-breaker (S=3, A=2, B=1). */
function gradeScore(r: Row): number {
  return r.pitches.reduce((s, p) => s + (GRADE_RANK[p.grade] ?? 0), 0);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}

function countNote(n: number): string {
  if (n === 5) return 'Top tier for Pitching Coordinator';
  if (n === 2) return 'Top tier for Craftsmanship';
  if (n === 4) return 'Still very good for Pitching Coordinator';
  return 'Weaker for both Pitching Coordinator and Craftsmanship';
}

function pitchChip(p: Pitch): HTMLElement {
  const name = PITCH_NAMES[p.type] ?? p.type;
  const chip = el('span', { className: 'ars-pitch', title: `${name} (${p.type}), grade ${p.grade}` });
  chip.append(
    el('span', { className: 'ars-pitch-name' }, name),
    el('span', { className: `ars-grade ars-grade-${p.grade}`, ariaLabel: `grade ${p.grade}` }, p.grade),
  );
  return chip;
}

function segmented<T extends string>(
  label: string,
  options: { value: T; text: string }[],
  initial: T,
  onChange: (v: T) => void,
): HTMLElement {
  const group = el('div', { className: 'ars-seg', role: 'group' });
  group.setAttribute('aria-label', label);
  const buttons = options.map((o) => {
    const b = el('button', { type: 'button', className: 'ars-seg-btn' }, o.text);
    b.setAttribute('aria-pressed', String(o.value === initial));
    b.addEventListener('click', () => {
      for (const x of buttons) x.setAttribute('aria-pressed', String(x === b));
      onChange(o.value);
    });
    return b;
  });
  group.append(...buttons);
  return el('div', { className: 'ars-field' }, el('span', { className: 'ars-label' }, label), group);
}

function mount(root: HTMLElement): void {
  const rows = buildRows();
  const state = {
    q: '',
    version: 'all' as 'all' | Version,
    count: 'all' as 'all' | '2' | '3' | '4' | '5',
    pitch: '',
    sort: 'count' as SortKey,
    dir: -1 as 1 | -1,
  };

  // --- Why count matters + capture info
  const info = el('div', { className: 'ars-info' });
  info.append(
    el(
      'p',
      {},
      el('strong', {}, 'Why pitch count matters: '),
      'the Pitching Coordinator skill rewards pitchers with many pitches (5 is the top tier, 4 is still very good), and Craftsmanship rewards pitchers with few (2 is the top tier). 3–4 pitches are weaker for both. ',
      'Legend and Supreme versions of the same player can differ, e.g. Kershaw has 3 pitches as a Legend and 5 as a Supreme.',
    ),
    el(
      'p',
      { className: 'muted' },
      `Grades S > A > B as shown in game; how much a grade matters for these skills is not known. Starting pitchers only. Read from the in-game Player Info screens on ${data.captured}, game version ${data.game_version}.`,
    ),
  );

  // --- Controls
  const search = el('input', {
    type: 'search',
    className: 'ars-search',
    placeholder: 'Search player, e.g. Kershaw',
    autocomplete: 'off',
  });
  search.setAttribute('aria-label', 'Search player');
  search.addEventListener('input', () => {
    state.q = search.value;
    render();
  });

  const pitchSelect = el('select', { className: 'ars-select' });
  pitchSelect.setAttribute('aria-label', 'Has pitch');
  pitchSelect.append(el('option', { value: '' }, 'Any pitch'));
  const usedTypes = new Set(rows.flatMap((r) => r.pitches.map((p) => p.type)));
  for (const [abbr, name] of Object.entries(PITCH_NAMES)) {
    if (usedTypes.has(abbr)) pitchSelect.append(el('option', { value: abbr }, name));
  }
  pitchSelect.addEventListener('change', () => {
    state.pitch = pitchSelect.value;
    render();
  });

  const sortSelect = el('select', { className: 'ars-select' });
  sortSelect.setAttribute('aria-label', 'Sort by');
  const sortOptions: [string, string][] = [
    ['count:-1', 'Most pitches'],
    ['count:1', 'Fewest pitches'],
    ['card:1', 'Name A–Z'],
    ['card:-1', 'Name Z–A'],
    ['grade:-1', 'Best grades'],
    ['version:1', 'Version'],
  ];
  for (const [v, t] of sortOptions) sortSelect.append(el('option', { value: v }, t));
  sortSelect.addEventListener('change', () => {
    const [k, d] = sortSelect.value.split(':');
    state.sort = k as SortKey;
    state.dir = Number(d) as 1 | -1;
    render();
  });

  const controls = el(
    'div',
    { className: 'ars-controls' },
    el('div', { className: 'ars-field ars-field-search' }, search),
    segmented(
      'Version',
      [
        { value: 'all', text: 'All' },
        { value: 'Legend', text: 'Legend' },
        { value: 'Supreme', text: 'Supreme' },
      ],
      'all',
      (v) => {
        state.version = v;
        render();
      },
    ),
    segmented(
      'Pitches',
      [
        { value: 'all', text: 'All' },
        { value: '5', text: '5' },
        { value: '4', text: '4' },
        { value: '3', text: '3' },
        { value: '2', text: '2' },
      ],
      'all',
      (v) => {
        state.count = v;
        render();
      },
    ),
    el('div', { className: 'ars-field ars-field-select' }, el('span', { className: 'ars-label' }, 'Has pitch'), pitchSelect),
    el('div', { className: 'ars-field ars-field-select ars-field-sort' }, el('span', { className: 'ars-label' }, 'Sort'), sortSelect),
  );

  // --- Table
  const status = el('p', { className: 'ars-status muted' });
  status.setAttribute('aria-live', 'polite');
  const table = el('table', { className: 'ars-table' });
  const thead = el('thead');
  const headRow = el('tr');
  const headers: { key: SortKey | null; text: string; className?: string }[] = [
    { key: 'card', text: 'Player' },
    { key: 'version', text: 'Version' },
    { key: 'count', text: 'Pitches', className: 'num' },
    { key: 'grade', text: 'Arsenal (grade)' },
  ];
  const ths = headers.map((h) => {
    const th = el('th', { scope: 'col', className: h.className ?? '' });
    if (h.key) {
      const key = h.key;
      const b = el('button', { type: 'button', className: 'ars-sort' }, h.text);
      b.addEventListener('click', () => {
        if (state.sort === key) state.dir = (state.dir * -1) as 1 | -1;
        else {
          state.sort = key;
          state.dir = key === 'count' || key === 'grade' ? -1 : 1;
        }
        const match = `${state.sort}:${state.dir}`;
        sortSelect.value = sortOptions.some(([v]) => v === match) ? match : sortSelect.value;
        render();
      });
      th.append(b);
      th.dataset.key = key;
    } else th.textContent = h.text;
    return th;
  });
  headRow.append(...ths);
  thead.append(headRow);
  const tbody = el('tbody');
  table.append(thead, tbody);

  const legend = el(
    'p',
    { className: 'ars-abbr muted' },
    'Abbreviations used in game: ' +
      Object.entries(PITCH_NAMES)
        .map(([a, n]) => `${a} ${n.toLowerCase()}`)
        .join(', ') +
      '.',
  );

  root.append(info, controls, status, el('div', { className: 'ars-table-wrap' }, table), legend);

  function compare(a: Row, b: Row): number {
    const byName = a.surname.localeCompare(b.surname) || a.card.localeCompare(b.card);
    const byVersion = a.version.localeCompare(b.version);
    let primary = 0;
    switch (state.sort) {
      case 'card':
        primary = byName || byVersion;
        break;
      case 'version':
        primary = byVersion;
        break;
      case 'count':
        primary = a.count - b.count;
        break;
      case 'grade':
        primary = gradeScore(a) - gradeScore(b) || a.count - b.count;
        break;
    }
    return primary * state.dir || byName || byVersion;
  }

  function render(): void {
    const q = state.q.trim().toLowerCase().replace(/[.']/g, ' ');
    const terms = q.split(/\s+/).filter(Boolean);
    const list = rows
      .filter((r) => state.version === 'all' || r.version === state.version)
      .filter((r) => state.count === 'all' || r.count === Number(state.count))
      .filter((r) => !state.pitch || r.pitches.some((p) => p.type === state.pitch))
      .filter((r) => {
        if (!terms.length) return true;
        const hay = `${r.card} ${r.version}`.toLowerCase().replace(/[.']/g, ' ');
        return terms.every((t) => hay.includes(t));
      })
      .sort(compare);

    for (const th of ths) {
      if (th.dataset.key === state.sort) th.setAttribute('aria-sort', state.dir === 1 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    }

    status.textContent = `${list.length} of ${rows.length} pitchers`;
    tbody.replaceChildren(
      ...list.map((r) => {
        const tr = el('tr', { className: `ars-row ars-${r.version.toLowerCase()}` });
        const nameCell = el('td', { className: 'ars-name' }, el('span', { className: 'ars-card' }, r.card));
        if (r.otherCount !== undefined && r.otherCount !== r.count) {
          const other = r.version === 'Legend' ? 'Supreme' : 'Legend';
          nameCell.append(
            el('span', { className: 'ars-diff' }, `${other} version: ${r.otherCount} pitches`),
          );
        }
        const countCell = el('td', { className: 'num ars-count' });
        countCell.append(
          el('span', { className: `ars-count-badge ars-count-${r.count}`, title: countNote(r.count) }, String(r.count)),
          el('span', { className: 'ars-count-label' }, ' pitches'),
        );
        if (r.count === 5 || r.count === 2) {
          countCell.append(
            el('span', { className: 'ars-skill' }, r.count === 5 ? 'Pitching Coordinator' : 'Craftsmanship'),
          );
        }
        tr.append(
          nameCell,
          el('td', { className: 'ars-version' }, el('span', { className: `ars-tag ars-tag-${r.version.toLowerCase()}` }, r.version)),
          countCell,
          el('td', { className: 'ars-pitches' }, ...r.pitches.map(pitchChip)),
        );
        return tr;
      }),
    );
    if (!list.length) {
      const td = el('td', { colSpan: 4, className: 'ars-empty' }, 'No pitchers match these filters.');
      tbody.append(el('tr', {}, td));
    }
  }

  render();
}

const tool: Tool = {
  id: 'arsenal',
  label: 'Pitch arsenals',
  title: 'Pitch arsenals',
  intro: 'Every Legend and Supreme starting pitcher with their pitches and grades. Filter by version or pitch count.',
  mount,
};

export default tool;
