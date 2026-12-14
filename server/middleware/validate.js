import { z } from 'zod';

export const intIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Invalid numeric ID').transform(Number).refine(
    (n) => Number.isInteger(n) && n > 0 && n <= 2147483647,
    'ID out of range'
  ),
});

export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    req.validatedBody = parsed.data;
    return next();
  };
}

export function validateParams(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid route parameter' });
    }
    req.validatedParams = parsed.data;
    return next();
  };
}

/**
 * Returns a new object containing only explicitly allowlisted keys.
 */
export function pickAllowed(obj, allowedKeys) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
      out[key] = obj[key];
    }
  }
  return out;
}
