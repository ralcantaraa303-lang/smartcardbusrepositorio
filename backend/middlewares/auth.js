/**
 * SmartCard BUS - Middleware de Autenticação JWT e Controle de Acesso (RBAC)
 */

const { verifySessionToken } = require('../utils/crypto');
const { ROLE_PERMISSIONS } = require('../config/security');
const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

/**
 * Autenticação opcional: se houver Bearer token válido, popula `req.auth`.
 * Se houver Bearer token INVÁLIDO, rejeita com 401.
 */
function optionalAuthenticate(req) {
  const token = extractBearerToken(req);
  if (!token) {
    req.auth = null;
    return null;
  }

  const decoded = verifySessionToken(token);
  if (!decoded) {
    throw new UnauthorizedError('Token de acesso inválido ou expirado.');
  }

  const role = decoded.role || 'commuter';
  req.auth = {
    userId: decoded.sub,
    email: decoded.email || '',
    role,
    permissions: ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.commuter,
    tokenPayload: decoded,
  };
  return req.auth;
}

/**
 * Autenticação obrigatória via Bearer Token JWT.
 */
function requireAuth(req) {
  const auth = optionalAuthenticate(req);
  if (!auth) {
    throw new UnauthorizedError('Token Bearer obrigatório para acessar este endpoint.');
  }
  return auth;
}

/**
 * Autorização baseada em papéis (RBAC - Role-Based Access Control).
 */
function requireRoles(req, allowedRoles = []) {
  const auth = requireAuth(req);
  if (allowedRoles.length > 0 && !allowedRoles.includes(auth.role)) {
    throw new ForbiddenError(
      `Acesso negado. Perfil '${auth.role}' não possui permissão para este recurso (requer: ${allowedRoles.join(', ')}).`
    );
  }
  return auth;
}

/**
 * Proteção contra IDOR/BOLA: se o cliente está autenticado via JWT,
 * impede acesso a recursos de outro usuário, exceto para perfis admin/operator.
 */
function enforceSelfOrPrivileged(req, targetUserId) {
  if (!req.auth) return;
  const privileged = ['admin', 'operator'];
  if (privileged.includes(req.auth.role)) return;

  if (targetUserId && req.auth.userId && req.auth.userId !== targetUserId) {
    throw new ForbiddenError('Você não tem permissão para acessar ou alterar dados de outro usuário.');
  }
}

module.exports = {
  extractBearerToken,
  optionalAuthenticate,
  requireAuth,
  requireRoles,
  enforceSelfOrPrivileged,
};
