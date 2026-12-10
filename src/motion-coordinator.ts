export type SwitchPhase = 'idle' | 'out' | 'commit' | 'in';

export interface SwitchDriver<T> {
  out(): Promise<boolean>;
  commit(value: T): Promise<void> | void;
  enter(): Promise<boolean>;
  cancel(): void;
  finish(): void;
}

/** A bounded latest-request-wins switch; the visual driver owns completion. */
export class LatestSwitch<T> {
  private generation = 0;
  private disposed = false;
  private reduced = false;
  private target: T;
  private current: T;
  phase: SwitchPhase = 'idle';

  constructor(initial: T, private readonly driver: SwitchDriver<T>) {
    this.current = initial;
    this.target = initial;
  }

  request(value: T): void {
    if (this.disposed) return;
    if (Object.is(value, this.target) && (this.phase !== 'idle' || Object.is(value, this.current))) return;
    this.target = value;
    if (this.reduced) { this.flush(); return; }
    if (this.phase === 'out' || this.phase === 'commit') return;
    if (this.phase === 'idle' && Object.is(value, this.current)) return;
    this.driver.cancel();
    const generation = ++this.generation;
    void this.run(generation).catch(() => {
      if (this.valid(generation)) { this.phase = 'idle'; this.driver.finish(); }
    });
  }

  setReduced(reduced: boolean): void {
    if (this.reduced === reduced || this.disposed) return;
    this.reduced = reduced;
    if (reduced) this.flush();
  }

  private valid(generation: number): boolean {
    return !this.disposed && generation === this.generation;
  }

  private async run(generation: number): Promise<void> {
    this.phase = 'out';
    if (!await this.driver.out() || !this.valid(generation)) return;
    this.phase = 'commit';
    do {
      this.current = this.target;
      await this.driver.commit(this.current);
      if (!this.valid(generation)) return;
    } while (!Object.is(this.current, this.target));
    this.phase = 'in';
    if (!await this.driver.enter() || !this.valid(generation)) return;
    this.phase = 'idle';
    this.driver.finish();
  }

  private flush(): void {
    const moving = this.phase !== 'idle';
    const generation = ++this.generation;
    this.driver.cancel();
    this.phase = 'idle';
    if (Object.is(this.current, this.target)) { if (moving) this.driver.finish(); return; }
    this.current = this.target;
    void Promise.resolve(this.driver.commit(this.current)).then(() => {
      if (this.valid(generation)) this.driver.finish();
    }).catch(() => { if (this.valid(generation)) this.driver.finish(); });
  }

  dispose(): void {
    this.disposed = true;
    ++this.generation;
    this.driver.cancel();
  }
}
