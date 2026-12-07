// Runs the real, unmodified snake.html script in a minimal fake page, with the
// framework's keyboard bridge and this mini-app's adapter injected the same
// way the web view injects them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

import { KEYBOARD_BRIDGE_SCRIPT } from '@superapp/framework/webview/scripts';
import { SNAKE_ADAPTER_SCRIPT } from '../src/snakeAdapter.ts';

const html = readFileSync(new URL('../src/vendor/snake.html', import.meta.url), 'utf8');
const gameScript = /<script>([\s\S]*)<\/script>/.exec(html)[1];

const GRID = 16;

function loadPage() {
  const listeners = {};
  const posted = [];
  const intervals = [];
  let frame;

  const canvas = {
    width: 400,
    height: 400,
    style: {},
    getContext: () => ({ clearRect() {}, fillRect() {} }),
  };
  const document = {
    activeElement: null,
    getElementById: () => canvas,
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
    dispatchEvent: (event) => (listeners[event.type] ?? []).forEach((l) => l(event)),
  };
  document.body = { dispatchEvent: (event) => document.dispatchEvent(event) };

  class KeyboardEvent {
    constructor(type, init) {
      Object.assign(this, { type }, init);
    }
  }

  const page = {
    document,
    KeyboardEvent,
    requestAnimationFrame: (callback) => (frame = callback),
    setInterval: (callback) => intervals.push(callback),
    postMessage: (message) => posted.push(JSON.parse(message)),
  };
  page.window = page;
  vm.createContext(page);

  const run = (script) => vm.runInContext(script, page);
  run(gameScript);
  // What the game mini-app does when the web view reports it has loaded.
  run(KEYBOARD_BRIDGE_SCRIPT);
  run(SNAKE_ADAPTER_SCRIPT);

  return {
    page,
    canvas,
    posted,
    press: (key) => run(`superappKey(${JSON.stringify(key)})`),
    /** Advances the game. It moves once every 4 animation frames. */
    tick(times = 1) {
      for (let i = 0; i < times * 4; i++) frame();
    },
    /** Lets the adapter look at the score, as its timer would. */
    poll: () => intervals.forEach((callback) => callback()),
    /** Moves the apple out of the way so it is not eaten by accident. */
    hideApple() {
      page.apple.x = 0;
      page.apple.y = 0;
    },
  };
}

test('the adapter scales the canvas and reports a score of zero at the start', () => {
  const { canvas, posted } = loadPage();

  assert.equal(canvas.style.width, '100vmin');
  assert.equal(canvas.style.height, '100vmin');
  assert.deepEqual(posted, [{ type: 'score', score: 0 }]);
});

test('bridged key presses steer the snake through the game\'s own keyboard handler', () => {
  const { page, press } = loadPage();
  assert.deepEqual([page.snake.dx, page.snake.dy], [GRID, 0]);

  press('ArrowUp');
  assert.deepEqual([page.snake.dx, page.snake.dy], [0, -GRID]);

  // The game refuses to reverse onto itself; the bridge must not bypass that.
  press('ArrowDown');
  assert.deepEqual([page.snake.dx, page.snake.dy], [0, -GRID]);

  press('ArrowLeft');
  assert.deepEqual([page.snake.dx, page.snake.dy], [-GRID, 0]);
});

test('eating an apple is reported as a higher score', () => {
  const { page, posted, tick, poll } = loadPage();

  // The snake starts at x=160 moving right, so its first move lands here.
  page.apple.x = 160 + GRID;
  page.apple.y = 160;
  tick();
  poll();

  assert.deepEqual(posted.at(-1), { type: 'score', score: 1 });
});

test('running into itself is reported as game over with the final score', () => {
  const { page, posted, press, tick, poll, hideApple } = loadPage();
  hideApple();

  // Give the snake a length it can collide with: a score of 4.
  page.snake.maxCells = 8;
  poll();
  assert.deepEqual(posted.at(-1), { type: 'score', score: 4 });

  // Stretch out, then turn in a tight loop back into the body.
  tick(8);
  for (const key of ['ArrowDown', 'ArrowLeft', 'ArrowUp']) {
    press(key);
    tick();
  }
  poll();

  assert.deepEqual(posted.slice(-2), [
    { type: 'over', score: 4 },
    { type: 'score', score: 0 },
  ]);
});

test('injecting the scripts twice does not double up', () => {
  const { page, posted, poll } = loadPage();
  const before = page.superappKey;

  vm.runInContext(KEYBOARD_BRIDGE_SCRIPT, page);
  vm.runInContext(SNAKE_ADAPTER_SCRIPT, page);
  page.snake.maxCells = 5;
  poll();

  assert.equal(page.superappKey, before);
  assert.deepEqual(posted, [
    { type: 'score', score: 0 },
    { type: 'score', score: 1 },
  ]);
});
