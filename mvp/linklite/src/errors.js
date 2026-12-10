// A small, typed error that maps cleanly onto an HTTP status + error code.
export class AppError extends Error {
  /**
   * @param {number} status   HTTP status code (400, 404, 409, 410, ...)
   * @param {string} code     machine-readable code, e.g. "ALIAS_TAKEN"
   * @param {string} message  human-readable explanation
   * @param {object} [extra]  optional extra fields (e.g. headers)
   */
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.headers = extra.headers || {};
  }
}

export const isAppError = (err) => err instanceof AppError;
