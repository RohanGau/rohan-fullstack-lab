import crypto, { type JsonWebKey, type KeyObject } from 'crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { LEARNING_CI_SOURCES, LEARNING_OIDC } from '@fullstack-lab/constants';
import type { LearningTrackKey } from '@fullstack-lab/types';

/** Who is reporting: a GitHub Actions run of one of the learning repos. */
export interface CiIdentity {
  repository: string;
  ref: string;
  sha: string;
  track: LearningTrackKey;
}

export class OidcError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403
  ) {
    super(message);
  }
}

/** Returns the public key for a `kid`, or null if GitHub does not publish it. */
export type SigningKeyProvider = (kid: string) => Promise<KeyObject | null>;

const KEYS_TTL_MS = 60 * 60 * 1000;
const MIN_REFRESH_MS = 60 * 1000;

/** GitHub's published OIDC signing keys, cached for an hour, refreshed early for a new `kid`. */
export function githubJwksProvider(
  url: string = LEARNING_OIDC.JWKS_URL,
  fetchImpl: typeof fetch = fetch
): SigningKeyProvider {
  let keys = new Map<string, KeyObject>();
  let fetchedAt = 0;

  async function refresh() {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
    const { keys: jwks } = (await res.json()) as { keys: (JsonWebKey & { kid?: string })[] };
    const next = new Map<string, KeyObject>();
    for (const jwk of jwks ?? []) {
      if (jwk.kid && jwk.kty === 'RSA') {
        next.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
      }
    }
    keys = next;
    fetchedAt = Date.now();
  }

  return async (kid) => {
    const age = Date.now() - fetchedAt;
    if (age > KEYS_TTL_MS || (!keys.has(kid) && age > MIN_REFRESH_MS)) await refresh();
    return keys.get(kid) ?? null;
  };
}

let keyProvider: SigningKeyProvider = githubJwksProvider();

/** Tests use their own RSA key; pass null to go back to GitHub's keys. */
export function setSigningKeyProvider(next: SigningKeyProvider | null) {
  keyProvider = next ?? githubJwksProvider();
}

export const oidcAudience = () =>
  process.env.LEARNING_OIDC_AUDIENCE?.trim() || LEARNING_OIDC.DEFAULT_AUDIENCE;

/**
 * Verifies a GitHub Actions OIDC token: RS256 signature by a GitHub key, issuer, audience,
 * expiry, and that the repository and branch are allowed to report for a track.
 * 401 for a token that is not valid; 403 for a valid token from somewhere not allowed.
 */
export async function verifyGithubOidcToken(token: string): Promise<CiIdentity> {
  const decoded = jwt.decode(token, { complete: true });
  const kid = decoded && typeof decoded === 'object' ? decoded.header.kid : undefined;
  if (!kid || decoded?.header.alg !== 'RS256') throw new OidcError('Malformed OIDC token', 401);

  let key: KeyObject | null;
  try {
    key = await keyProvider(kid);
  } catch {
    throw new OidcError('Could not load GitHub signing keys', 401);
  }
  if (!key) throw new OidcError('Unknown OIDC signing key', 401);

  let claims: JwtPayload;
  try {
    claims = jwt.verify(token, key, {
      algorithms: ['RS256'],
      issuer: LEARNING_OIDC.ISSUER,
      audience: oidcAudience(),
      clockTolerance: 30,
    }) as JwtPayload;
  } catch {
    throw new OidcError('Invalid OIDC token', 401);
  }

  const repository = String(claims.repository ?? '');
  const ref = String(claims.ref ?? '');
  const source = LEARNING_CI_SOURCES[repository];
  if (!source) throw new OidcError(`Repository ${repository || '(none)'} may not report`, 403);
  if (!source.refs.includes(ref)) throw new OidcError(`Ref ${ref || '(none)'} may not report`, 403);
  return { repository, ref, sha: String(claims.sha ?? ''), track: source.track };
}
