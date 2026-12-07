// Runs the real dodge.html script in a minimal fake page, driven through the
// framework's keyboard bridge the same way the web view drives it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

import { KEYBOARD_BRIDGE_SCRIPT } from '@superapp/framework/webview/scripts';

const html = readFileSync(new URL('../src/game/dodge.html', import.meta.url), 'utf8');
const gameScript = /<script>([\s\S]*)<\/script>/.exec(html)[1];

function loadPage() {
  const listeners = {};
  const posted = [];
  let frame;
  let time = 0;

  const document = {
    activeElement: null,
    getElementById: () => ({
      getContext: () => ({ clearRect() {}, fillRect() {} }),
    }),
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
    dispatchEvent: (event) => (listeners[event.type] ?? []).forEach((l) => l(event)),
  };
  document.body = { dispatchEvent: (event) => document.dispatchEvent(event) };

  const page = {
    document,
    KeyboardEvent: class {
      constructor(type, init) {
        Object.assign(this, { type }, init);
      }
    },
    requestAnimationFrame: (callback) => (frame = callback),
    postMessage: (message) => posted.push(JSON.parse(message)),
  };
  page.window = page;
  vm.createContext(page);

  const run = (script) => vm.runInContext(script, page);
  run(gameScript);
  run(KEYBOARD_BRIDGE_SCRIPT);

  return {
    page,
    posted,
    key: (key, phase) => run(`superappKey(${JSON.stringify(key)}, ${JSON.stringify(phase)})`),
    /** Advances the game by whole steps. */
    step(times = 1) {
      for (let i = 0; i < times; i++) frame((time += 16));
    },
    /** Calls the frame callback without enough time passing for a step. */
    earlyFrame: () => frame(time + 1),
  };
}

test('the game reports a score of zero when it starts', () => {
  const { posted } = loadPage();

  assert.deepEqual(posted, [{ type: 'score', score: 0 }]);
});

test('holding a bridged key moves the player until it is released', () => {
  const { page, key, step } = loadPage();
  const start = page.player.x;

  key('ArrowRight', 'down');
  step(3);
  const moved = page.player.x;
  assert.equal(moved, start + 3 * page.PLAYER_SPEED);

  key('ArrowRight', 'up');
  step(3);
  assert.equal(page.player.x, moved);

  key('ArrowLeft', 'down');
  step(100);
  assert.equal(page.player.x, 0, 'the player stops at the left wall');
});

test('a block that gets past the player scores a point', () => {
  const { page, posted, step } = loadPage();
  step(); // first step, no block yet

  // A block far to the side, about to leave the bottom of the screen.
  page.player.x = 0;
  page.blocks.push({ x: 300, y: page.SIZE - 1 });
  step();

  assert.equal(page.score, 1);
  assert.deepEqual(posted.at(-1), { type: 'score', score: 1 });
});

test('a block hitting the player ends the game with the final score', () => {
  const { page, posted, step } = loadPage();
  step();
  page.score = 5;

  // A block directly above the player, one step from touching it.
  page.blocks.push({ x: page.player.x, y: page.PLAYER_Y - page.BLOCK });
  step();

  assert.deepEqual(posted.slice(-2), [
    { type: 'over', score: 5 },
    { type: 'score', score: 0 },
  ]);
  assert.equal(page.blocks.length, 0);
});

test('the game does not speed up on screens that refresh faster', () => {
  const { page, key, step, earlyFrame } = loadPage();
  step();
  key('ArrowRight', 'down');
  const before = page.player.x;

  earlyFrame();
  earlyFrame();

  assert.equal(page.player.x, before);
});
