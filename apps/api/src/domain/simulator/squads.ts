import type { Team } from './types.js';

/**
 * Fictional players: the simulator invents performances, so it must not put numbers next to real people's names.
 * Batting order top to bottom; the last five bowl.
 */
export const DEMO_TEAMS: readonly [Team, Team] = [
  {
    name: 'India',
    players: [
      'A. Kulkarni',
      'R. Menon',
      'S. Bhatia',
      'V. Rathore',
      'K. Iyengar',
      'H. Sandhu',
      'D. Chauhan',
      'P. Nair',
      'M. Qureshi',
      'J. Bora',
      'T. Reddy',
    ],
  },
  {
    name: 'Australia',
    players: [
      'L. Hartley',
      'C. Whitmore',
      'B. Kendall',
      'J. Ashworth',
      'N. Pryce',
      'T. Gallagher',
      'O. Brennan',
      'S. Fairbairn',
      'M. Lockyer',
      'D. Haddon',
      'R. Quayle',
    ],
  },
];
