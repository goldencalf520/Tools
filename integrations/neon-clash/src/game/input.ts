const GAME_KEYS = new Set([
  "KeyA", "KeyD", "KeyW", "KeyS", "KeyJ", "KeyK", "KeyL", "KeyU",
  "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Digit1", "Digit2", "Digit3", "Digit0",
  "Numpad1", "Numpad2", "Numpad3", "Numpad0", "Space", "Escape", "KeyP", "KeyM", "Enter",
]);

/** Keyboard and DOM-touch controls. Presses live for one fixed simulation step. */
export class Input {
  private held = new Set<string>();
  private pressed = new Set<string>();
  private listeners: Array<() => void> = [];

  constructor(private onFocusLoss: () => void) {
    const keydown = (event: KeyboardEvent) => {
      if (!GAME_KEYS.has(event.code)) return;
      event.preventDefault();
      if (!event.repeat) this.pressed.add(event.code);
      this.held.add(event.code);
    };
    const keyup = (event: KeyboardEvent) => {
      if (!GAME_KEYS.has(event.code)) return;
      event.preventDefault();
      this.held.delete(event.code);
    };
    const blur = () => {
      this.reset();
      this.onFocusLoss();
    };
    const visibility = () => {
      if (document.hidden) blur();
    };
    window.addEventListener("keydown", keydown, { passive: false });
    window.addEventListener("keyup", keyup, { passive: false });
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    this.listeners.push(
      () => window.removeEventListener("keydown", keydown),
      () => window.removeEventListener("keyup", keyup),
      () => window.removeEventListener("blur", blur),
      () => document.removeEventListener("visibilitychange", visibility),
    );
  }

  down(...codes: string[]): boolean {
    return codes.some((code) => this.held.has(code));
  }

  consume(...codes: string[]): boolean {
    for (const code of codes) {
      if (this.pressed.has(code)) {
        this.pressed.delete(code);
        return true;
      }
    }
    return false;
  }

  virtualKey(code: string, down: boolean): void {
    if (!GAME_KEYS.has(code)) return;
    if (down) {
      if (!this.held.has(code)) this.pressed.add(code);
      this.held.add(code);
    } else {
      this.held.delete(code);
    }
  }

  endStep(): void {
    this.pressed.clear();
  }

  reset(): void {
    this.held.clear();
    this.pressed.clear();
  }

  dispose(): void {
    for (const off of this.listeners) off();
    this.listeners = [];
    this.reset();
  }
}
