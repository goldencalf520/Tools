import { COMBAT, WORLD } from "./config";
import type { AttackId, AttackSpec, Fighter } from "./types";

export const ATTACKS: Record<AttackId, AttackSpec> = {
  light: { startup: 0.075, active: 0.095, total: 0.29, damage: 5, range: 78, knockback: 65, hitstun: 0.20, gain: 9 },
  heavy: { startup: 0.19, active: 0.12, total: 0.48, damage: 11, range: 102, knockback: 265, hitstun: 0.34, gain: 13 },
  special: { startup: 0.25, active: 0.24, total: 0.68, damage: 19, range: 142, knockback: 390, hitstun: 0.48, gain: 0 },
  throw: { startup: 0.105, active: 0.075, total: 0.43, damage: 13, range: 55, knockback: 330, hitstun: 0.48, gain: 12 },
};

export function createFighter(id: 1 | 2): Fighter {
  const cyan = id === 1;
  return {
    id,
    name: cyan ? "岚" : "烬",
    epithet: cyan ? "疾雷拳士" : "赤焰武者",
    color: cyan ? "#29e6d0" : "#ff4c62",
    light: cyan ? "#a4fff1" : "#ffc0b6",
    dark: cyan ? "#107c83" : "#8f203e",
    x: cyan ? 400 : 880,
    y: WORLD.FLOOR,
    vx: 0,
    vy: 0,
    face: cyan ? 1 : -1,
    hp: 100,
    displayHp: 100,
    energy: 0,
    state: "idle",
    stateTime: 0,
    attack: null,
    attackTime: 0,
    attackChain: 0,
    attackConnected: false,
    attackSpawned: false,
    queuedAttack: null,
    hitStun: 0,
    blockStun: 0,
    blocking: false,
    onGround: true,
    combo: 0,
    comboTimer: 0,
    wins: 0,
    flash: 0,
    specialGlow: 0,
    walkCycle: 0,
  };
}

export function resetFighter(f: Fighter, carryEnergy = 0): void {
  f.x = f.id === 1 ? 400 : 880;
  f.y = WORLD.FLOOR;
  f.vx = 0;
  f.vy = 0;
  f.face = f.id === 1 ? 1 : -1;
  f.hp = 100;
  f.displayHp = 100;
  f.energy = Math.max(0, Math.min(50, carryEnergy));
  f.state = "idle";
  f.stateTime = 0;
  f.attack = null;
  f.attackTime = 0;
  f.attackChain = 0;
  f.attackConnected = false;
  f.attackSpawned = false;
  f.queuedAttack = null;
  f.hitStun = 0;
  f.blockStun = 0;
  f.blocking = false;
  f.onGround = true;
  f.combo = 0;
  f.comboTimer = 0;
  f.flash = 0;
  f.specialGlow = 0;
}

export function canAct(f: Fighter): boolean {
  return f.state !== "hit" && f.state !== "ko" && f.state !== "attack";
}

export function startAttack(f: Fighter, id: AttackId, chain = 0): void {
  f.state = "attack";
  f.stateTime = 0;
  f.attack = id;
  f.attackTime = 0;
  f.attackChain = chain;
  f.attackConnected = false;
  f.attackSpawned = false;
  f.queuedAttack = null;
  f.blocking = false;
  if (f.onGround) f.vx = 0;
  if (id === "special") {
    f.energy = Math.max(0, f.energy - COMBAT.SPECIAL_COST);
    f.specialGlow = 0.7;
  }
}
