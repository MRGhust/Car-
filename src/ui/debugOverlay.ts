import type { GameDebugState } from '../app/gameState.ts';

function formatGear(gear: number): string {
  if (gear === -1) return 'R';
  if (gear === 0) return 'N';
  return String(gear);
}

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds * 10) % 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export class DebugOverlay {
  private readonly root: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly pauseEl: HTMLElement;
  private readonly showFullStats: boolean;
  private visible = true;

  constructor(root: HTMLElement, showFullStats: boolean) {
    this.root = root;
    this.showFullStats = showFullStats;

    this.hudEl = document.createElement('div');
    this.hudEl.className = 'drive-hud';
    document.body.appendChild(this.hudEl);

    this.pauseEl = document.createElement('div');
    this.pauseEl.className = 'pause-banner is-hidden';
    this.pauseEl.textContent = 'PAUSED — Esc to resume';
    document.body.appendChild(this.pauseEl);
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('is-hidden', !visible);
    this.hudEl.classList.toggle('is-hidden', !visible);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public toggle(): void {
    this.setVisible(!this.visible);
  }

  public update(state: GameDebugState): void {
    this.pauseEl.classList.toggle('is-hidden', !state.paused);
    if (!this.visible) {
      return;
    }

    const backendLabel =
      state.backend === 'webgpu'
        ? 'WebGPU'
        : state.backend === 'webgl2'
          ? 'WebGL2'
          : 'Unknown';
    const badgeClass =
      state.backend === 'webgpu' ? 'badge-webgpu' : 'badge-webgl2';

    const backendLine = `Backend: <span class="${badgeClass}">${backendLabel}</span>`;
    if (!this.showFullStats) {
      const modeTag = state.autodrive
        ? state.autodriveFinished
          ? ' · Autodrive DONE'
          : ' · Autodrive'
        : '';
      this.root.innerHTML = `${backendLine}\n<span class="muted">Phase ${state.phase}${modeTag} · ?debug=1 for stats</span>`;
    } else {
      const lines = [
        `${backendLine}  <span class="muted">(Phase ${state.phase})</span>`,
        `FPS: ${state.fps.toFixed(1)}  Frame: ${state.frameTimeMs.toFixed(2)} ms`,
        `Draws: ${state.drawCalls}  Tris: ${state.triangles.toLocaleString('en-US')}`,
        `Textures: ${state.textures}  Seed: ${state.seed}`,
      ];
      if (state.car !== null) {
        const comp = state.car.wheelCompression.map((c) => (c * 100).toFixed(1)).join('/');
        const slip = state.car.wheelSlipRatio.map((s) => s.toFixed(2)).join('/');
        lines.push(
          `s: ${state.car.distanceS.toFixed(1)}/${state.stageLengthM.toFixed(0)} m  lat: ${state.car.lateralOffsetM.toFixed(2)} m`,
          `surf: ${state.car.surface}  wheels: ${state.car.groundedWheels}/4`,
          `comp(cm): ${comp}  slip: ${slip}`,
        );
      }
      this.root.innerHTML = lines.join('\n');
    }

    if (state.car === null) {
      this.hudEl.textContent = '';
      return;
    }

    const totalTime = state.timeS + state.penaltyS;
    const penText = state.penaltyS > 0 ? ` (+${state.penaltyS.toFixed(0)}s)` : '';
    const txMode = state.autoTransmission ? 'AUTO' : 'MAN';
    const progress =
      state.stageLengthM > 0
        ? Math.min(100, Math.max(0, (state.car.distanceS / state.stageLengthM) * 100))
        : 0;
    this.hudEl.innerHTML = [
      `<div class="hud-speed">${Math.round(state.car.speedKmh)} <span>km/h</span></div>`,
      `<div class="hud-row"><strong>G ${formatGear(state.car.gear)}</strong> (${txMode}) · ${Math.round(state.car.rpm)} RPM</div>`,
      `<div class="hud-row">${formatTime(totalTime)}${penText} · ${progress.toFixed(0)}% · ${state.cameraMode}</div>`,
      `<div class="hud-help">WASD/Arrows drive · Space HB · Q/E shift · M auto/man · C cam · R reset (+5s) · H HUD · Esc pause</div>`,
    ].join('');
  }
}
