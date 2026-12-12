// Módulo de autenticación: hash seguro de contraseñas (scrypt) y tokens firmados (HMAC-SHA256)
const crypto = require('node:crypto');

const COOKIE_NOMBRE = 'barberia_token';
const DURACION_TOKEN_SEG = 60 * 60 * 24 * 7; // 7 días

function obtenerSecreto() {
  return process.env.AUTH_SECRET || 'barberia-secreto-desarrollo-cambiar';
}

/**
 * Genera un hash seguro con sal aleatoria usando scrypt.
 * @param {string} password
 * @returns {string} Cadena con formato "sal:hash" en hexadecimal
 */
function hashearPassword(password) {
  const sal = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), sal, 64).toString('hex');
  return `${sal}:${hash}`;
}

/**
 * Compara una contraseña en texto plano contra un hash almacenado de forma segura.
 * @param {string} password
 * @param {string} almacenado
 * @returns {boolean}
 */
function verificarPassword(password, almacenado) {
  if (typeof almacenado !== 'string' || !almacenado.includes(':')) return false;
  const [sal, hashHex] = almacenado.split(':');
  if (!sal || !hashHex) return false;
  try {
    const hashCalculado = crypto.scryptSync(String(password), sal, 64);
    const hashOriginal = Buffer.from(hashHex, 'hex');
    if (hashCalculado.length !== hashOriginal.length) return false;
    return crypto.timingSafeEqual(hashCalculado, hashOriginal);
  } catch {
    return false;
  }
}

const aBase64Url = (dato) => Buffer.from(dato).toString('base64url');

/**
 * Firma un token con los datos básicos del usuario autenticado.
 * @param {{id: number, nombre: string, correo: string, rol: string}} usuario
 * @returns {string}
 */
function firmarToken(usuario) {
  const header = aBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = aBase64Url(JSON.stringify({
    id: usuario.id,
    nombre: usuario.nombre,
    correo: usuario.correo,
    rol: usuario.rol,
    exp: Math.floor(Date.now() / 1000) + DURACION_TOKEN_SEG,
  }));
  const firma = crypto
    .createHmac('sha256', obtenerSecreto())
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${firma}`;
}

/**
 * Verifica un token firmado y devuelve su contenido si es válido y no expiró.
 * @param {string} token
 * @returns {object|null}
 */
function verificarToken(token) {
  if (typeof token !== 'string') return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [header, payload, firma] = partes;
  const esperada = crypto
    .createHmac('sha256', obtenerSecreto())
    .update(`${header}.${payload}`)
    .digest('base64url');

  const bufFirma = Buffer.from(firma);
  const bufEsperada = Buffer.from(esperada);
  if (bufFirma.length !== bufEsperada.length || !crypto.timingSafeEqual(bufFirma, bufEsperada)) {
    return null;
  }

  try {
    const datos = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!datos || !datos.id || !datos.exp || datos.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return datos;
  } catch {
    return null;
  }
}

/**
 * Extrae el token desde la cabecera Authorization (Bearer) o desde las cookies.
 * @param {import('express').Request} req
 * @returns {string|null}
 */
function extraerToken(req) {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader === 'string') {
    for (const parte of cookieHeader.split(';')) {
      const idx = parte.indexOf('=');
      if (idx === -1) continue;
      const nombre = parte.slice(0, idx).trim();
      if (nombre === COOKIE_NOMBRE) {
        return decodeURIComponent(parte.slice(idx + 1).trim());
      }
    }
  }
  return null;
}

function opcionesCookie() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: DURACION_TOKEN_SEG * 1000,
  };
}

module.exports = {
  COOKIE_NOMBRE,
  hashearPassword,
  verificarPassword,
  firmarToken,
  verificarToken,
  extraerToken,
  opcionesCookie,
};
