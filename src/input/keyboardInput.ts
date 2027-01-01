export interface KeyboardCallbacks {
  readonly onCycleCamera: () => void;
  readonly onReset: () => void;
  readonly onToggleHud: () => void;
  readonly onTogglePause: () => void;
  readonly onToggleTransmission: () => void;
}

export interface KeyboardRawState {
  readonly throttle: number;
  readonly brake: number;
  readonly steerTarget: number; // -1 (right) .. +1 (left)
  readonly handbrake: number;
  readonly shiftUp: boolean;
  readonly shiftDown: boolean;
  readonly anyActive: boolean;
}

export class KeyboardInput {
  private readonly pressed = new Set<string>();
  private shiftUpQueued = false;
  private shiftDownQueued = false;
  private readonly callbacks: KeyboardCallbacks;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor(callbacks: KeyboardCallbacks) {
    this.callbacks = callbacks;
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => this.pressed.clear();

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (code === 'KeyE') this.shiftUpQueued = true;
      else if (code === 'KeyQ') this.shiftDownQueued = true;
      else if (code === 'KeyC') this.callbacks.onCycleCamera();
      else if (code === 'KeyR') this.callbacks.onReset();
      else if (code === 'KeyH') this.callbacks.onToggleHud();
      else if (code === 'Escape') this.callbacks.onTogglePause();
      else if (code === 'KeyM') this.callbacks.onToggleTransmission();
    }

    this.pressed.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.pressed.delete(e.code);
  }

  public sample(): KeyboardRawState {
    const up = this.pressed.has('KeyW') || this.pressed.has('ArrowUp');
    const down = this.pressed.has('KeyS') || this.pressed.has('ArrowDown');
    const left = this.pressed.has('KeyA') || this.pressed.has('ArrowLeft');
    const right = this.pressed.has('KeyD') || this.pressed.has('ArrowRight');
    const handbrake = this.pressed.has('Space') ? 1 : 0;

    const shiftUp = this.shiftUpQueued;
    const shiftDown = this.shiftDownQueued;
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;

    const steerTarget = (left ? 1 : 0) - (right ? 1 : 0);
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steerTarget,
      handbrake,
      shiftUp,
      shiftDown,
      anyActive: up || down || left || right || handbrake > 0 || shiftUp || shiftDown,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
  }
}
