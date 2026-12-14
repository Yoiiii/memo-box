import path from 'node:path';

export function loadConfig(overrides = {}) {
  const dataDir = path.resolve(overrides.dataDir || process.env.ZDROP_DATA_DIR || './data/FileHelper');
  return {
    port: Number(overrides.port ?? process.env.PORT ?? 8787),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    dataDir,
    systemDir: path.join(dataDir, '.system'),
    usersRootDir: path.join(dataDir, 'users'),
    sharedDir: path.join(dataDir, 'shared'),
    // 客户端隐身握手密钥（部署时通过环境变量配置，与客户端一致；留空则仅开发模式跳过）
    clientAppSecret: overrides.clientAppSecret ?? process.env.ZDROP_CLIENT_SECRET ?? '',
    // 服务端主密钥（用于签发 Token 与 AES-256-GCM 加密大模型 API Key）
    masterSecret: overrides.masterSecret ?? process.env.ZDROP_MASTER_SECRET ?? '',
    // 磁盘低空间预警红线（默认 5GB，单位字节）
    minFreeBytes: Number(overrides.minFreeBytes ?? process.env.ZDROP_MIN_FREE_BYTES ?? 5 * 1024 * 1024 * 1024),
    // 单次最大上传文件大小（默认 500MB）
    maxUploadBytes: Number(overrides.maxUploadBytes ?? process.env.ZDROP_MAX_UPLOAD_BYTES ?? 500 * 1024 * 1024),
    // 邀请码有效期（默认 10 分钟）
    inviteTtlMs: Number(overrides.inviteTtlMs ?? 10 * 60 * 1000)
  };
}
