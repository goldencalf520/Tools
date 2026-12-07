export type GameState = "title" | "intro" | "playing" | "paused" | "roundover" | "gameover" | "help";
export type GameMode = "single" | "versus";
export type Difficulty = "rookie" | "pro" | "master";
export type AttackId = "light" | "heavy" | "special" | "throw";
export type FighterState = "idle" | "walk" | "jump" | "attack" | "hit" | "block" | "ko";

export interface Fighter {
  id: 1 | 2;
  name: string;
  epithet: string;
  color: string;
  light: string;
  dark: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  hp: number;
  displayHp: number;
  energy: number;
  state: FighterState;
  stateTime: number;
  attack: AttackId | null;
  attackTime: number;
  attackChain: number;
  attackConnected: boolean;
  attackSpawned: boolean;
  queuedAttack: AttackId | null;
  hitStun: number;
  blockStun: number;
  blocking: boolean;
  onGround: boolean;
  combo: number;
  comboTimer: number;
  wins: number;
  flash: number;
  specialGlow: number;
  walkCycle: number;
}

export interface AttackSpec {
  startup: number;
  active: number;
  total: number;
  damage: number;
  range: number;
  knockback: number;
  hitstun: number;
  gain: number;
}

export interface Projectile {
  active: boolean;
  owner: 1 | 2;
  x: number;
  y: number;
  vx: number;
  life: number;
  damage: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 0 | 1 | 2;
}

export interface FloatText {
  active: boolean;
  x: number;
  y: number;
  life: number;
  text: string;
  color: string;
  size: number;
}

export interface PlayerStats {
  version: 1;
  wins: number;
  losses: number;
  bestCombo: number;
}

export interface UiSnapshot {
  state: GameState;
  mode: GameMode;
  difficulty: Difficulty;
  muted: boolean;
  round: number;
  p1Wins: number;
  p2Wins: number;
  winner: 0 | 1 | 2;
  winnerName: string;
  stats: PlayerStats;
}

export interface GameController {
  start: (mode: GameMode) => void;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  toTitle: () => void;
  openHelp: () => void;
  closeHelp: () => void;
  setDifficulty: (difficulty: Difficulty) => void;
  toggleMute: () => void;
  virtualKey: (code: string, down: boolean) => void;
}

export interface RenderModel {
  state: GameState;
  mode: GameMode;
  fighters: [Fighter, Fighter];
  projectiles: Projectile[];
  particles: Particle[];
  texts: FloatText[];
  timer: number;
  round: number;
  introTime: number;
  roundOverTime: number;
  roundWinner: 0 | 1 | 2;
  roundReason: "ko" | "time" | "draw";
  time: number;
  shake: number;
  flash: number;
  announcement: string;
  announcementTime: number;
}

declare global {
  interface Window {
    __GAME_READY__?: boolean;
    __gameProbe?: () => {
      x: number;
      y: number;
      z: number;
      state: GameState;
      hp1: number;
      hp2: number;
      energy1: number;
      energy2: number;
      x2: number;
      combo1: number;
      attack1: AttackId | null;
      chain1: number;
      state1: FighterState;
      state2: FighterState;
      fps: number;
      entities: number;
    };
    __neonTest?: {
      winRound: (player: 1 | 2) => void;
      setEnergy: (player: 1 | 2, value: number) => void;
      snapshot: () => UiSnapshot;
    };
  }
}
