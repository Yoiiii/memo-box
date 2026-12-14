import fs from 'node:fs/promises';
import path from 'node:path';
import {
  generateInviteCode,
  generateUserDirId,
  hashPassword,
  randomHex,
  signToken,
  verifyPassword,
  verifyToken
} from './crypto.js';
import { sanitizeUserDir } from './storage.js';

export class AuthManager {
  constructor(config, storage) {
    this.config = config;
    this.storage = storage;
    this.usersFile = path.join(config.systemDir, 'users.json');
    this.users = [];
    // 一次性邀请码（内存中即可，重启自动作废更安全）
    // code -> { code, type: 'new_member' | 'bind_device', targetUserId?, createdBy, expiresAt }
    this.invites = new Map();
    // 简易防爆破记录：key -> { count, lockedUntil }
    this.loginAttempts = new Map();
  }

  async init() {
    try {
      const raw = await fs.readFile(this.usersFile, 'utf8');
      const parsed = JSON.parse(raw);
      this.users = Array.isArray(parsed.users) ? parsed.users : [];
    } catch {
      this.users = [];
    }
    if (this.users.length > 0) {
      await this.storage.syncDirectoryReadme(this.users);
    }
  }

  async persist() {
    await fs.writeFile(this.usersFile, JSON.stringify({ users: this.users }, null, 2), {
      encoding: 'utf8',
      mode: 0o600
    });
    await this.storage.syncDirectoryReadme(this.users);
  }

  isInitialized() {
    return this.users.length > 0;
  }

  /**
   * 首次初始化管理员账号（仅在尚无任何用户时可用）
   */
  async setupAdmin({ name = '管理员', dir = 'admin', password, deviceName = 'Windows Desktop' }) {
    if (this.isInitialized()) {
      const err = new Error('系统已完成初始化，已关闭公开注册');
      err.statusCode = 403;
      throw err;
    }
    if (!password || password.length < 6) {
      const err = new Error('管理员密码长度至少为 6 位');
      err.statusCode = 400;
      throw err;
    }

    const safeDir = sanitizeUserDir(dir) || 'admin';
    const user = {
      id: `usr_${randomHex(6)}`,
      name: String(name).trim() || '管理员',
      dir: safeDir,
      role: 'admin',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
      devices: []
    };

    const { token, device } = this._attachDevice(user, deviceName);
    this.users.push(user);
    await this.storage.ensureUserDirs(user.dir);
    await this.persist();
    return { user: this.toPublicUser(user), token, device };
  }

  /**
   * 管理员生成一次性家庭成员邀请码（无虚拟配额参数，10 分钟有效）
   */
  createInvite(adminUser, { type = 'new_member', targetUserId = null, ttlMs } = {}) {
    if (type === 'new_member' && adminUser.role !== 'admin') {
      const err = new Error('仅管理员可生成新成员邀请码');
      err.statusCode = 403;
      throw err;
    }
    if (type === 'bind_device') {
      const target = targetUserId || adminUser.id;
      if (target !== adminUser.id && adminUser.role !== 'admin') {
        const err = new Error('无权为其他用户生成绑定码');
        err.statusCode = 403;
        throw err;
      }
      targetUserId = target;
    }

    const code = generateInviteCode();
    const expiresAt = Date.now() + (ttlMs || this.config.inviteTtlMs);
    const invite = { code, type, targetUserId, createdBy: adminUser.id, expiresAt };
    this.invites.set(code, invite);
    return invite;
  }

  /**
   * 家人扫码自助入驻（自定义昵称 + 可选自定义目录名/留空自动生成唯一短账号）
   */
  async redeemInvite({ code, name, customDir = '', password = '', deviceName = 'Android Phone' }) {
    const normalized = String(code || '').trim().toUpperCase();
    const invite = this.invites.get(normalized);
    if (!invite || invite.expiresAt < Date.now()) {
      this.invites.delete(normalized);
      const err = new Error('邀请码无效或已过期，请向管理员重新获取');
      err.statusCode = 400;
      throw err;
    }

    // 换机/新设备绑定已有账号
    if (invite.type === 'bind_device') {
      const user = this.users.find((u) => u.id === invite.targetUserId);
      if (!user) {
        const err = new Error('目标用户不存在');
        err.statusCode = 404;
        throw err;
      }
      this.invites.delete(normalized);
      const { token, device } = this._attachDevice(user, deviceName);
      await this.persist();
      return { user: this.toPublicUser(user), token, device };
    }

    // 新家庭成员自助创建账号与独立目录
    const displayName = String(name || '').trim();
    if (!displayName) {
      const err = new Error('请输入你的昵称');
      err.statusCode = 400;
      throw err;
    }

    let dirName = sanitizeUserDir(customDir);
    if (!dirName) {
      // 未自定义则自动生成唯一短账号作为目录名（如 u_8k3m9p）
      do {
        dirName = generateUserDirId();
      } while (this.users.some((u) => u.dir.toLowerCase() === dirName.toLowerCase()));
    } else if (this.users.some((u) => u.dir.toLowerCase() === dirName.toLowerCase())) {
      const err = new Error(`目录/账号名 "${dirName}" 已被占用，请更换或留空自动生成`);
      err.statusCode = 409;
      throw err;
    }

    const user = {
      id: `usr_${randomHex(6)}`,
      name: displayName,
      dir: dirName,
      role: 'member',
      passwordHash: password ? hashPassword(password) : '',
      createdAt: new Date().toISOString(),
      devices: []
    };

    // 立即销毁一次性邀请码
    this.invites.delete(normalized);

    const { token, device } = this._attachDevice(user, deviceName);
    this.users.push(user);
    await this.storage.ensureUserDirs(user.dir);
    await this.persist();

    // 自动写入一条欢迎笔记
    await this.storage.createNote({
      user,
      space: 'private',
      device: 'System',
      pinned: true,
      content: `欢迎 ${displayName}！这是你在极空间 Z2Pro 的专属私密空间（目录：\`/FileHelper/users/${dirName}\`），仅你自己可见。 #欢迎`
    });

    return { user: this.toPublicUser(user), token, device };
  }

  /**
   * 账号（目录名）+ 密码登录（带防爆破锁定）
   */
  async loginWithPassword({ account, password, deviceName = 'Desktop', ip = 'unknown' }) {
    const key = `${ip}:${String(account || '').toLowerCase()}`;
    const attempt = this.loginAttempts.get(key);
    if (attempt && attempt.lockedUntil > Date.now()) {
      const err = new Error('登录失败次数过多，请 15 分钟后再试');
      err.statusCode = 429;
      throw err;
    }

    const target = String(account || '').trim().toLowerCase();
    const user = this.users.find((u) => u.dir.toLowerCase() === target || u.name.toLowerCase() === target);
    if (!user || !user.passwordHash || !verifyPassword(password || '', user.passwordHash)) {
      const nextCount = (attempt?.count || 0) + 1;
      this.loginAttempts.set(key, {
        count: nextCount,
        lockedUntil: nextCount >= 5 ? Date.now() + 15 * 60 * 1000 : 0
      });
      const err = new Error('账号或密码错误');
      err.statusCode = 401;
      throw err;
    }

    this.loginAttempts.delete(key);
    const { token, device } = this._attachDevice(user, deviceName);
    await this.persist();
    return { user: this.toPublicUser(user), token, device };
  }

  /**
   * 校验 Bearer Token 并确认设备未被踢下线
   */
  authenticateToken(token) {
    const payload = verifyToken(token, this.storage.masterSecret);
    if (!payload || !payload.uid || !payload.did) return null;
    const user = this.users.find((u) => u.id === payload.uid);
    if (!user) return null;
    const device = (user.devices || []).find((d) => d.id === payload.did);
    if (!device) return null;
    device.lastSeenAt = new Date().toISOString();
    return { user, device };
  }

  /**
   * 本人修改昵称、设置密码或修改密码
   */
  async updateProfile(userId, { name, oldPassword, newPassword }) {
    const user = this.users.find((u) => u.id === userId);
    if (!user) return null;

    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (!trimmed) {
        const err = new Error('昵称不能为空');
        err.statusCode = 400;
        throw err;
      }
      user.name = trimmed.slice(0, 32);
    }

    if (newPassword !== undefined) {
      if (String(newPassword).length < 6) {
        const err = new Error('新密码长度至少为 6 位');
        err.statusCode = 400;
        throw err;
      }
      if (user.passwordHash && !verifyPassword(oldPassword || '', user.passwordHash)) {
        const err = new Error('原密码不正确');
        err.statusCode = 401;
        throw err;
      }
      user.passwordHash = hashPassword(String(newPassword));
    }

    await this.persist();
    return this.toPublicUser(user);
  }

  /**
   * 管理员删除家庭成员（默认保留该成员在极空间磁盘上的文件夹，防止误删珍贵资料）
   */
  async deleteUser(actor, targetUserId, { deleteFiles = false } = {}) {
    if (actor.role !== 'admin') {
      const err = new Error('仅管理员可删除家庭成员');
      err.statusCode = 403;
      throw err;
    }
    if (actor.id === targetUserId) {
      const err = new Error('不能删除当前管理员自身账号');
      err.statusCode = 400;
      throw err;
    }
    const idx = this.users.findIndex((u) => u.id === targetUserId);
    if (idx === -1) return null;
    const [removed] = this.users.splice(idx, 1);
    await this.persist();
    if (deleteFiles) {
      await fs.rm(path.join(this.config.usersRootDir, removed.dir), { recursive: true, force: true });
      await this.storage.rebuildIndex();
    }
    return removed;
  }

  /**
   * 踢出指定设备下线
   */
  async revokeDevice(actor, targetUserId, deviceId) {
    if (actor.id !== targetUserId && actor.role !== 'admin') {
      const err = new Error('无权操作他人设备');
      err.statusCode = 403;
      throw err;
    }
    const user = this.users.find((u) => u.id === targetUserId);
    if (!user) return false;
    const before = user.devices.length;
    user.devices = user.devices.filter((d) => d.id !== deviceId);
    if (user.devices.length !== before) {
      await this.persist();
      return true;
    }
    return false;
  }

  async listUsersWithUsage() {
    const list = [];
    for (const u of this.users) {
      const usedBytes = await this.storage.getUserUsedBytes(u.dir);
      list.push({
        ...this.toPublicUser(u),
        usedBytes
      });
    }
    return list;
  }

  _attachDevice(user, deviceName) {
    const device = {
      id: `dev_${randomHex(5)}`,
      name: String(deviceName || 'Unknown Device').slice(0, 48),
      createdAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString()
    };
    user.devices.push(device);
    const token = signToken({ uid: user.id, did: device.id, dir: user.dir, role: user.role }, this.storage.masterSecret);
    return { token, device };
  }

  toPublicUser(u) {
    return {
      id: u.id,
      name: u.name,
      dir: u.dir,
      role: u.role,
      hasPassword: Boolean(u.passwordHash),
      createdAt: u.createdAt,
      devices: u.devices
    };
  }
}
