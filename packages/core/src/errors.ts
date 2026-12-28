/** A request the rules of the desk turn down. Its message is safe to show the caller. */
export class Rejected extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 | 502 = 409,
  ) {
    super(message);
    this.name = 'Rejected';
  }
}
