import { COLORS, WORLD } from "./config";
import { ATTACKS } from "./fighter";
import type { Fighter, RenderModel } from "./types";

const TAU = Math.PI * 2;

function seeded(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function path(ctx: CanvasRenderingContext2D, points: number[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private background: HTMLCanvasElement;
  private observer: ResizeObserver;
  private cssW = 0;
  private cssH = 0;
  private dpr = 0;
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private rain: Float32Array;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    this.ctx = ctx;
    this.background = this.makeBackground();
    this.rain = new Float32Array(72 * 4);
    const rand = seeded(90210);
    for (let i = 0; i < 72; i++) {
      this.rain[i * 4] = rand() * WORLD.WIDTH;
      this.rain[i * 4 + 1] = rand() * WORLD.HEIGHT;
      this.rain[i * 4 + 2] = 160 + rand() * 250;
      this.rain[i * 4 + 3] = 7 + rand() * 14;
    }
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.cssW && h === this.cssH && dpr === this.dpr) return;
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.scale = Math.min(w / WORLD.WIDTH, h / WORLD.HEIGHT);
    this.ox = (w - WORLD.WIDTH * this.scale) / 2;
    this.oy = (h - WORLD.HEIGHT * this.scale) / 2;
    if (h > w * 1.25) this.oy = Math.max(72, this.oy - 86);
  }

  render(m: RenderModel): void {
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = COLORS.ink;
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const sx = Math.sin(m.time * 103) * m.shake;
    const sy = Math.cos(m.time * 87) * m.shake * 0.55;
    c.setTransform(this.dpr * this.scale, 0, 0, this.dpr * this.scale, this.dpr * (this.ox + sx * this.scale), this.dpr * (this.oy + sy * this.scale));
    c.drawImage(this.background, 0, 0);
    this.drawAtmosphere(m.time);
    this.drawStageLight(m);

    for (const p of m.projectiles) if (p.active) this.drawProjectile(p.x, p.y, p.vx > 0 ? 1 : -1, m.time);
    for (const f of m.fighters) {
      if (f.state === "attack" && f.attack === "special" && f.id === 1) {
        c.globalAlpha = 0.13;
        this.drawFighter(f, m.time, -58);
        this.drawFighter(f, m.time, -30);
        c.globalAlpha = 0.22;
        this.drawFighter(f, m.time, -14);
        c.globalAlpha = 1;
      }
      this.drawFighter(f, m.time, 0);
    }
    this.drawParticles(m);
    if (m.state !== "title") this.drawHud(m);
    this.drawTexts(m);
    this.drawStateOverlay(m);
    if (m.flash > 0) {
      c.globalAlpha = Math.min(0.45, m.flash * 0.5);
      c.fillStyle = m.roundWinner === 2 ? COLORS.red : COLORS.cyanLight;
      c.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);
      c.globalAlpha = 1;
    }
  }

  private makeBackground(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = WORLD.WIDTH;
    canvas.height = WORLD.HEIGHT;
    const c = canvas.getContext("2d")!;
    const sky = c.createLinearGradient(0, 0, 0, WORLD.FLOOR);
    sky.addColorStop(0, "#060a16");
    sky.addColorStop(0.55, "#111b32");
    sky.addColorStop(1, "#293047");
    c.fillStyle = sky;
    c.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);

    const moon = c.createRadialGradient(1010, 150, 8, 1010, 150, 110);
    moon.addColorStop(0, "rgba(194,239,235,.34)");
    moon.addColorStop(0.35, "rgba(118,184,197,.12)");
    moon.addColorStop(1, "rgba(75,108,152,0)");
    c.fillStyle = moon;
    c.fillRect(890, 30, 240, 240);
    c.fillStyle = "#a9c8cf";
    c.globalAlpha = 0.65;
    c.beginPath(); c.arc(1010, 150, 42, 0, TAU); c.fill();
    c.globalAlpha = 1;

    const rand = seeded(1478);
    for (let layer = 0; layer < 3; layer++) {
      const base = 456 + layer * 37;
      let x = -30;
      while (x < WORLD.WIDTH + 30) {
        const w = 52 + rand() * 90;
        const h = 90 + rand() * (150 - layer * 22);
        c.fillStyle = layer === 0 ? "#10182a" : layer === 1 ? "#111a29" : "#101823";
        c.fillRect(x, base - h, w, h);
        c.fillStyle = layer === 0 ? "rgba(75,139,160,.17)" : "rgba(80,169,167,.24)";
        for (let wy = base - h + 16; wy < base - 10; wy += 18) {
          for (let wx = x + 10; wx < x + w - 8; wx += 17) {
            if (rand() > 0.6) c.fillRect(wx, wy, 5, 7);
          }
        }
        if (rand() > 0.65) {
          c.strokeStyle = "#263448";
          c.lineWidth = 3;
          c.beginPath(); c.moveTo(x + w * 0.65, base - h); c.lineTo(x + w * 0.65, base - h - 28); c.stroke();
        }
        x += w + 8 + rand() * 16;
      }
    }

    c.fillStyle = "#121824";
    c.fillRect(0, 456, WORLD.WIDTH, 18);
    c.fillStyle = "#283243";
    c.fillRect(0, 458, WORLD.WIDTH, 3);
    for (let x = 0; x < WORLD.WIDTH; x += 110) {
      c.fillStyle = "#10151f";
      c.fillRect(x, 474, 12, 94);
    }

    // Neon district sign: original worldbuilding, no external game assets.
    c.save();
    c.transform(1, 0, -0.08, 1, 0, 0);
    c.fillStyle = "#0a1321";
    c.fillRect(114, 194, 252, 94);
    c.strokeStyle = "#225464";
    c.lineWidth = 2;
    c.strokeRect(114, 194, 252, 94);
    c.shadowColor = COLORS.cyan;
    c.shadowBlur = 15;
    c.fillStyle = "#5debdc";
    c.font = "700 25px sans-serif";
    c.fillText("南 湾 区", 143, 235);
    c.shadowBlur = 0;
    c.fillStyle = "#4c7e8b";
    c.font = "12px monospace";
    c.fillText("SOUTH DISTRICT // 09", 144, 263);
    c.restore();

    const floor = c.createLinearGradient(0, WORLD.FLOOR - 10, 0, WORLD.HEIGHT);
    floor.addColorStop(0, "#252d39");
    floor.addColorStop(0.08, "#161d28");
    floor.addColorStop(1, "#090e17");
    c.fillStyle = floor;
    c.fillRect(0, WORLD.FLOOR - 8, WORLD.WIDTH, WORLD.HEIGHT - WORLD.FLOOR + 8);
    c.fillStyle = "#596572";
    c.fillRect(0, WORLD.FLOOR - 8, WORLD.WIDTH, 3);
    c.strokeStyle = "rgba(90,115,135,.16)";
    c.lineWidth = 1;
    for (let x = -400; x < 1700; x += 110) {
      c.beginPath(); c.moveTo(640 + (x - 640) * 0.35, WORLD.FLOOR); c.lineTo(x, WORLD.HEIGHT); c.stroke();
    }
    for (let y = WORLD.FLOOR + 30; y < WORLD.HEIGHT; y += 37) {
      c.beginPath(); c.moveTo(0, y); c.lineTo(WORLD.WIDTH, y); c.stroke();
    }
    c.fillStyle = "rgba(41,230,208,.12)";
    c.fillRect(0, WORLD.FLOOR - 5, 340, 3);
    c.fillStyle = "rgba(255,76,98,.12)";
    c.fillRect(940, WORLD.FLOOR - 5, 340, 3);
    return canvas;
  }

  private drawAtmosphere(time: number): void {
    const c = this.ctx;
    c.strokeStyle = "rgba(139,192,211,.17)";
    c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < 72; i++) {
      const x = (this.rain[i * 4] - time * 32 + 1400) % 1400 - 60;
      const y = (this.rain[i * 4 + 1] + time * this.rain[i * 4 + 2]) % 650;
      const len = this.rain[i * 4 + 3];
      c.moveTo(x, y); c.lineTo(x - 4, y + len);
    }
    c.stroke();
    const trainX = ((time * 72) % 1760) - 240;
    c.fillStyle = "#1c2b39";
    c.fillRect(trainX, 425, 220, 28);
    c.fillStyle = "rgba(128,224,213,.38)";
    for (let i = 0; i < 6; i++) c.fillRect(trainX + 12 + i * 34, 432, 23, 8);
    c.fillStyle = "rgba(255,200,87,.45)";
    c.fillRect(trainX + 213, 438, 5, 5);
  }

  private drawStageLight(m: RenderModel): void {
    const c = this.ctx;
    c.save();
    c.globalCompositeOperation = "screen";
    const pulse = 0.5 + Math.sin(m.time * 2.2) * 0.08;
    let g = c.createLinearGradient(0, 300, 430, 580);
    g.addColorStop(0, `rgba(22,197,196,${0.035 * pulse})`);
    g.addColorStop(1, "rgba(22,197,196,0)");
    c.fillStyle = g;
    path(c, [0, 260, 70, 260, 510, 580, 0, 580]); c.fill();
    g = c.createLinearGradient(1280, 300, 850, 580);
    g.addColorStop(0, `rgba(255,55,90,${0.035 * pulse})`);
    g.addColorStop(1, "rgba(255,55,90,0)");
    c.fillStyle = g;
    path(c, [1280, 260, 1210, 260, 770, 580, 1280, 580]); c.fill();
    c.restore();
  }

  private drawFighter(f: Fighter, time: number, trailOffset: number): void {
    const c = this.ctx;
    const altitude = Math.max(0, WORLD.FLOOR - f.y);
    c.save();
    c.globalAlpha *= Math.max(0.12, 0.3 - altitude / 900);
    c.fillStyle = "#02050a";
    c.beginPath();
    c.ellipse(f.x, WORLD.FLOOR + 3, Math.max(20, 47 - altitude * 0.05), 10, 0, 0, TAU);
    c.fill();
    c.restore();

    c.save();
    c.translate(f.x + trailOffset * -f.face, f.y);
    c.scale(f.face, 1);
    if (f.state === "ko") c.rotate(-Math.min(1.32, f.stateTime * 2.4));
    const attack = f.attack ? ATTACKS[f.attack] : null;
    const progress = attack ? Math.min(1, f.attackTime / attack.total) : 0;
    const reach = attack ? (progress < 0.34 ? progress / 0.34 : Math.max(0, 1 - (progress - 0.34) / 0.66)) : 0;
    const walk = Math.sin(f.walkCycle);
    const bob = f.state === "idle" ? Math.sin(time * 4 + f.id) * 2 : 0;
    let crouch = f.blocking ? 12 : 0;
    let lean = f.state === "hit" ? -13 : 0;
    let hipY = -65 + crouch + bob;
    let shoulderX = lean;
    let shoulderY = -124 + crouch + bob;
    let headX = lean * 1.25;
    let headY = -158 + crouch + bob;
    let backFootX = -25;
    let frontFootX = 28;
    let backKneeX = -18;
    let frontKneeX = 17;
    let frontKneeY = -34;
    let frontHandX = 36;
    let frontHandY = -106 + crouch;
    let frontElbowX = 23;
    let frontElbowY = -105 + crouch;
    let backHandX = 12;
    let backHandY = -139 + crouch;

    if (f.state === "walk") {
      backFootX += walk * 22;
      frontFootX -= walk * 22;
      backKneeX += walk * 10;
      frontKneeX -= walk * 10;
      shoulderY += Math.abs(walk) * 2;
    }
    if (!f.onGround) {
      backFootX = -34; frontFootX = 29;
      backKneeX = -44; frontKneeX = 43;
      frontKneeY = -54;
      hipY -= 4;
    }
    if (f.state === "attack" && f.attack === "light") {
      frontElbowX = 34 + reach * 22;
      frontElbowY = -115 + f.attackChain * 10;
      frontHandX = 45 + reach * (60 + f.attackChain * 7);
      frontHandY = -112 + f.attackChain * 12;
      shoulderX = reach * 8;
      headX = reach * 5;
    } else if (f.state === "attack" && f.attack === "heavy") {
      frontKneeX = 28 + reach * 35;
      frontKneeY = -57 - reach * 22;
      frontFootX = 38 + reach * 75;
      shoulderX = -reach * 13;
      frontHandX = 7; backHandX = -25;
      lean = -reach * 9;
    } else if (f.state === "attack" && f.attack === "special") {
      frontElbowX = 38; frontHandX = 62 + reach * 34;
      frontHandY = -113; backHandX = 49 + reach * 27; backHandY = -103;
      shoulderX = 13 * reach;
      frontFootX = 39; backFootX = -39;
    } else if (f.state === "attack" && f.attack === "throw") {
      frontElbowX = 39; frontHandX = 55 + reach * 28; frontHandY = -123;
      backHandX = 43 + reach * 26; backHandY = -102;
      crouch = 5;
    }
    if (f.state === "hit") {
      frontHandX = 20; frontHandY = -145;
      backHandX = -27; backHandY = -109;
      backFootX = -39;
    }

    if (f.specialGlow > 0 || (f.energy >= 50 && f.state !== "ko")) {
      c.save();
      c.globalAlpha = f.specialGlow > 0 ? Math.min(0.6, f.specialGlow) : 0.10 + Math.sin(time * 8) * 0.04;
      c.strokeStyle = f.color;
      c.lineWidth = 3;
      c.shadowColor = f.color;
      c.shadowBlur = 24;
      c.beginPath(); c.ellipse(0, -80, 48 + Math.sin(time * 7) * 3, 94, 0, 0, TAU); c.stroke();
      c.restore();
    }

    // Rear limbs, torso, lead limbs: a compact illustrated silhouette with four value tones.
    this.limb(-9, hipY, backKneeX, -36 + crouch, backFootX, 0, f.dark, 15);
    this.limb(shoulderX - 9, shoulderY + 5, -22 + lean, -103 + crouch, backHandX, backHandY, f.dark, 13);
    c.fillStyle = "#071019";
    path(c, [shoulderX - 25, shoulderY - 4, shoulderX + 23, shoulderY - 5, 22 + lean * 0.3, hipY + 4, -20 + lean * 0.3, hipY + 4]); c.fill();
    c.fillStyle = f.color;
    path(c, [shoulderX - 20, shoulderY, shoulderX + 18, shoulderY - 1, 15 + lean * 0.3, hipY, -15 + lean * 0.3, hipY]); c.fill();
    c.fillStyle = f.light;
    path(c, [shoulderX - 17, shoulderY + 4, shoulderX - 5, shoulderY + 2, -4 + lean * 0.3, hipY - 3, -13 + lean * 0.3, hipY - 3]); c.fill();
    c.fillStyle = f.dark;
    path(c, [shoulderX + 7, shoulderY, shoulderX + 18, shoulderY, 15 + lean * 0.3, hipY, 4 + lean * 0.3, hipY]); c.fill();
    c.fillStyle = "#101722";
    c.fillRect(-20 + lean * 0.3, hipY - 4, 40, 10);
    c.fillStyle = COLORS.gold;
    c.fillRect(-3 + lean * 0.3, hipY - 3, 8, 7);

    const footY = f.onGround ? 0 : 8;
    this.limb(9, hipY, frontKneeX, frontKneeY + crouch, frontFootX, footY - (f.attack === "heavy" ? reach * 75 : 0), f.color, 16);
    this.limb(shoulderX + 13, shoulderY + 4, frontElbowX, frontElbowY, frontHandX, frontHandY, f.color, 14);

    // Head, hair and a small rim light keep faces readable at gameplay scale.
    c.fillStyle = "#09111b";
    c.beginPath(); c.arc(headX, headY, 23, 0, TAU); c.fill();
    c.fillStyle = f.id === 1 ? "#d9a67f" : "#b97c65";
    c.beginPath(); c.arc(headX + 2, headY + 2, 17, 0, TAU); c.fill();
    c.fillStyle = f.id === 1 ? "#102b39" : "#321725";
    path(c, [headX - 22, headY - 5, headX - 13, headY - 24, headX + 5, headY - 20, headX + 18, headY - 27, headX + 16, headY - 7, headX + 6, headY - 13, headX - 6, headY - 8]); c.fill();
    c.strokeStyle = f.light;
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(headX + 12, headY - 7); c.lineTo(headX + 18, headY + 5); c.stroke();
    c.fillStyle = "#10151b";
    c.fillRect(headX + 9, headY, 6, 2);

    if (f.flash > 0) {
      c.globalCompositeOperation = "screen";
      c.globalAlpha = Math.min(0.7, f.flash * 5);
      c.fillStyle = "#ffffff";
      c.beginPath(); c.ellipse(0, -88, 39, 93, 0, 0, TAU); c.fill();
    }
    c.restore();
  }

  private limb(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, color: string, width: number): void {
    const c = this.ctx;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = "#060d15";
    c.lineWidth = width + 8;
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineTo(x3, y3); c.stroke();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineTo(x3, y3); c.stroke();
    c.fillStyle = "#0a111b";
    c.beginPath(); c.arc(x3, y3, width * 0.65, 0, TAU); c.fill();
    c.fillStyle = color;
    c.beginPath(); c.arc(x3, y3, width * 0.43, 0, TAU); c.fill();
  }

  private drawProjectile(x: number, y: number, face: number, time: number): void {
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    c.globalCompositeOperation = "screen";
    c.globalAlpha = 0.18;
    c.fillStyle = COLORS.red;
    c.beginPath(); c.ellipse(-face * 35, 0, 64, 26, 0, 0, TAU); c.fill();
    c.globalAlpha = 0.9;
    c.shadowColor = COLORS.red;
    c.shadowBlur = 26;
    c.fillStyle = COLORS.red;
    c.beginPath(); c.arc(0, 0, 21 + Math.sin(time * 23) * 3, 0, TAU); c.fill();
    c.fillStyle = "#ffe0a8";
    c.beginPath(); c.arc(5 * face, -3, 10, 0, TAU); c.fill();
    c.strokeStyle = COLORS.redLight;
    c.lineWidth = 3;
    c.beginPath(); c.arc(0, 0, 31, time * 6, time * 6 + Math.PI * 1.35); c.stroke();
    c.restore();
  }

  private drawParticles(m: RenderModel): void {
    const c = this.ctx;
    c.save();
    c.globalCompositeOperation = "screen";
    for (const p of m.particles) {
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      c.globalAlpha = alpha;
      c.strokeStyle = p.color;
      c.fillStyle = p.color;
      if (p.kind === 0) {
        c.lineWidth = Math.max(1, p.size * alpha);
        c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); c.stroke();
      } else if (p.kind === 1) {
        c.beginPath(); c.arc(p.x, p.y, Math.max(0.5, p.size * alpha), 0, TAU); c.fill();
      } else {
        c.lineWidth = 3;
        c.beginPath(); c.arc(p.x, p.y, p.size * (1.3 - alpha), 0, TAU); c.stroke();
      }
    }
    c.restore();
  }

  private drawTexts(m: RenderModel): void {
    const c = this.ctx;
    c.textAlign = "center";
    for (const t of m.texts) {
      if (!t.active) continue;
      c.globalAlpha = Math.min(1, t.life * 3);
      c.fillStyle = t.color;
      c.font = `900 ${t.size}px "Arial Narrow", sans-serif`;
      c.shadowColor = "#05080e";
      c.shadowBlur = 5;
      c.fillText(t.text, t.x, t.y - (1 - t.life) * 20);
    }
    c.shadowBlur = 0;
    c.globalAlpha = 1;
    c.textAlign = "left";
  }

  private drawHud(m: RenderModel): void {
    const c = this.ctx;
    const [a, b] = m.fighters;
    c.save();
    c.translate(0, 48 + this.hudOffset());
    c.fillStyle = "rgba(4,8,14,.82)";
    path(c, [45, 36, 555, 36, 535, 101, 45, 101]); c.fill();
    path(c, [1235, 36, 725, 36, 745, 101, 1235, 101]); c.fill();
    this.healthBar(a, false);
    this.healthBar(b, true);

    c.textAlign = "center";
    c.fillStyle = "#09111c";
    path(c, [578, 26, 702, 26, 690, 113, 590, 113]); c.fill();
    c.strokeStyle = "#445364";
    c.lineWidth = 2;
    path(c, [578, 26, 702, 26, 690, 113, 590, 113]); c.stroke();
    c.fillStyle = COLORS.paper;
    c.font = "900 48px Impact, sans-serif";
    c.fillText(String(Math.max(0, Math.ceil(m.timer))).padStart(2, "0"), 640, 79);
    c.fillStyle = "#90a7b5";
    c.font = "700 11px monospace";
    c.fillText(`ROUND ${m.round}  //  FIRST TO 2`, 640, 99);

    c.font = "700 14px sans-serif";
    c.fillStyle = COLORS.paper;
    c.textAlign = "left";
    c.fillText(`${a.name}  /  ${a.epithet}`, 64, 30);
    c.textAlign = "right";
    c.fillText(`${b.epithet}  /  ${b.name}`, 1216, 30);
    this.roundPips(a.wins, 555, 117, false);
    this.roundPips(b.wins, 725, 117, true);

    if (a.combo >= 2 && a.comboTimer > 0) this.combo(a.combo, 84, 183, a.color, false);
    if (b.combo >= 2 && b.comboTimer > 0) this.combo(b.combo, 1196, 183, b.color, true);
    if (m.announcementTime > 0 && m.announcement) {
      c.textAlign = "center";
      c.fillStyle = COLORS.gold;
      c.font = "800 19px sans-serif";
      c.fillText(m.announcement, 640, 151);
    }
    c.restore();
  }

  /** Push the HUD below the floating DOM top bar on short screens (landscape phones). */
  private hudOffset(): number {
    const clearance = 62; // CSS px the top bar occupies, plus a small gap
    const hudTop = 64; // world y of the HUD's top edge at the default offset
    return Math.max(0, (clearance - this.oy) / this.scale - hudTop);
  }

  private healthBar(f: Fighter, mirror: boolean): void {
    const c = this.ctx;
    const x = mirror ? 746 : 64;
    const w = 470;
    const hpW = w * Math.max(0, f.hp) / 100;
    const trailW = w * Math.max(0, f.displayHp) / 100;
    c.fillStyle = "#202a35";
    c.fillRect(x, 47, w, 27);
    c.fillStyle = "#ffe1c2";
    if (mirror) c.fillRect(x + w - trailW, 47, trailW, 27); else c.fillRect(x, 47, trailW, 27);
    const gradient = c.createLinearGradient(x, 47, x, 74);
    gradient.addColorStop(0, f.light);
    gradient.addColorStop(0.35, f.color);
    gradient.addColorStop(1, f.dark);
    c.fillStyle = gradient;
    if (mirror) c.fillRect(x + w - hpW, 47, hpW, 27); else c.fillRect(x, 47, hpW, 27);
    c.fillStyle = "rgba(255,255,255,.18)";
    if (mirror) c.fillRect(x + w - hpW, 49, hpW, 4); else c.fillRect(x, 49, hpW, 4);
    c.strokeStyle = "#607383";
    c.lineWidth = 1;
    c.strokeRect(x, 47, w, 27);

    c.fillStyle = "#111c28";
    c.fillRect(x, 84, w, 10);
    const energyW = w * f.energy / 100;
    c.fillStyle = f.energy >= 50 ? COLORS.gold : "#537582";
    if (mirror) c.fillRect(x + w - energyW, 84, energyW, 10); else c.fillRect(x, 84, energyW, 10);
    c.fillStyle = f.energy >= 50 ? COLORS.gold : "#87a0ac";
    c.font = "700 10px monospace";
    c.textAlign = mirror ? "left" : "right";
    c.fillText(f.energy >= 100 ? "MAX // 必杀已就绪" : f.energy >= 50 ? "DRIVE // 必杀已就绪" : `DRIVE ${Math.floor(f.energy)}%`, mirror ? x : x + w, 109);
  }

  private roundPips(wins: number, x: number, y: number, mirror: boolean): void {
    const c = this.ctx;
    for (let i = 0; i < 2; i++) {
      const px = x + (mirror ? 1 : -1) * i * 22;
      c.fillStyle = i < wins ? COLORS.gold : "#26323e";
      path(c, [px, y - 6, px + 6, y, px, y + 6, px - 6, y]); c.fill();
    }
  }

  private combo(count: number, x: number, y: number, color: string, mirror: boolean): void {
    const c = this.ctx;
    c.textAlign = mirror ? "right" : "left";
    c.fillStyle = color;
    c.font = "900 62px Impact, sans-serif";
    c.fillText(String(count), x, y);
    c.fillStyle = COLORS.paper;
    c.font = "800 17px sans-serif";
    c.fillText("连击  HITS", mirror ? x - 66 : x + 54, y - 8);
  }

  private drawStateOverlay(m: RenderModel): void {
    const c = this.ctx;
    if (m.state === "intro") {
      const fight = m.introTime < 0.8;
      c.save();
      c.fillStyle = "rgba(3,7,13,.26)";
      c.fillRect(0, 248, WORLD.WIDTH, 170);
      c.textAlign = "center";
      c.shadowColor = fight ? COLORS.gold : COLORS.cyan;
      c.shadowBlur = 24;
      c.fillStyle = fight ? COLORS.gold : COLORS.paper;
      c.font = fight ? "900 104px Impact, sans-serif" : "900 76px Impact, sans-serif";
      c.fillText(fight ? "FIGHT!" : `ROUND ${m.round}`, 640, 351);
      c.shadowBlur = 0;
      c.fillStyle = fight ? COLORS.paper : "#8ca6b4";
      c.font = "700 14px monospace";
      c.fillText(fight ? "NO MERCY // OWN THE NIGHT" : `${m.fighters[0].name}  VS  ${m.fighters[1].name}`, 640, 389);
      c.restore();
    } else if (m.state === "roundover") {
      c.save();
      c.textAlign = "center";
      c.fillStyle = m.roundWinner === 0 ? COLORS.paper : m.roundWinner === 1 ? COLORS.cyanLight : COLORS.redLight;
      c.font = "900 118px Impact, sans-serif";
      c.shadowColor = m.roundWinner === 1 ? COLORS.cyan : COLORS.red;
      c.shadowBlur = 30;
      c.fillText(m.roundReason === "draw" ? "DRAW" : m.roundReason === "time" ? "TIME" : "K.O.", 640, 326);
      c.shadowBlur = 0;
      c.fillStyle = COLORS.paper;
      c.font = "800 24px sans-serif";
      const label = m.roundWinner === 0 ? "势均力敌" : `${m.fighters[m.roundWinner - 1].name} 拿下本回合`;
      c.fillText(label, 640, 372);
      c.restore();
    } else if (m.state === "paused" || m.state === "gameover" || m.state === "help") {
      c.fillStyle = "rgba(3,6,12,.52)";
      c.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);
    } else if (m.state === "title") {
      const c2 = this.ctx;
      c2.fillStyle = "rgba(3,7,13,.12)";
      c2.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);
    }
  }

  dispose(): void {
    this.observer.disconnect();
  }
}
