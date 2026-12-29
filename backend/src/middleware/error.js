const ApiError = require('../utils/apiError');
const logger = require('../utils/logger');

const notFound = (req, _res, next) => next(ApiError.notFound(`Route ${req.method} ${req.path}`));

function errorHandler(err, req, res, _next) {
  let error = err;
  if (err.code === 11000) error = ApiError.conflict('That record or time slot is already taken');
  else if (err.name === 'ValidationError' || err.name === 'CastError') error = ApiError.badRequest('Invalid data');
  else if (err.type === 'entity.parse.failed') error = ApiError.badRequest('Malformed JSON body');
  else if (err.type === 'entity.too.large') error = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');

  if (!(error instanceof ApiError)) {
    logger.error(`${req.method} ${req.path} failed: ${err.name}: ${err.message}`);
    error = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong');
  }
  res.status(error.status).json({
    success: false,
    error: { code: error.code, message: error.message, ...(error.details && { details: error.details }) },
  });
}

module.exports = { notFound, errorHandler };
