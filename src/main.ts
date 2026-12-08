import './styles.css';
import { SITE_NAME } from './config';
import { createAdSlot } from './components/adSlot';
import { createKofiButton } from './components/kofi';
import { createNotice } from './components/notice';
import { mountAbout } from './pages/about';
import type { Tool } from './tools/types';
import odds from './tools/odds';
import reroll from './tools/reroll';
import arsenal from './tools/arsenal';

const TOOLS: Tool[] = [odds, reroll, arsenal];
const ABOUT_ID = 'about';

const $ = <T extends Element>(sel: string) => document.querySelector<T>(sel)!;

function buildShell(): void {
  $('#site-name').textContent = SITE_NAME;
  $('#notice-top').replaceWith(createNotice());
  $('#ad').replaceWith(createAdSlot());
  $('#kofi-header').replaceWith(createKofiButton());
  $('#kofi-footer').replaceWith(createKofiButton());

  const nav = $('#tool-nav');
  for (const t of TOOLS) {
    const a = document.createElement('a');
    a.href = `#/${t.id}`;
    a.dataset.route = t.id;
    a.textContent = t.label;
    nav.append(a);
  }
}

let cleanup: (() => void) | void;

function route(): void {
  const id = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || TOOLS[0].id;
  const tool = TOOLS.find((t) => t.id === id);
  const view = $<HTMLElement>('#view');

  if (cleanup) cleanup();
  cleanup = undefined;
  view.replaceChildren();

  if (tool) {
    const header = document.createElement('header');
    header.className = 'tool-header';
    header.innerHTML = '<h1></h1><p class="intro"></p>';
    header.querySelector('h1')!.textContent = tool.title;
    header.querySelector('.intro')!.textContent = tool.intro;
    const body = document.createElement('div');
    body.className = 'tool-body';
    body.id = `tool-${tool.id}`;
    view.append(header, body);
    cleanup = tool.mount(body);
    document.title = `${tool.title} · ${SITE_NAME}`;
  } else if (id === ABOUT_ID) {
    mountAbout(view);
    document.title = `About & credits · ${SITE_NAME}`;
  } else {
    location.replace(`#/${TOOLS[0].id}`);
    return;
  }

  for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-route]')) {
    if (a.dataset.route === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

buildShell();
window.addEventListener('hashchange', route);
route();
