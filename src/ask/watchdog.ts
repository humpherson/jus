// Count observed foreground time, rather than wall time spent asleep/throttled.
// Worker CPU/heap limits remain separate and unchanged.
export class CanvasClock {
  private elapsed = 0;
  private previous: number;
  private visible: boolean;
  constructor(
    private readonly sample = () => performance.now(),
    visible = true,
  ) {
    this.previous = sample();
    this.visible = visible;
  }
  now(visible: boolean) {
    const current = this.sample(),
      gap = current - this.previous;
    if (this.visible && visible && gap >= 0 && gap <= 2500) this.elapsed += gap;
    this.previous = current;
    this.visible = visible;
    return this.elapsed;
  }
}
