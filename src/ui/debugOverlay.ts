import type { GameDebugState } from '../app/gameState.ts';

export class DebugOverlay {
  private readonly root: HTMLElement;
  private readonly showFullStats: boolean;
  private visible = true;

  constructor(root: HTMLElement, showFullStats: boolean) {
    this.root = root;
    this.showFullStats = showFullStats;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('is-hidden', !visible);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public toggle(): void {
    this.setVisible(!this.visible);
  }

  public update(state: GameDebugState): void {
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
      this.root.innerHTML = `${backendLine}\n<span class="muted">Phase ${state.phase} · add ?debug=1 for stats</span>`;
      return;
    }

    this.root.innerHTML = [
      `${backendLine}  <span class="muted">(Phase ${state.phase})</span>`,
      `FPS: ${state.fps.toFixed(1)}  Frame: ${state.frameTimeMs.toFixed(2)} ms`,
      `Draws: ${state.drawCalls}  Tris: ${state.triangles.toLocaleString('en-US')}`,
      `Textures: ${state.textures}`,
      `Seed: ${state.seed}`,
    ].join('\n');
  }
}
