import type { NextFunction, Request, Response } from 'express';
import { OidcError, verifyGithubOidcToken } from '../services/learning/githubOidc';

/**
 * Lets through only a GitHub Actions run of an allowed learning repo and branch, proven by
 * its short-lived OIDC token (ADR-0005). No stored secret is involved. Sets `req.ci`.
 * The route-guard test recognises this middleware by its name.
 */
export async function requireGithubOidc(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized: Missing GitHub OIDC token' });
  }
  try {
    req.ci = await verifyGithubOidcToken(header.slice('Bearer '.length).trim());
    return next();
  } catch (err) {
    if (err instanceof OidcError) return res.status(err.status).json({ message: err.message });
    return next(err);
  }
}
