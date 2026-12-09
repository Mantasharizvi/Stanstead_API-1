/*
 * Error carrying an HTTP status. Throw it from any controller; the global
 * error middleware turns it into `{ error: message }` with that status.
 */
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (status, message) => new ApiError(status, message);
