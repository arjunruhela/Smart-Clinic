const ApiError = require('../utils/apiError');

// Parsed (and therefore sanitised) input is exposed on req.valid.
const validate = (schemas) => (req, _res, next) => {
  req.valid = {};
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: [part, ...i.path].join('.'), message: i.message }));
      throw ApiError.badRequest('Validation failed', details);
    }
    req.valid[part] = result.data;
  }
  next();
};

module.exports = validate;
