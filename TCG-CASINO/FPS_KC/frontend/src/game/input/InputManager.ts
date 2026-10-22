/** Clavier, souris et Pointer Lock. Tous les écouteurs sont retirés par `dispose()`. */
export class InputManager {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private mouseDx = 0;
  private mouseDy = 0;
  private fireHeld = false;
  private aimHeld = false;
  private wheel = 0;
  private abort = new AbortController();

  constructor(
    private readonly lockTarget: HTMLElement,
    private readonly onLockChange: (locked: boolean) => void,
  ) {
    const opts = { signal: this.abort.signal };

    window.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    }, opts);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), opts);
    window.addEventListener('blur', () => this.releaseAll(), opts);

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDx += e.movementX;
      this.mouseDy += e.movementY;
    }, opts);
    window.addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 0) this.fireHeld = true;
      if (this.locked && e.button === 2) this.aimHeld = true;
    }, opts);
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fireHeld = false;
      if (e.button === 2) this.aimHeld = false;
    }, opts);
    window.addEventListener('contextmenu', (e) => {
      if (this.locked) e.preventDefault();
    }, opts);

    window.addEventListener('wheel', (e) => {
      if (this.locked) this.wheel += Math.sign(e.deltaY);
    }, opts);

    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.releaseAll();
      this.onLockChange(this.locked);
    }, opts);
    document.addEventListener('pointerlockerror', () => this.onLockChange(false), opts);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.lockTarget;
  }

  requestLock(): void {
    if (this.locked) return;
    // Peut renvoyer une promesse rejetée si l'utilisateur vient de quitter le verrou.
    const result = this.lockTarget.requestPointerLock() as unknown as Promise<void> | undefined;
    result?.catch(() => this.onLockChange(false));
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** Vrai une seule fois par appui. */
  consumePress(code: string): boolean {
    return this.pressed.delete(code);
  }

  get firing(): boolean {
    return this.fireHeld;
  }

  /** Clic droit maintenu : visée. */
  get aiming(): boolean {
    return this.aimHeld;
  }

  /** Cumul de mouvement souris depuis le dernier appel. */
  consumeMouse(out: { dx: number; dy: number }): void {
    out.dx = this.mouseDx;
    out.dy = this.mouseDy;
    this.mouseDx = 0;
    this.mouseDy = 0;
  }

  /** Crans de molette depuis le dernier appel (> 0 = vers soi). */
  consumeWheel(): number {
    const steps = this.wheel;
    this.wheel = 0;
    return steps;
  }

  private releaseAll(): void {
    this.wheel = 0;
    this.keys.clear();
    this.pressed.clear();
    this.fireHeld = false;
    this.aimHeld = false;
    this.mouseDx = 0;
    this.mouseDy = 0;
  }

  dispose(): void {
    this.abort.abort();
    if (this.locked) document.exitPointerLock();
  }
}
