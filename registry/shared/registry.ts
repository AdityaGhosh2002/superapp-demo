import type { RegistryEntry } from 'lynx-superapp/registry';

/**
 * The demo's mini-apps. Each port matches that mini-app's lynx.config.ts.
 *
 * Tags decide where a mini-app shows up:
 *   home  the shell puts its widget on the home screen, in this order
 *   game  the dashboard lists it, and the arcade page can run it
 *
 * preload: true fetches the bundle as soon as the app has the list, so the
 * arcade page and its games work offline without having been opened. The
 * home widgets need no flag: they load on every launch.
 *
 * owner: the team that answers for the mini-app. scripts/check-guardrails.mjs
 * checks each owner asks only for the permissions it is allowed.
 *
 * None of them imports another. They meet only through the host:
 *   controller --input:key event--> the running game
 *   the running game --game:score state, game:over event--> highscore, dashboard
 *   dashboard, promo --open("arcade", { game })--> arcade
 *   arcade --embeds--> highscore, the chosen game, controller
 *   highscore --writes the `plays` table in the shared database--> leaderboard reads it
 */
export const MINIAPPS: RegistryEntry[] = [
  {
    id: 'dashboard',
    owner: 'team-platform',
    name: 'Stats',
    description: 'The game library on the home screen; opens into full stats.',
    version: '0.1.0',
    color: '#3b6fd9',
    modes: ['embedded', 'route'],
    permissions: ['catalog', 'events', 'storage'],
    tags: ['home'],
    port: 3109,
  },
  {
    id: 'leaderboard',
    owner: 'team-platform',
    name: 'Leaderboard',
    description: 'Top scores across every game, queried from the shared database.',
    version: '0.1.0',
    color: '#c9a227',
    modes: ['embedded', 'route'],
    permissions: ['catalog', 'sql'],
    tags: ['home'],
    port: 3111,
  },
  {
    id: 'promo',
    owner: 'team-growth',
    name: 'Promo',
    description: 'A third-party banner the shell does not trust with anything.',
    version: '0.1.0',
    color: '#d9a85b',
    modes: ['embedded'],
    // No permissions: it can navigate, and nothing else.
    permissions: [],
    tags: ['home'],
    port: 3110,
  },
  {
    id: 'arcade',
    owner: 'team-games',
    name: 'Arcade',
    description: 'The page a game is played on, assembled from other mini-apps.',
    version: '0.1.0',
    color: '#2f3640',
    modes: ['route'],
    permissions: ['catalog', 'embed'],
    preload: true,
    port: 3108,
  },
  {
    id: 'snake',
    owner: 'team-games',
    name: 'Snake',
    description: 'An open-source HTML5 game, run unmodified.',
    version: '0.1.0',
    color: '#2f9e6b',
    modes: ['embedded'],
    permissions: ['events', 'state'],
    tags: ['game'],
    meta: { controls: 'dpad' },
    preload: true,
    port: 3104,
  },
  {
    id: 'dodge',
    owner: 'team-games',
    name: 'Dodge',
    description: 'Slide left and right to avoid the falling blocks.',
    version: '0.1.0',
    color: '#e25c5c',
    modes: ['embedded'],
    permissions: ['events', 'state'],
    tags: ['game'],
    meta: { controls: 'horizontal' },
    preload: true,
    port: 3107,
  },
  {
    id: 'controller',
    owner: 'team-games',
    name: 'Controller',
    description: 'An on-screen arrow pad that stands in for a keyboard.',
    version: '0.1.0',
    color: '#d9892b',
    modes: ['embedded'],
    permissions: ['events'],
    preload: true,
    port: 3105,
  },
  {
    id: 'highscore',
    owner: 'team-platform',
    name: 'Scores',
    description: 'Live and best score for a game; opens into the score history.',
    version: '0.1.0',
    color: '#7a5cd6',
    modes: ['embedded', 'route'],
    permissions: ['catalog', 'events', 'sql', 'state', 'storage', 'toast'],
    preload: true,
    port: 3106,
  },
];
