export class SoundManager {
  context: AudioContext | null = null;
  muted = false;
  private master: GainNode | null = null;
  private engine: OscillatorNode | null = null;
  private hydraulic: OscillatorNode | null = null;
  private hydraulicGain: GainNode | null = null;
  async activate(): Promise<void> {
    try {
      if (!this.context) {
        const ctx = (this.context = new AudioContext());
        this.master = ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.16;
        this.master.connect(ctx.destination);
        this.engine = ctx.createOscillator();
        this.engine.type = "sawtooth";
        this.engine.frequency.value = 48;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 180;
        const gain = ctx.createGain();
        gain.gain.value = 0.5;
        this.engine.connect(filter).connect(gain).connect(this.master);
        this.engine.start();
        this.hydraulic = ctx.createOscillator();
        this.hydraulic.type = "triangle";
        this.hydraulic.frequency.value = 220;
        this.hydraulicGain = ctx.createGain();
        this.hydraulicGain.gain.value = 0;
        this.hydraulic.connect(this.hydraulicGain).connect(this.master);
        this.hydraulic.start();
      }
      if (this.context.state === "suspended") await this.context.resume();
    } catch (error) {
      console.warn("오디오 활성화 실패", error);
    }
  }
  update(load: number, joints: number): void {
    if (!this.context || !this.engine || !this.hydraulic || !this.hydraulicGain)
      return;
    const t = this.context.currentTime;
    this.engine.frequency.setTargetAtTime(48 + 27 * Math.min(1, load), t, 0.2);
    this.hydraulic.frequency.setTargetAtTime(
      220 + 100 * Math.min(1, joints),
      t,
      0.1,
    );
    this.hydraulicGain.gain.setTargetAtTime(
      0.055 * Math.min(1, joints),
      t,
      0.1,
    );
  }
  toggle(): boolean {
    this.muted = !this.muted;
    if (this.context && this.master)
      this.master.gain.setTargetAtTime(
        this.muted ? 0 : 0.16,
        this.context.currentTime,
        0.05,
      );
    return this.muted;
  }
  dispose(): void {
    void this.context?.close();
  }
}
