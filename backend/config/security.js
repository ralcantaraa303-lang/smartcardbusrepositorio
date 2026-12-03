/**
 * SmartCard BUS - Configurações Centralizadas de Segurança (AppSec / OWASP)
 * Gestão de segredos via ambiente, política de CORS restritiva e cabeçalhos HTTP seguros.
 */

const crypto = require('crypto');
const { loadEnv } = require('./env');

loadEnv();

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';

// Segredo efêmero gerado em runtime caso não exista JWT_SECRET em dev/test (zero segredos hardcoded no código)
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret() {
  const envSecret = String(process.env.JWT_SECRET || '').trim();
  const isPlaceholder =
    !envSecret ||
    envSecret.includes('SUBSTITUA') ||
    envSecret.includes('CHANGE_ME') ||
    envSecret.length < 16;

  if (IS_PRODUCTION && isPlaceholder) {
    throw new Error(
      '[AppSec] JWT_SECRET ausente ou inseguro em produção. Defina uma chave forte com pelo menos 32 caracteres nas variáveis de ambiente.'
    );
  }

  return isPlaceholder ? EPHEMERAL_DEV_SECRET : envSecret;
}

function getAllowedOrigins() {
  const defaults = [
    'http://localhost:8081',
    'http://127.0.0.1:8081',
    'http://localhost:19006',
    'http://127.0.0.1:19006',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
  ];

  const configured = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (process.env.VERCEL_URL) {
    configured.push(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.EXPO_PUBLIC_APP_URL) {
    configured.push(process.env.EXPO_PUBLIC_APP_URL.trim());
  }

  return Array.from(new Set([...defaults, ...configured]));
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-XSS-Protection': '0',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

const VALID_ROLES = ['commuter', 'student', 'senior', 'corporate', 'operator', 'admin'];

const ROLE_PERMISSIONS = {
  commuter: ['cards:read', 'cards:recharge', 'cards:transfer', 'profile:self'],
  student: ['cards:read', 'cards:recharge', 'cards:transfer', 'cards:student_proof', 'profile:self'],
  senior: ['cards:read', 'cards:recharge', 'profile:self'],
  corporate: ['cards:read', 'cards:recharge', 'cards:transfer', 'profile:self'],
  operator: ['cards:read', 'admin:users:read', 'profile:self'],
  admin: [
    'cards:read',
    'cards:recharge',
    'cards:transfer',
    'admin:users:read',
    'admin:users:write',
    'admin:metrics:read',
    'profile:self',
  ],
};

const RATE_LIMIT_CONFIG = {
  authWindowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 60 * 1000),
  authMaxRequests: Number(process.env.AUTH_RATE_LIMIT_MAX || 20),
  apiWindowMs: Number(process.env.API_RATE_LIMIT_WINDOW_MS || 60 * 1000),
  apiMaxRequests: Number(process.env.API_RATE_LIMIT_MAX || 180),
};

module.exports = {
  NODE_ENV,
  IS_PRODUCTION,
  getJwtSecret,
  getAllowedOrigins,
  SECURITY_HEADERS,
  VALID_ROLES,
  ROLE_PERMISSIONS,
  RATE_LIMIT_CONFIG,
};
