import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../services/authTokens';
import { resolveOperatorAccess } from '../services/operatorAccess';

/**
 * For public reads that show more to Operators (draft blogs): when the request carries a
 * valid access token of an active Operator, sets `req.operator`. A missing, invalid or
 * expired token is not an error; the request simply continues as anonymous.
 * Not a guard: never use it to protect a write.
 */
export async function identifyOperator(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next();
  try {
    const user = verifyAccessToken(header.slice('Bearer '.length).trim());
    const access = await resolveOperatorAccess(user.id);
    if (access) req.operator = { id: user.id, email: user.email, ...access };
  } catch {
    // Anonymous.
  }
  return next();
}

/** Does the identified Operator (if any) hold at least one of `permissions`? */
export function operatorHoldsAny(req: Request, permissions: readonly string[]): boolean {
  return !!req.operator && permissions.some((p) => req.operator!.permissions.includes(p));
}
