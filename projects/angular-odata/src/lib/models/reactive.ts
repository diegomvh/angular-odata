import { signal, untracked, WritableSignal } from '@angular/core';

/**
 * Run the decorated method outside the current reactive context.
 * Methods that change a model read it too: without this, a `computed` or `effect` that calls
 * them would depend on the data they write, or would be refused to write at all (NG0600).
 */
export function Untracked() {
  return (_target: any, _key: string, descriptor: PropertyDescriptor): void => {
    const method = descriptor.value;
    descriptor.value = function (this: any, ...args: any[]) {
      return untracked(() => method.apply(this, args));
    };
  };
}

/**
 * Signals shared by models and collections.
 * There is one signal per instance: reads call `_track()` and writes call `_touch()`.
 */
export abstract class ODataReactive {
  // Revision of the data, see revision()
  _revision: number = 0;
  // Grows with every change: data, state of the attributes or entries, annotations and order
  private _version: WritableSignal<number> = signal(0);
  // Requests in progress, created on demand
  private _requests?: WritableSignal<number>;

  /** Register the instance as a dependency of the current reactive context. */
  _track(): void {
    this._version();
  }

  /**
   * Notify a change to the reactive consumers. Call it before triggering events, so that
   * the listeners never read an outdated `computed`.
   * @param data If true, the data changed and the revision grows too
   */
  _touch(data: boolean = false): void {
    if (data) this._revision++;
    untracked(() => this._version.update((version) => version + 1));
  }

  /** The number of requests in progress. */
  get _pending(): WritableSignal<number> {
    return (this._requests ??= signal(0));
  }
}
