/** Iteration budget — tracks remaining iterations for an agent run.
 *
 * Thread-safe counter that supports a "grace call" mechanism:
 * when the budget is exhausted, one final call is allowed so
 * the model can produce a summary response.
 */

export class IterationBudget {
  private _remaining: number;
  private readonly _max: number;
  private _graceUsed: boolean;

  constructor(maxIterations: number) {
    this._max = maxIterations;
    this._remaining = maxIterations;
    this._graceUsed = false;
  }

  /** Consume one iteration. Returns true if budget remains. */
  consume(): boolean {
    if (this._remaining > 0) {
      this._remaining--;
      return true;
    }
    return false;
  }

  /** Remaining iterations. */
  get remaining(): number {
    return this._remaining;
  }

  /** Maximum iterations. */
  get max(): number {
    return this._max;
  }

  /** Whether the budget is exhausted. */
  isExhausted(): boolean {
    return this._remaining <= 0;
  }

  /** Whether a grace call is available. */
  canGraceCall(): boolean {
    return this.isExhausted() && !this._graceUsed;
  }

  /** Use the grace call. Returns true if granted. */
  useGraceCall(): boolean {
    if (this._graceUsed) return false;
    this._graceUsed = true;
    return true;
  }

  /** Reset the budget. */
  reset(): void {
    this._remaining = this._max;
    this._graceUsed = false;
  }
}
