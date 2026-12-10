import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlashMessage } from '../public/flash-message.js';
import { RECORDED_SALES_WARNING } from '../public/inventory.js';
import { createApp } from '../server/index.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

function fakeClock() {
  let now = 0;
  let nextId = 0;
  const scheduled = new Map();
  return {
    schedule(callback, delay) {
      const id = ++nextId;
      scheduled.set(id, { callback, due: now + delay });
      return id;
    },
    cancel(id) { scheduled.delete(id); },
    advance(ms) {
      const target = now + ms;
      while (true) {
        const due = [...scheduled.entries()]
          .filter(([, job]) => job.due <= target)
          .sort((a, b) => a[1].due - b[1].due)[0];
        if (!due) break;
        const [id, job] = due;
        scheduled.delete(id);
        now = job.due;
        job.callback();
      }
      now = target;
    },
  };
}
function fakeMessageElement() {
  const element = { textContent: '', className: '' };
  element.classList = {
    add(name) { element.className = [element.className, name].filter(Boolean).join(' '); },
    remove(name) { element.className = element.className.split(' ').filter((part) => part !== name).join(' '); },
  };
  return element;
}

test('success notices fade and disappear after five seconds', () => {
  const clock = fakeClock();
  const element = fakeMessageElement();
  const show = createFlashMessage(element, clock);
  show('Item added.');
  clock.advance(4649);
  assert.equal(element.textContent, 'Item added.');
  assert.equal(element.className, '');
  clock.advance(1);
  assert.equal(element.className, 'is-fading');
  clock.advance(349);
  assert.equal(element.textContent, 'Item added.');
  clock.advance(1);
  assert.equal(element.textContent, '');
  assert.equal(element.className, '');
});

test('a newer success message replaces and resets the previous timer', () => {
  const clock = fakeClock();
  const element = fakeMessageElement();
  const show = createFlashMessage(element, clock);
  show('Item added.');
  clock.advance(4800);
  show('Item updated.');
  assert.equal(element.className, '');
  clock.advance(200);
  assert.equal(element.textContent, 'Item updated.');
  clock.advance(4800);
  assert.equal(element.textContent, '');
});

test('errors stay visible and cancel any pending success dismissal', () => {
  const clock = fakeClock();
  const element = fakeMessageElement();
  const show = createFlashMessage(element, clock);
  show('Transaction deleted.');
  clock.advance(2000);
  show('Could not save transaction.', true);
  clock.advance(10000);
  assert.equal(element.textContent, 'Could not save transaction.');
  assert.equal(element.className, 'error');
  show('');
  assert.equal(element.textContent, '');
  assert.equal(element.className, '');
});

test('flash-message module is available to the browser', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tallyroom-flash-'));
  const app = createApp(join(dir, 'app.db'));
  try {
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const { port } = app.server.address();
    const response = await fetch(`http://127.0.0.1:${port}/flash-message.js`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /export function createFlashMessage/);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});


test('only the recorded-sales warning has a dismiss button; other errors remain visible', () => {
  const element = fakeMessageElement();
  const buttons = [];
  element.append = (child) => { buttons.push(child); };
  const makeDismissButton = () => {
    const events = {};
    return {
      type: '',
      className: '',
      textContent: '',
      attributes: {},
      setAttribute(key, value) { this.attributes[key] = value; },
      addEventListener(event, callback) { events[event] = callback; },
      click() { events.click(); },
    };
  };
  const show = createFlashMessage(element, {
    dismissibleError: (text) => text === RECORDED_SALES_WARNING,
    makeDismissButton,
  });

  show('Could not refresh inventory.', true);
  assert.equal(element.className, 'error');
  assert.equal(buttons.length, 0);
  show(RECORDED_SALES_WARNING, true);
  assert.equal(element.textContent, RECORDED_SALES_WARNING);
  assert.equal(element.className, 'error is-dismissible');
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].type, 'button');
  assert.equal(buttons[0].attributes['aria-label'], 'Dismiss warning');
  buttons[0].click();
  assert.equal(element.textContent, '');
  assert.equal(element.className, '');

  show('Another error occurred.', true);
  assert.equal(element.textContent, 'Another error occurred.');
  assert.equal(element.className, 'error');
  assert.equal(buttons.length, 1);
});
