import crypto from 'node:crypto';

/**
 * 使用 scrypt 对密码进行加盐哈希
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

/**
 * 派生 32 字节对称加密密钥（AES-256-GCM）
 */
function deriveAesKey(masterSecret) {
  return crypto.createHash('sha256').update(masterSecret).digest();
}

export function encryptSecret(plainText, masterSecret) {
  if (!plainText) return '';
  const key = deriveAesKey(masterSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText, masterSecret) {
  if (!cipherText) return '';
  const parts = cipherText.split('.');
  if (parts.length !== 3) return '';
  const [ivHex, tagHex, dataHex] = parts;
  const key = deriveAesKey(masterSecret);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * 签发轻量级自包含 HMAC-SHA256 Token（类似 JWT，零外部依赖）
 */
export function signToken(payload, masterSecret, ttlSeconds = 30 * 24 * 3600) {
  const body = {
    ...payload,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto.createHmac('sha256', masterSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token, masterSecret) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', masterSecret).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * 生成易读短邀请码（如 Z8K-492）
 */
export function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (n) => {
    const bytes = crypto.randomBytes(n);
    let out = '';
    for (let i = 0; i < n; i++) out += chars[bytes[i] % chars.length];
    return out;
  };
  return `${pick(3)}-${pick(3)}`;
}

/**
 * 生成唯一短账号/目录名（如 u_8k3m9p）
 */
export function generateUserDirId() {
  return `u_${crypto.randomBytes(3).toString('hex')}`;
}

export function randomHex(bytes = 4) {
  return crypto.randomBytes(bytes).toString('hex');
}
