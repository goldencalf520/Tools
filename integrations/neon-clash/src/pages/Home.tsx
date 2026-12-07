import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronRight, CircleHelp, Home as HomeIcon, Pause, Play, RotateCcw, Swords, Volume2, VolumeX, X } from "lucide-react";
import { startGame, stopGame } from "@/game/boot";
import { loadStats } from "@/game/storage";
import type { Difficulty, GameController, GameMode, UiSnapshot } from "@/game/types";

const initialUi: UiSnapshot = {
  state: "title",
  mode: "single",
  difficulty: "pro",
  muted: false,
  round: 1,
  p1Wins: 0,
  p2Wins: 0,
  winner: 0,
  winnerName: "",
  stats: loadStats(),
};

const difficultyLabels: Record<Difficulty, string> = { rookie: "新秀", pro: "高手", master: "宗师" };

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<GameController | null>(null);
  const [ui, setUi] = useState<UiSnapshot>(initialUi);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    gameRef.current = startGame(canvas, setUi);
    return () => {
      gameRef.current = null;
      stopGame();
    };
  }, []);

  const start = (mode: GameMode) => gameRef.current?.start(mode);
  const touchProps = (code: string) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      gameRef.current?.virtualKey(code, true);
    },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      gameRef.current?.virtualKey(code, false);
    },
    onPointerCancel: () => gameRef.current?.virtualKey(code, false),
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  });

  return (
    <main id="game-root">
      <canvas id="game-canvas" ref={canvasRef} aria-label="霓虹斗魂横版格斗游戏画面" />
      <div className="scanlines" aria-hidden="true" />

      <header className="topbar">
        <div className="mini-brand"><span>NC</span><b>霓虹斗魂</b></div>
        <div className="top-actions">
          <button className="icon-button labelled" onClick={() => gameRef.current?.openHelp()} aria-label="打开出招表">
            <CircleHelp size={18} /><span>出招表</span>
          </button>
          <button className="icon-button" onClick={() => gameRef.current?.toggleMute()} aria-label={ui.muted ? "开启声音" : "静音"}>
            {ui.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          {(ui.state === "playing" || ui.state === "intro" || ui.state === "roundover") && (
            <button className="icon-button" onClick={() => gameRef.current?.pause()} aria-label="暂停游戏"><Pause size={19} /></button>
          )}
        </div>
      </header>

      {ui.state === "title" && (
        <section className="title-screen" aria-labelledby="game-title">
          <div className="title-copy">
            <p className="overline">ORIGINAL 2D FIGHTING GAME</p>
            <h1 id="game-title"><span>霓虹</span><strong>斗魂</strong></h1>
            <p className="title-en">NEON CLASH</p>
            <p className="tagline">雨夜高架，强者留名。<br />读懂对手，然后出拳。</p>
          </div>
          <div className="main-menu">
            <button className="fight-button primary" onClick={() => start("single")}>
              <span><small>STORY ARCADE</small>单人挑战</span><ChevronRight size={25} />
            </button>
            <button className="fight-button" onClick={() => start("versus")}>
              <span><small>LOCAL VERSUS</small>双人对战</span><Swords size={22} />
            </button>
            <div className="difficulty-row">
              <span>电脑强度</span>
              <div className="segments" aria-label="电脑强度">
                {(Object.keys(difficultyLabels) as Difficulty[]).map((level) => (
                  <button key={level} className={ui.difficulty === level ? "selected" : ""} aria-pressed={ui.difficulty === level} onClick={() => gameRef.current?.setDifficulty(level)}>{difficultyLabels[level]}</button>
                ))}
              </div>
            </div>
            <button className="text-button" onClick={() => gameRef.current?.openHelp()}><BookOpen size={17} />查看操作与战斗规则</button>
            <p className="local-stats">本机战绩&nbsp; {ui.stats.wins} 胜 {ui.stats.losses} 负&nbsp; · &nbsp;最高 {ui.stats.bestCombo} 连击</p>
            <p className="rotate-hint">横屏游玩画面更大，触屏键也在屏幕底部</p>
          </div>
          <div className="start-hint"><kbd>SPACE</kbd><span>快速开始 · 单人挑战</span></div>
        </section>
      )}

      {(ui.state === "playing" || ui.state === "intro" || ui.state === "roundover") && (
        <div className="desktop-controls" aria-hidden="true">
          <span><b>P1</b> A D 移动 · W 跳跃 · S 防御 · J 轻击 · K 重击 · L 必杀 · U 投技</span>
          {ui.mode === "versus" && <span><b>P2</b> 方向键移动 · 1 轻击 · 2 重击 · 3 必杀 · 0 投技</span>}
          <span>ESC 暂停</span>
        </div>
      )}

      {ui.state === "paused" && (
        <div className="modal-shade">
          <section className="game-modal pause-modal" role="dialog" aria-modal="true" aria-labelledby="pause-title">
            <p className="modal-code">ROUND {ui.round} // BREAK</p>
            <h2 id="pause-title">战斗暂停</h2>
            <p>喘口气。下一拳，想好再出。</p>
            <button className="fight-button primary" onClick={() => gameRef.current?.resume()}><span><small>ESC / P</small>继续战斗</span><Play size={21} /></button>
            <button className="fight-button" onClick={() => gameRef.current?.restart()}><span>重新开赛</span><RotateCcw size={20} /></button>
            <button className="text-button" onClick={() => gameRef.current?.openHelp()}><BookOpen size={17} />查看出招表</button>
            <button className="text-button dim" onClick={() => gameRef.current?.toTitle()}><HomeIcon size={17} />返回主菜单</button>
          </section>
        </div>
      )}

      {ui.state === "gameover" && (
        <div className="modal-shade result-shade">
          <section className={`game-modal result-modal winner-${ui.winner}`} role="dialog" aria-modal="true" aria-labelledby="result-title">
            <p className="modal-code">MATCH COMPLETE</p>
            <div className="winner-mark">{ui.winnerName || "平局"}</div>
            <h2 id="result-title">{ui.mode === "single" ? (ui.winner === 1 ? "制霸南湾" : "胜负乃兵家常事") : "本场胜者"}</h2>
            <p>{ui.winnerName ? `${ui.winnerName} 以 ${ui.winner === 1 ? ui.p1Wins : ui.p2Wins} 回合胜利结束战斗。` : "双方不分高下。"}</p>
            <div className="match-score"><span>岚&nbsp; {ui.p1Wins}</span><b>VS</b><span>{ui.p2Wins} &nbsp;烬</span></div>
            <button className="fight-button primary" onClick={() => gameRef.current?.restart()}><span><small>SPACE</small>再战一场</span><RotateCcw size={21} /></button>
            <button className="text-button" onClick={() => gameRef.current?.toTitle()}><HomeIcon size={17} />返回主菜单</button>
          </section>
        </div>
      )}

      {ui.state === "help" && <HelpOverlay onClose={() => gameRef.current?.closeHelp()} />}

      {ui.state === "playing" && (
        <div className="touch-controls" aria-label="触屏战斗控制">
          <div className="touch-move">
            <button className="touch-key move-left" {...touchProps("KeyA")} aria-label="向左移动">←</button>
            <button className="touch-key move-jump" {...touchProps("KeyW")} aria-label="跳跃">↑<small>跳</small></button>
            <button className="touch-key move-right" {...touchProps("KeyD")} aria-label="向右移动">→</button>
            <button className="touch-key move-guard" {...touchProps("KeyS")} aria-label="防御">↓<small>防</small></button>
          </div>
          <div className="touch-actions">
            <button className="touch-key action-light" {...touchProps("KeyJ")} aria-label="轻击">轻<small>J</small></button>
            <button className="touch-key action-heavy" {...touchProps("KeyK")} aria-label="重击">重<small>K</small></button>
            <button className="touch-key action-special" {...touchProps("KeyL")} aria-label="能量必杀">必<small>L</small></button>
            <button className="touch-key action-throw" {...touchProps("KeyU")} aria-label="投技">投<small>U</small></button>
          </div>
        </div>
      )}
    </main>
  );
}

function HelpOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-shade help-shade" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="game-modal help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <button className="close-button" onClick={onClose} aria-label="关闭出招表"><X size={22} /></button>
        <p className="modal-code">FIGHTER'S MANUAL</p>
        <h2 id="help-title">出招表</h2>
        <div className="manual-grid">
          <div>
            <h3><span className="cyan-dot" />玩家一 · 岚</h3>
            <ul className="move-list">
              <li><span><kbd>A</kbd><kbd>D</kbd></span><b>左右移动</b></li>
              <li><span><kbd>W</kbd><kbd>S</kbd></span><b>跳跃 / 防御</b></li>
              <li><span><kbd>J</kbd><kbd>K</kbd></span><b>轻击 / 重击</b></li>
              <li><span><kbd>L</kbd><kbd>U</kbd></span><b>雷霆突 / 投技</b></li>
            </ul>
          </div>
          <div>
            <h3><span className="red-dot" />玩家二 · 烬</h3>
            <ul className="move-list">
              <li><span><kbd>←</kbd><kbd>→</kbd></span><b>左右移动</b></li>
              <li><span><kbd>↑</kbd><kbd>↓</kbd></span><b>跳跃 / 防御</b></li>
              <li><span><kbd>1</kbd><kbd>2</kbd></span><b>轻击 / 重击</b></li>
              <li><span><kbd>3</kbd><kbd>0</kbd></span><b>裂空焰 / 投技</b></li>
            </ul>
          </div>
        </div>
        <div className="rules-strip">
          <p><b>连击</b>轻击收招时继续按 J / 1，最多三段；连续命中会递减伤害。</p>
          <p><b>攻防</b>防御可减免普通攻击与必杀伤害，但无法防御近身投技。</p>
          <p><b>能量</b>命中、受击与防御均可积攒；达到 50% 后可释放一次必杀。</p>
        </div>
        <p className="manual-footer"><kbd>ESC</kbd> 暂停 / 返回&nbsp;&nbsp; <kbd>M</kbd> 静音&nbsp;&nbsp; 三局两胜，每回合 60 秒</p>
      </section>
    </div>
  );
}
