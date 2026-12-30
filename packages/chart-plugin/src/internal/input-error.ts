export class InputError extends TypeError {
  constructor(
    readonly path: string,
    reason: string,
  ) {
    super(`${path} ${reason}`);
  }
}

export function fail(path: string, reason: string): never {
  throw new InputError(path || '$', reason);
}
