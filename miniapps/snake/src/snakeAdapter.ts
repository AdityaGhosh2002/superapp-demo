/** What the adapter posts out of the page. */
export type SnakeMessage =
  | { type: 'score'; score: number }
  | { type: 'over'; score: number };

/**
 * Run in the snake page once it has loaded. The game itself is unmodified and
 * has no score, so this adds one from outside: the score is how much the snake
 * has grown, and the snake shrinking back means the game ended.
 *
 * It reads the page's global `snake` object and posts `SnakeMessage`s as JSON.
 * It also scales the fixed 400x400 canvas to fit the web view.
 */
export const SNAKE_ADAPTER_SCRIPT = `(function () {
  if (window.__superappSnake) return;
  window.__superappSnake = true;

  var canvas = document.getElementById('game');
  canvas.style.width = '100vmin';
  canvas.style.height = '100vmin';
  canvas.style.boxSizing = 'border-box';

  var START_LENGTH = 4;
  var last = 0;
  function post(message) {
    window.postMessage(JSON.stringify(message));
  }

  post({ type: 'score', score: 0 });
  setInterval(function () {
    var score = snake.maxCells - START_LENGTH;
    if (score === last) return;
    if (score < last) post({ type: 'over', score: last });
    last = score;
    post({ type: 'score', score: score });
  }, 100);
})();`;
