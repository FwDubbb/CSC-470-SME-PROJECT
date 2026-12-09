import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { createApp } from '../server/index.js';
import assert from 'node:assert/strict';
import { activeSectionForScroll, setupScrollAwareNavigation } from '../public/section-nav.js';

test('scroll position selects reports, overview, transactions and inventory', () => {
  const sections = [
    { id: 'reports-section', top: -1500 },
    { id: 'finance-section', top: 125 },
    { id: 'transactions-section', top: 700 },
    { id: 'inventory-section', top: 1550 },
  ];
  assert.equal(activeSectionForScroll(sections, 200), 'finance-section');
  assert.equal(activeSectionForScroll(sections, -2000), 'reports-section');
  assert.equal(activeSectionForScroll(sections, 800), 'transactions-section');
  assert.equal(activeSectionForScroll(sections, 1600), 'inventory-section');
  assert.equal(activeSectionForScroll(sections, 200, true), 'inventory-section');
  assert.equal(activeSectionForScroll([], 200), null);
});

test('sidebar highlights sections on manual scroll and on click', () => {
  const ids = ['reports-section', 'finance-section', 'transactions-section', 'inventory-section'];
  const tops = [0, 900, 1800, 2700];
  const events = new Map();
  const items = new Map();
  const links = ids.map((id) => {
    const classes = new Set();
    const attrs = {};
    const link = {
      classList: { toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); }, contains(name) { return classes.has(name); } },
      getAttribute: () => '#' + id,
      setAttribute(name, value) { attrs[name] = value; },
      removeAttribute(name) { delete attrs[name]; },
      addEventListener(event, handler) { events.set('click:' + id, handler); },
      attrs,
    };
    items.set(id, { getClientRects: () => [1], getBoundingClientRect: () => ({ top: tops[ids.indexOf(id)] }) });
    return link;
  });
  const doc = {
    querySelectorAll: () => links,
    getElementById: (id) => id === 'finance-view' ? { hidden: false } : items.get(id),
    documentElement: { scrollHeight: 4000 },
  };
  const win = { innerHeight: 800, scrollY: 0, addEventListener(event, handler) { events.set(event, handler); }, requestAnimationFrame(handler) { handler(); } };
  const update = setupScrollAwareNavigation(doc, win);
  update();
  assert.equal(links[0].classList.contains('active'), true);
  assert.equal(links[0].attrs['aria-current'], 'location');

  tops.splice(0, tops.length, -1000, -200, 600, 1500);
  win.scrollY = 1000;
  events.get('scroll')();
  assert.equal(links[1].classList.contains('active'), true);
  assert.equal(links[0].classList.contains('active'), false);

  events.get('click:inventory-section')();
  assert.equal(links[3].classList.contains('active'), true);
  tops.splice(0, tops.length, -3000, -2000, -1100, -250);
  win.scrollY = 3200;
  events.get('scroll')();
  assert.equal(links[3].classList.contains('active'), true);
  assert.equal(links.filter(link => link.classList.contains('active')).length, 1);
});

test('application initializes scroll-aware navigation after loading page partials', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /import \{ setupScrollAwareNavigation \} from "\.\/section-nav\.js"/);
  assert.match(app, /await Promise\.all\([\s\S]*?\);\s*const updateSectionNavigation = setupScrollAwareNavigation/);
});

test('server serves the new navigation module to browsers', async () => {
  const app = createApp(':memory:');
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${app.server.address().port}/section-nav.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/javascript/);
    assert.match(await response.text(), /setupScrollAwareNavigation/);
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    app.db.close();
  }
});
