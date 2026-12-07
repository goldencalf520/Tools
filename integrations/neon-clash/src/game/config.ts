export const WORLD = {
  WIDTH: 1280,
  HEIGHT: 720,
  FLOOR: 566,
  LEFT: 76,
  RIGHT: 1204,
  GRAVITY: 1780,
  MOVE_SPEED: 292,
  JUMP_SPEED: 690,
  ROUND_TIME: 60,
  MAX_ENERGY: 100,
  PARTICLES: 220,
  TEXTS: 18,
  PROJECTILES: 8,
} as const;

export const COMBAT = {
  LIGHT: "light",
  HEAVY: "heavy",
  SPECIAL: "special",
  THROW: "throw",
  SPECIAL_COST: 50,
  MIN_SEPARATION: 54,
} as const;

export const DIFFICULTY = {
  rookie: { label: "新秀", reaction: 0.34, aggression: 0.46, guard: 0.14 },
  pro: { label: "高手", reaction: 0.19, aggression: 0.64, guard: 0.32 },
  master: { label: "宗师", reaction: 0.105, aggression: 0.79, guard: 0.50 },
} as const;

export const COLORS = {
  ink: "#070b13",
  paper: "#edf8f7",
  cyan: "#29e6d0",
  cyanLight: "#a4fff1",
  red: "#ff4c62",
  redLight: "#ffc0b6",
  gold: "#ffc857",
} as const;
