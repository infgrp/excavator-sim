export interface Controls {
  turret: number;
  stick: number;
  boom: number;
  bucket: number;
  drive: number;
  steer: number;
}
export const emptyControls = (): Controls => ({
  turret: 0,
  stick: 0,
  boom: 0,
  bucket: 0,
  drive: 0,
  steer: 0,
});
export class InputManager {
  readonly keys = new Set<string>();
  readonly touch = emptyControls();
  gamepadConnected = false;
  onCamera = () => {};
  onGesture = () => {};
  private previousCamera = false;
  constructor() {
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.clear);
    document.addEventListener("visibilitychange", this.visibility);
    window.addEventListener("pointerdown", this.gesture);
  }
  private gesture = () => this.onGesture();
  private keyDown = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    )
      return;
    this.onGesture();
    if (
      [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "KeyI",
        "KeyJ",
        "KeyK",
        "KeyL",
        "KeyC",
      ].includes(e.code)
    ) {
      e.preventDefault();
      this.keys.add(e.code);
      if (e.code === "KeyC" && !e.repeat) this.onCamera();
    }
  };
  private keyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  clear = () => {
    this.keys.clear();
    Object.assign(this.touch, emptyControls());
  };
  private visibility = () => {
    if (document.hidden) this.clear();
  };
  read(): Controls {
    const k = (positive: string, negative: string) =>
      Number(this.keys.has(positive)) - Number(this.keys.has(negative));
    const result: Controls = {
      turret: k("KeyD", "KeyA"),
      stick: k("KeyS", "KeyW"),
      boom: k("ArrowUp", "ArrowDown"),
      bucket: k("ArrowLeft", "ArrowRight"),
      drive: k("KeyI", "KeyK"),
      steer: k("KeyL", "KeyJ"),
    };
    const gp = Array.from(navigator.getGamepads?.() ?? []).find(
      (p) => p?.connected && p.mapping === "standard",
    );
    this.gamepadConnected = !!gp;
    const axis = (n: number) => {
      const v = gp?.axes[n] ?? 0;
      return Math.abs(v) < 0.15
        ? 0
        : (Math.sign(v) * (Math.abs(v) - 0.15)) / 0.85;
    };
    const button = (n: number) => gp?.buttons[n]?.value ?? 0;
    if (gp) {
      result.turret += axis(0);
      result.stick += axis(1);
      result.bucket -= axis(2);
      result.boom -= axis(3);
      result.drive += button(12) - button(13) + button(7) - button(6);
      result.steer += button(15) - button(14);
      const camera = button(3) > 0.5;
      if (camera && !this.previousCamera) {
        this.onGesture();
        this.onCamera();
      }
      this.previousCamera = camera;
    } else this.previousCamera = false;
    for (const key of Object.keys(result) as (keyof Controls)[])
      result[key] = Math.max(-1, Math.min(1, result[key] + this.touch[key]));
    return result;
  }
  dispose(): void {
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.clear);
    document.removeEventListener("visibilitychange", this.visibility);
    window.removeEventListener("pointerdown", this.gesture);
  }
}
