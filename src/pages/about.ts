import { SITE_NAME, UNOFFICIAL_NOTICE } from '../config';
import { createKofiButton } from '../components/kofi';

const GUIDE_URL =
  'https://docs.google.com/document/d/1Ao8Q24tPjFneAhGsLoJTJP3ZgZgP1Nbt4xbcbLmHq5A';

const R = 'https://www.reddit.com/r/MLB_9Innings/comments';

/** Community posts we learned from. Linked, never copied. */
const REDDIT_THREADS: { title: string; url: string; note?: string }[] = [
  { title: '2026 first half Power Ranking Tournament: batters', url: `${R}/1titojc/`, note: 'u/Jhettski44' },
  { title: '2026 first half Power Ranking Tournament: starting pitchers', url: `${R}/1tivytm/`, note: 'u/Jhettski44' },
  { title: '2026 first half Power Ranking Tournament: relief pitchers', url: `${R}/1tixjgj/`, note: 'u/Jhettski44' },
  { title: '5-Tool: different charts out there', url: `${R}/1b5h15d/5tool_different_charts_out_there/`, note: 'chart by u/Jhettski44' },
  { title: 'Is there a chart for Pitching Coordinator?', url: `${R}/1m5n20o/is_there_a_chart_for_pitching_coordinator/` },
  { title: 'Mr. Perfect threshold', url: `${R}/1k8br45/mr_perfect_threshold/` },
  { title: 'What are the suggested gold skills (CON/EYE)?', url: `${R}/1vcofpt/what_are_the_suggested_gold_skills_and_normal/` },
  { title: 'Which card to focus on', url: `${R}/1oja3zu/which_card_to_focus_on/` },
  { title: 'Master League mileage', url: `${R}/1tjw03h/master_league_mileage/` },
  { title: 'Stats of the rewards with 50,000 boxes in ML 2038', url: `${R}/1uzuvjs/stats_of_the_rewards_with_50000_boxes_in_ml_2038/` },
  { title: 'GST and team values', url: `${R}/1rzqs8l/gst_and_team_values/` },
  { title: 'Help, mentor time', url: `${R}/1wfvoa3/help_mentor_timeeeeee/` },
];

function link(url: string, text: string): string {
  return `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
}

export function mountAbout(root: HTMLElement): void {
  root.innerHTML = `
    <section class="prose">
      <h2>About</h2>
      <p>${SITE_NAME} is a free, fan-made helper for MLB 9 Innings players: pack odds and expected value,
      a keep-or-reroll checker, and a pitch-arsenal lookup for Legend and Supreme starting pitchers.</p>
      <p><strong>${UNOFFICIAL_NOTICE}</strong> MLB 9 Innings is a game by Com2uS. Player names are used
      only to identify cards; this site uses no logos, team marks or card art.</p>

      <h2>Where the numbers come from</h2>
      <ul>
        <li><strong>Pack odds</strong> come from Com2uS's published in-game <em>Chance</em> document
        (the Chance button in the game's shop). We re-check it when Com2uS updates it.</li>
        <li><strong>Tier scores</strong> for keep-or-reroll are our own judgement.</li>
        <li><strong>Pitch arsenals</strong> were read by us from the game's player info screens.</li>
      </ul>

      <h2>Credits</h2>
      <p>Much of what we know comes from the community. Please read the originals:</p>
      <ul>
        <li>${link(GUIDE_URL, 'MLB 9 Innings Comprehensive Guide')} (community Google Doc)</li>
      </ul>
      <p>Charts and analysis on ${link('https://www.reddit.com/r/MLB_9Innings/', 'r/MLB_9Innings')}:</p>
      <ul class="credits-list">
        ${REDDIT_THREADS.map((t) => `<li>${link(t.url, t.title)}${t.note ? ` <span class="muted">(${t.note})</span>` : ''}</li>`).join('')}
      </ul>

      <h2>Support</h2>
      <p>The site is free. If it helps you, a small tip keeps it running.</p>
      <p class="kofi-slot"></p>
    </section>`;
  root.querySelector('.kofi-slot')!.append(createKofiButton());
}
