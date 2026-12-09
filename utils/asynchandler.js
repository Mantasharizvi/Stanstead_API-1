/* Forwards rejected promises from async route handlers to Express. */
const asyncHandler = (requestHandler) => (req, res, next) =>
  Promise.resolve(requestHandler(req, res, next)).catch(next);

export { asyncHandler };
