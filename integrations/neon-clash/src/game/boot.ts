import { GameLoop } from "./engine";
import { Input } from "./input";
import { AudioSystem } from "./audio";
import { Renderer } from "./renderer";
import { COMBAT, DIFFICULTY, WORLD } from "./config";
import { ATTACKS, canAct, createFighter, resetFighter, startAttack } from "./fighter";
import { loadStats, saveStats } from "./storage";
import type { AttackId, Difficulty, FloatText, GameController, GameMode, GameState, Fighter, Particle, PlayerStats, Projectile, UiSnapshot } from "./types";

let session: NeonGame | null = null;

class NeonGame {
  readonly fighters: [Fighter, Fighter] = [createFighter(1), createFighter(2)];
  readonly particles: Particle[] = [];
  readonly texts: FloatText[] = [];
  readonly projectiles: Projectile[] = [];
  state: GameState = "title";
  mode: GameMode = "single";
  difficulty: Difficulty = "pro";
  timer: number = WORLD.ROUND_TIME;
  round = 1;
  introTime = 0;
  roundOverTime = 0;
  roundWinner: 0 | 1 | 2 = 0;
  roundReason: "ko" | "time" | "draw" = "ko";
  time = 0;
  shake = 0;
  flash = 0;
  announcement = "";
  announcementTime = 0;

  private renderer: Renderer;
  private input: Input;
  private audio = new AudioSystem();
  private loop: GameLoop;
  private stats: PlayerStats = loadStats();
  private resumeState: GameState = "playing";
  private helpReturn: GameState = "title";
  private hitStop = 0;
  private aiThink = 0;
  private aiMove = 0;
  private aiGuard = false;
  private fps = 60;
  private fpsFrames = 0;
  private fpsStamp = performance.now();
  private disposed = false;
  private randState = 0x51f15e;

  constructor(private canvas: HTMLCanvasElement, private onUi: (snapshot: UiSnapshot) => void) {
    for (let i = 0; i < WORLD.PARTICLES; i++) this.particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1, color: "#fff", kind: 0 });
    for (let i = 0; i < WORLD.TEXTS; i++) this.texts.push({ active: false, x: 0, y: 0, life: 0, text: "", color: "#fff", size: 20 });
    for (let i = 0; i < WORLD.PROJECTILES; i++) this.projectiles.push({ active: false, owner: 2, x: 0, y: 0, vx: 0, life: 0, damage: 18 });
    this.input = new Input(() => {
      if (this.state === "playing" || this.state === "intro") this.pause();
    });
    this.renderer = new Renderer(canvas);
    this.toTitle();
    this.loop = new GameLoop({ update: (dt) => this.update(dt), render: () => this.render() });
    this.loop.start();
    this.installProbe();
  }

  controller(): GameController {
    return {
      start: (mode) => this.start(mode),
      pause: () => this.pause(),
      resume: () => this.resume(),
      restart: () => this.start(this.mode),
      toTitle: () => this.toTitle(),
      openHelp: () => this.openHelp(),
      closeHelp: () => this.closeHelp(),
      setDifficulty: (value) => { this.difficulty = value; this.audio.sfx("ui"); this.emit(); },
      toggleMute: () => { this.audio.toggleMute(); this.emit(); },
      virtualKey: (code, down) => this.input.virtualKey(code, down),
    };
  }

  private snapshot(): UiSnapshot {
    const winner = this.fighters[0].wins >= 2 ? 1 : this.fighters[1].wins >= 2 ? 2 : 0;
    return {
      state: this.state,
      mode: this.mode,
      difficulty: this.difficulty,
      muted: this.audio.muted,
      round: this.round,
      p1Wins: this.fighters[0].wins,
      p2Wins: this.fighters[1].wins,
      winner,
      winnerName: winner ? this.fighters[winner - 1].name : "",
      stats: { ...this.stats },
    };
  }

  private emit(): void {
    this.onUi(this.snapshot());
  }

  private setState(next: GameState): void {
    this.state = next;
    this.input.reset();
    this.audio.setFightMusic(next === "intro" || next === "playing" || next === "roundover");
    this.emit();
  }

  start(mode: GameMode): void {
    this.mode = mode;
    this.fighters[0].wins = 0;
    this.fighters[1].wins = 0;
    // A rematch must not inherit drive meter from the previous match.
    this.fighters[0].energy = 0;
    this.fighters[1].energy = 0;
    this.round = 1;
    this.audio.sfx("ui");
    this.resetRound();
    this.setState("intro");
  }

  private resetRound(): void {
    resetFighter(this.fighters[0], this.fighters[0].energy * 0.5);
    resetFighter(this.fighters[1], this.fighters[1].energy * 0.5);
    this.timer = WORLD.ROUND_TIME;
    this.introTime = 2.05;
    this.roundOverTime = 0;
    this.roundWinner = 0;
    this.roundReason = "ko";
    this.aiThink = 0.4;
    this.aiMove = 0;
    this.aiGuard = false;
    this.hitStop = 0;
    this.announcement = "";
    this.announcementTime = 0;
    for (const p of this.projectiles) p.active = false;
    for (const p of this.particles) p.active = false;
    for (const t of this.texts) t.active = false;
  }

  pause(): void {
    if (this.state !== "playing" && this.state !== "intro" && this.state !== "roundover") return;
    this.resumeState = this.state;
    this.setState("paused");
    this.audio.sfx("ui");
  }

  resume(): void {
    if (this.state !== "paused") return;
    this.setState(this.resumeState);
    this.audio.sfx("ui");
  }

  openHelp(): void {
    if (this.state === "help") return;
    if (this.state === "playing" || this.state === "intro" || this.state === "roundover") {
      this.pause();
      this.helpReturn = "paused";
    } else {
      this.helpReturn = this.state;
    }
    this.setState("help");
    this.audio.sfx("ui");
  }

  closeHelp(): void {
    if (this.state !== "help") return;
    this.setState(this.helpReturn);
    this.audio.sfx("ui");
  }

  toTitle(): void {
    resetFighter(this.fighters[0]);
    resetFighter(this.fighters[1]);
    this.fighters[0].x = 835;
    this.fighters[1].x = 1060;
    this.fighters[0].wins = 0;
    this.fighters[1].wins = 0;
    this.timer = WORLD.ROUND_TIME;
    this.round = 1;
    this.roundWinner = 0;
    this.setState("title");
    this.audio.setFightMusic(false);
  }

  private update(dt: number): void {
    if (this.disposed) return;
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 30);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.announcementTime = Math.max(0, this.announcementTime - dt);
    this.handleGlobalKeys();
    this.audio.updateMusic(Math.min(this.fighters[0].hp, this.fighters[1].hp) < 30 ? 1 : 0.25);

    if (this.hitStop > 0 && this.state === "playing") {
      this.hitStop -= dt;
      this.updateEffects(dt * 0.15);
      // Keep presses buffered through hit-stop; fighting-game inputs must not vanish on impact frames.
      return;
    }

    switch (this.state) {
      case "intro":
        this.introTime -= dt;
        this.fighters[0].stateTime += dt;
        this.fighters[1].stateTime += dt;
        if (this.introTime <= 0) this.setState("playing");
        break;
      case "playing":
        this.updatePlaying(dt);
        break;
      case "roundover":
        this.updateFighter(this.fighters[0], this.fighters[1], dt);
        this.updateFighter(this.fighters[1], this.fighters[0], dt);
        this.updateEffects(dt);
        this.roundOverTime -= dt;
        if (this.roundOverTime <= 0) this.advanceAfterRound();
        break;
      case "title":
      case "gameover":
        this.fighters[0].stateTime += dt;
        this.fighters[1].stateTime += dt;
        this.updateEffects(dt);
        break;
      default:
        break;
    }
    this.input.endStep();
  }

  private handleGlobalKeys(): void {
    if (this.input.consume("KeyM")) { this.audio.toggleMute(); this.emit(); }
    if (this.state === "help") {
      if (this.input.consume("Escape", "Enter", "Space")) this.closeHelp();
      return;
    }
    if (this.input.consume("Escape", "KeyP")) {
      if (this.state === "paused") this.resume();
      else this.pause();
    }
    if (this.input.consume("Space", "Enter")) {
      if (this.state === "title") this.start("single");
      else if (this.state === "gameover") this.start(this.mode);
      else if (this.state === "paused") this.resume();
    }
  }

  private updatePlaying(dt: number): void {
    const [a, b] = this.fighters;
    this.timer = Math.max(0, this.timer - dt);
    this.handleHuman(a, b);
    if (this.mode === "versus") this.handleHuman(b, a);
    else this.updateAI(b, a, dt);
    this.updateFighter(a, b, dt);
    this.updateFighter(b, a, dt);
    this.updateProjectiles(dt);
    this.separateFighters();
    this.updateEffects(dt);
    if (this.timer <= 0 && this.state === "playing") {
      const winner = a.hp === b.hp ? 0 : a.hp > b.hp ? 1 : 2;
      this.endRound(winner, winner === 0 ? "draw" : "time");
    }
  }

  private handleHuman(f: Fighter, opponent: Fighter): void {
    const p1 = f.id === 1;
    const left = this.input.down(p1 ? "KeyA" : "ArrowLeft");
    const right = this.input.down(p1 ? "KeyD" : "ArrowRight");
    const jump = this.input.consume(p1 ? "KeyW" : "ArrowUp");
    const guard = this.input.down(p1 ? "KeyS" : "ArrowDown");
    const light = this.input.consume(p1 ? "KeyJ" : "Digit1", ...(p1 ? [] : ["Numpad1"]));
    const heavy = this.input.consume(p1 ? "KeyK" : "Digit2", ...(p1 ? [] : ["Numpad2"]));
    const special = this.input.consume(p1 ? "KeyL" : "Digit3", ...(p1 ? [] : ["Numpad3"]));
    const throwKey = this.input.consume(p1 ? "KeyU" : "Digit0", ...(p1 ? [] : ["Numpad0"]));

    if (f.state === "attack" && light && f.attack === "light" && f.attackChain < 2 && f.attackTime > 0.04) {
      f.queuedAttack = "light";
      return;
    }
    if (!canAct(f) || f.hitStun > 0 || f.blockStun > 0) return;

    if (special) { this.tryAttack(f, "special", true); return; }
    if (throwKey) { this.tryAttack(f, "throw", true); return; }
    if (heavy) { this.tryAttack(f, "heavy", true); return; }
    if (light) { this.tryAttack(f, "light", true); return; }

    if (jump && f.onGround) {
      f.vy = -WORLD.JUMP_SPEED;
      f.onGround = false;
      f.state = "jump";
      f.blocking = false;
      this.audio.sfx("jump");
      this.spawnDust(f.x, WORLD.FLOOR, f.color);
    }

    if (guard && f.onGround) {
      f.blocking = true;
      f.state = "block";
      f.vx = 0;
      return;
    }
    f.blocking = false;
    const direction = (right ? 1 : 0) - (left ? 1 : 0);
    if (direction !== 0) {
      f.vx = direction * WORLD.MOVE_SPEED * (f.onGround ? 1 : 0.78);
      if (f.onGround) {
        f.state = "walk";
        f.walkCycle += 0.19;
      }
    } else if (f.onGround) {
      // Keep horizontal momentum while airborne; only a grounded fighter can stop instantly.
      f.vx = 0;
      f.state = "idle";
    }
    if (f.state !== "ko") f.face = opponent.x >= f.x ? 1 : -1;
  }

  private tryAttack(f: Fighter, id: AttackId, human: boolean): boolean {
    if (!canAct(f) || f.hitStun > 0 || f.blockStun > 0) return false;
    if (id === "special" && f.energy < COMBAT.SPECIAL_COST) {
      if (human) {
        this.announcement = `${f.name}：能量不足，需要 50%`;
        this.announcementTime = 0.9;
        this.audio.sfx("ui");
      }
      return false;
    }
    startAttack(f, id, id === "light" ? 0 : 0);
    this.audio.sfx(id === "special" ? "special" : id === "throw" ? "swing" : "swing");
    if (id === "special") {
      this.flash = 0.28;
      this.shake = 5;
      this.spawnText(f.x, f.y - 196, f.id === 1 ? "雷霆突" : "裂空焰", f.light, 27);
    }
    return true;
  }

  private updateAI(f: Fighter, opponent: Fighter, dt: number): void {
    if (!canAct(f) || f.hitStun > 0 || f.blockStun > 0) return;
    const cfg = DIFFICULTY[this.difficulty];
    this.aiThink -= dt;
    const dx = opponent.x - f.x;
    const distance = Math.abs(dx);
    if (this.aiThink <= 0) {
      this.aiThink = cfg.reaction * (0.75 + this.random() * 0.55);
      this.aiGuard = false;
      this.aiMove = 0;
      const threat = opponent.state === "attack" && opponent.attack !== null && opponent.attackTime < ATTACKS[opponent.attack].startup + 0.05;
      if (threat && distance < 155 && this.random() < cfg.guard) {
        this.aiGuard = true;
      } else if (distance > 270) {
        if (f.energy >= 50 && this.random() < 0.42) this.tryAttack(f, "special", false);
        else this.aiMove = Math.sign(dx);
      } else if (distance > 112) {
        const roll = this.random();
        if (f.energy >= 50 && roll < 0.20) this.tryAttack(f, "special", false);
        else if (roll < cfg.aggression) this.aiMove = Math.sign(dx);
        else if (roll < cfg.aggression + 0.14 && f.onGround) {
          f.vy = -WORLD.JUMP_SPEED;
          f.onGround = false;
          f.state = "jump";
          f.vx = Math.sign(dx) * WORLD.MOVE_SPEED * 0.8;
          this.audio.sfx("jump");
        } else if (roll > 0.91) this.aiMove = -Math.sign(dx);
      } else {
        const roll = this.random();
        if (opponent.blocking && roll < 0.52) this.tryAttack(f, "throw", false);
        else if (roll < 0.48 + cfg.aggression * 0.15) this.tryAttack(f, "light", false);
        else if (roll < 0.76) this.tryAttack(f, "heavy", false);
        else if (roll < 0.88) this.aiGuard = true;
        else this.aiMove = -Math.sign(dx);
      }
    }

    if (!canAct(f) || f.state === "attack") return;
    f.face = opponent.x >= f.x ? 1 : -1;
    if (this.aiGuard && f.onGround) {
      f.blocking = true;
      f.state = "block";
      f.vx = 0;
      return;
    }
    f.blocking = false;
    if (this.aiMove !== 0) {
      f.vx = this.aiMove * WORLD.MOVE_SPEED * (f.onGround ? 0.88 : 0.72);
      if (f.onGround) { f.state = "walk"; f.walkCycle += 0.18; }
    } else if (f.onGround) {
      f.vx = 0;
      f.state = "idle";
    }
  }

  private updateFighter(f: Fighter, opponent: Fighter, dt: number): void {
    f.stateTime += dt;
    f.flash = Math.max(0, f.flash - dt);
    f.specialGlow = Math.max(0, f.specialGlow - dt);
    f.blockStun = Math.max(0, f.blockStun - dt);
    f.comboTimer = Math.max(0, f.comboTimer - dt);
    if (f.comboTimer <= 0) f.combo = 0;
    if (f.displayHp > f.hp) f.displayHp = Math.max(f.hp, f.displayHp - dt * 20);

    if (f.state === "hit") {
      f.hitStun -= dt;
      f.vx *= 0.94;
      if (f.hitStun <= 0 && f.hp > 0) { f.state = f.onGround ? "idle" : "jump"; f.attack = null; }
    } else if (f.state === "ko") {
      f.vx *= 0.96;
    } else if (f.state === "attack" && f.attack) {
      this.updateAttack(f, opponent, dt);
    }

    if (!f.onGround || f.y < WORLD.FLOOR) {
      f.vy += WORLD.GRAVITY * dt;
      f.onGround = false;
    }
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    if (f.y >= WORLD.FLOOR) {
      const landed = !f.onGround;
      f.y = WORLD.FLOOR;
      f.vy = 0;
      f.onGround = true;
      if (landed) {
        this.spawnDust(f.x, WORLD.FLOOR, f.color);
        if (f.state === "jump") f.state = "idle";
      }
    }
    f.x = Math.max(WORLD.LEFT, Math.min(WORLD.RIGHT, f.x));
  }

  private updateAttack(f: Fighter, opponent: Fighter, dt: number): void {
    const id = f.attack!;
    const spec = ATTACKS[id];
    f.attackTime += dt;
    const active = f.attackTime >= spec.startup && f.attackTime <= spec.startup + spec.active;

    if (id === "special" && f.id === 1) {
      if (active) {
        f.vx = f.face * 640;
        if (!f.attackSpawned) {
          f.attackSpawned = true;
          this.spawnImpact(f.x + f.face * 42, f.y - 100, f.color, 12, 170);
        }
      } else f.vx *= 0.82;
    } else if (id === "special" && f.id === 2) {
      f.vx = 0;
      if (active && !f.attackSpawned) {
        f.attackSpawned = true;
        this.spawnProjectile(f);
      }
    }

    if (active && !f.attackConnected && (id !== "special" || f.id === 1)) {
      const forward = (opponent.x - f.x) * f.face;
      const vertical = Math.abs(opponent.y - f.y);
      const canThrow = id !== "throw" || opponent.onGround;
      if (forward > -12 && forward < spec.range + f.attackChain * 5 && vertical < 125 && canThrow && opponent.state !== "ko") {
        f.attackConnected = true;
        this.applyHit(f, opponent, id);
      }
    }

    if (f.attackTime >= spec.total) {
      if (f.queuedAttack === "light" && id === "light" && f.attackChain < 2) {
        startAttack(f, "light", f.attackChain + 1);
        this.audio.sfx("swing");
      } else {
        f.state = f.onGround ? "idle" : "jump";
        f.attack = null;
        f.queuedAttack = null;
        f.vx = 0;
      }
    }
  }

  private spawnProjectile(f: Fighter): void {
    for (const p of this.projectiles) {
      if (p.active) continue;
      p.active = true;
      p.owner = f.id;
      p.x = f.x + f.face * 66;
      p.y = f.y - 105;
      p.vx = f.face * 525;
      p.life = 2.2;
      p.damage = 18;
      this.spawnImpact(p.x, p.y, f.color, 10, 150);
      return;
    }
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.x += p.vx * dt;
      p.life -= dt;
      if (p.life <= 0 || p.x < 0 || p.x > WORLD.WIDTH) { p.active = false; continue; }
      const target = this.fighters[p.owner === 1 ? 1 : 0];
      const owner = this.fighters[p.owner - 1];
      if (target.state !== "ko" && Math.abs(target.x - p.x) < 42 && Math.abs((target.y - 100) - p.y) < 74) {
        p.active = false;
        this.applyHit(owner, target, "special", p.damage);
      }
    }
  }

  private applyHit(attacker: Fighter, target: Fighter, id: AttackId, damageOverride?: number): void {
    const spec = ATTACKS[id];
    const facingAttack = (attacker.x - target.x) * target.face > 0;
    const guarded = target.blocking && target.onGround && facingAttack && id !== "throw";
    const continued = attacker.comboTimer > 0;
    const combo = continued ? attacker.combo + 1 : 1;
    const scaling = Math.max(0.56, 1 - (combo - 1) * 0.11);
    const baseDamage = damageOverride ?? spec.damage;
    const damage = guarded ? Math.max(1, Math.round(baseDamage * 0.16)) : Math.max(1, Math.round(baseDamage * scaling));
    target.hp = Math.max(0, target.hp - damage);
    target.flash = guarded ? 0.06 : 0.16;
    target.attack = null;
    target.queuedAttack = null;
    target.specialGlow = 0;
    const hitX = target.x - target.face * 18;
    const hitY = target.y - (id === "heavy" ? 86 : 112);

    if (guarded) {
      target.state = "block";
      target.blockStun = id === "special" ? 0.28 : 0.13;
      target.vx = attacker.face * spec.knockback * 0.22;
      target.energy = Math.min(100, target.energy + 5);
      attacker.energy = Math.min(100, attacker.energy + 3);
      attacker.combo = 0;
      attacker.comboTimer = 0;
      this.audio.sfx("block");
      this.spawnText(hitX, hitY - 28, "GUARD", "#9edff5", 17);
      this.spawnImpact(hitX, hitY, "#8edcf2", id === "special" ? 16 : 7, 130);
      this.hitStop = 0.025;
      this.shake = Math.max(this.shake, 3);
    } else {
      attacker.combo = combo;
      attacker.comboTimer = 0.82;
      if (this.mode === "single" && attacker.id === 1 && combo > this.stats.bestCombo) {
        this.stats.bestCombo = combo;
        saveStats(this.stats);
      }
      target.blocking = false;
      target.state = target.hp <= 0 ? "ko" : "hit";
      target.stateTime = 0;
      target.hitStun = target.hp <= 0 ? 2 : spec.hitstun;
      target.vx = attacker.face * spec.knockback;
      if (id === "heavy" || id === "special" || id === "throw" || target.hp <= 0) {
        target.vy = id === "throw" ? -310 : -225;
        target.onGround = false;
      }
      attacker.energy = Math.min(100, attacker.energy + spec.gain);
      target.energy = Math.min(100, target.energy + damage * 0.7);
      this.audio.sfx(id === "special" || id === "heavy" ? "heavy" : id === "throw" ? "throw" : "hit");
      this.spawnImpact(hitX, hitY, attacker.color, id === "special" ? 24 : id === "heavy" ? 16 : 10, id === "special" ? 360 : 240);
      this.spawnText(hitX, hitY - 25, String(damage), guarded ? "#9edff5" : attacker.light, id === "special" ? 31 : 21);
      this.hitStop = id === "special" ? 0.105 : id === "heavy" || id === "throw" ? 0.072 : 0.042;
      this.shake = Math.max(this.shake, id === "special" ? 16 : id === "heavy" || id === "throw" ? 9 : 4);
      this.flash = id === "special" ? 0.24 : this.flash;
    }

    if (target.hp <= 0) {
      this.audio.sfx("ko");
      this.flash = 0.85;
      this.shake = 20;
      this.endRound(attacker.id, "ko");
    }
  }

  private separateFighters(): void {
    const [a, b] = this.fighters;
    if (a.state === "ko" || b.state === "ko") return;
    const distance = Math.abs(a.x - b.x);
    if (distance >= COMBAT.MIN_SEPARATION || Math.abs(a.y - b.y) > 90) return;
    const push = (COMBAT.MIN_SEPARATION - distance) * 0.5;
    const direction = a.x <= b.x ? 1 : -1;
    a.x = Math.max(WORLD.LEFT, Math.min(WORLD.RIGHT, a.x - push * direction));
    b.x = Math.max(WORLD.LEFT, Math.min(WORLD.RIGHT, b.x + push * direction));
  }

  private endRound(winner: 0 | 1 | 2, reason: "ko" | "time" | "draw"): void {
    if (this.state !== "playing") return;
    this.roundWinner = winner;
    this.roundReason = reason;
    this.roundOverTime = 2.65;
    if (winner > 0) this.fighters[winner - 1].wins++;
    for (const p of this.projectiles) p.active = false;
    this.setState("roundover");
  }

  private advanceAfterRound(): void {
    const winner = this.fighters[0].wins >= 2 ? 1 : this.fighters[1].wins >= 2 ? 2 : 0;
    if (winner > 0) {
      if (this.mode === "single") {
        if (winner === 1) this.stats.wins++; else this.stats.losses++;
        saveStats(this.stats);
      }
      this.setState("gameover");
      this.audio.sfx(this.mode === "versus" || winner === 1 ? "win" : "lose");
      return;
    }
    this.round++;
    this.resetRound();
    this.setState("intro");
  }

  private spawnImpact(x: number, y: number, color: string, count: number, power: number): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      const angle = this.random() * Math.PI * 2;
      const speed = power * (0.35 + this.random() * 0.65);
      p.active = true;
      p.x = x; p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.maxLife = p.life = 0.18 + this.random() * 0.28;
      p.size = 2 + this.random() * 4;
      p.color = spawned % 3 === 0 ? "#fff2c2" : color;
      p.kind = spawned % 5 === 0 ? 2 : spawned % 2 === 0 ? 1 : 0;
      if (++spawned >= count) break;
    }
  }

  private spawnDust(x: number, y: number, color: string): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.x = x + (this.random() - 0.5) * 36;
      p.y = y - 4;
      p.vx = (this.random() - 0.5) * 85;
      p.vy = -25 - this.random() * 55;
      p.maxLife = p.life = 0.3 + this.random() * 0.2;
      p.size = 5 + this.random() * 6;
      p.color = color;
      p.kind = 1;
      if (++spawned >= 7) break;
    }
  }

  private spawnText(x: number, y: number, text: string, color: string, size: number): void {
    for (const t of this.texts) {
      if (t.active) continue;
      t.active = true;
      t.x = x; t.y = y; t.life = 0.8;
      t.text = text; t.color = color; t.size = size;
      return;
    }
  }

  private updateEffects(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 380 * dt;
      p.vx *= 0.97;
    }
    for (const t of this.texts) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) t.active = false;
    }
  }

  private render(): void {
    this.renderer.render(this);
    this.fpsFrames++;
    const now = performance.now();
    const elapsed = now - this.fpsStamp;
    if (elapsed >= 1000) {
      this.fps = Math.round(this.fpsFrames * 1000 / elapsed);
      this.fpsFrames = 0;
      this.fpsStamp = now;
    }
    window.__GAME_READY__ = true;
  }

  private installProbe(): void {
    window.__gameProbe = () => ({
      x: this.fighters[0].x,
      y: this.fighters[0].y,
      z: 0,
      state: this.state,
      hp1: this.fighters[0].hp,
      hp2: this.fighters[1].hp,
      energy1: this.fighters[0].energy,
      energy2: this.fighters[1].energy,
      x2: this.fighters[1].x,
      combo1: this.fighters[0].combo,
      attack1: this.fighters[0].attack,
      chain1: this.fighters[0].attackChain,
      state1: this.fighters[0].state,
      state2: this.fighters[1].state,
      fps: this.fps,
      entities: 2 + this.particles.filter((p) => p.active).length + this.projectiles.filter((p) => p.active).length,
    });
    if (new URLSearchParams(location.search).has("verify")) {
      window.__neonTest = {
        winRound: (player) => {
          if (this.state !== "playing") return;
          const target = this.fighters[player === 1 ? 1 : 0];
          target.hp = 0;
          target.state = "ko";
          target.stateTime = 0;
          target.vy = -240;
          target.onGround = false;
          this.endRound(player, "ko");
        },
        setEnergy: (player, value) => { this.fighters[player - 1].energy = Math.max(0, Math.min(100, value)); },
        snapshot: () => this.snapshot(),
      };
    }
  }

  private random(): number {
    this.randState |= 0;
    this.randState = (this.randState + 0x6d2b79f5) | 0;
    let t = Math.imul(this.randState ^ (this.randState >>> 15), 1 | this.randState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    delete window.__gameProbe;
    delete window.__neonTest;
    window.__GAME_READY__ = false;
  }
}

export function startGame(canvas: HTMLCanvasElement, onUi: (snapshot: UiSnapshot) => void = () => {}): GameController {
  stopGame();
  session = new NeonGame(canvas, onUi);
  return session.controller();
}

export function stopGame(): void {
  session?.dispose();
  session = null;
}
