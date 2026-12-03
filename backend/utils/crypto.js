/**
 * SmartCard BUS - Módulo de Criptografia e Autenticação (AppSec)
 * - Hash de senhas com scrypt (KDF memory-hard recomendado pela OWASP) + salt aleatório único
 * - Verificação em tempo constante (crypto.timingSafeEqual) contra timing attacks
 * - Tokens JWT (HMAC-SHA256) com suporte a RBAC (role)
 * - Tokens anti-CSRF assinados
 */

const crypto = require('crypto');
const { getJwtSecret } = require('../config/security');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

/**
 * Hash seguro de senha usando scrypt com salt criptográfico único de 16 bytes.
 * Formato armazenado: scrypt$<N>$<r>$<p>$<saltHex>$<derivedKeyHex>
 */
function hashPasswordSecure(password) {
  const raw = String(password || '');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .scryptSync(raw, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
    .toString('hex');
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived}`;
}

/**
 * @deprecated Mantido apenas para compatibilidade retroativa com hashes legados e testes antigos.
 * Para persistência de novas senhas, utilize `hashPasswordSecure`.
 */
function hashPassword(password) {
  return crypto.createHash('sha256').update(`${password}:smartcard_bus_salt`).digest('hex');
}

/**
 * Verifica senha contra hash scrypt (ou fallback seguro para hash SHA-256 legado).
 * Retorna `{ valid: boolean, needsRehash: boolean }` para permitir migração automática no login.
 */
function verifyPassword(password, storedHash) {
  const raw = String(password || '');
  const stored = String(storedHash || '');
  if (!stored) return { valid: false, needsRehash: false };

  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 6) return { valid: false, needsRehash: false };

    const [, nStr, rStr, pStr, salt, expectedHex] = parts;
    const N = Number(nStr);
    const r = Number(rStr);
    const p = Number(pStr);

    try {
      const derivedBuf = crypto.scryptSync(raw, salt, expectedHex.length / 2, { N, r, p });
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      if (derivedBuf.length !== expectedBuf.length) {
        return { valid: false, needsRehash: false };
      }
      return {
        valid: crypto.timingSafeEqual(derivedBuf, expectedBuf),
        needsRehash: false,
      };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Fallback seguro para contas criadas antes da migração para scrypt
  const legacyCandidate = hashPassword(raw);
  const candBuf = Buffer.from(legacyCandidate, 'utf8');
  const storedBuf = Buffer.from(stored, 'utf8');
  if (candBuf.length !== storedBuf.length) {
    return { valid: false, needsRehash: false };
  }
  const valid = crypto.timingSafeEqual(candBuf, storedBuf);
  return { valid, needsRehash: valid };
}

/**
 * Gera token de sessão assinado com HMAC-SHA256 contendo claims RBAC (sub, email, role, exp).
 */
function generateSessionToken(userId, email = '', role = 'commuter') {
  const secret = getJwtSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSeconds = Number(process.env.JWT_TTL_SECONDS || 60 * 60 * 24 * 7);

  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      email,
      role: role || 'commuter',
      jti: crypto.randomUUID(),
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    })
  ).toString('base64url');

  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `scbus.${payload}.${signature}`;
}

/**
 * Verifica assinatura HMAC-SHA256 (em tempo constante) e expiração do token de sessão.
 */
function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.startsWith('scbus.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const secret = getJwtSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(parts[1]).digest('base64url');

  const providedBuf = Buffer.from(parts[2], 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Gera token anti-CSRF assinado com validade curta (2 horas).
 */
function generateCsrfToken() {
  const secret = getJwtSecret();
  const nonce = crypto.randomBytes(16).toString('hex');
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 2;
  const payload = `${nonce}.${exp}`;
  const sig = crypto.createHmac('sha256', secret).update(`csrf:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyCsrfToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [nonce, expStr, providedSig] = parts;
  const exp = Number(expStr);
  if (!nonce || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const secret = getJwtSecret();
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`csrf:${nonce}.${expStr}`)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

module.exports = {
  hashPassword,
  hashPasswordSecure,
  verifyPassword,
  generateSessionToken,
  verifySessionToken,
  generateCsrfToken,
  verifyCsrfToken,
};
