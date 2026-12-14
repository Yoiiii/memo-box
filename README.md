# ZDrop · 极空间 Z2Pro 家庭多账号 AI 文件传输助手

## 特性一览
- **纯文件落盘**：所有聊天记录与笔记以单条独立 `.md`（含 YAML 元数据）+ 原始附件存储在极空间 `/FileHelper` 目录，零并发冲突，脱离 App 也能直接查看。
- **纯客户端公网隐身**：无 Web 登录首页，浏览器直接访问域名返回空白 `404`；支持客户端专属握手密钥（`ZDROP_CLIENT_SECRET`）。
- **家庭多账号隔离与自助入驻**：无公开注册，管理员一键生成一次性邀请码，家人扫码自助填昵称并自定义/自动生成唯一账号目录（`/users/<dir>`），另设可选 `/shared` 家庭共享空间。
- **多大模型 API 管理池 + 限额自动切换**：管理员后台可添加任意多个 OpenAI 兼容模型（AES-256-GCM 加密存储），随时一键切换主模型，遇到 `429 限流 / 余额不足 / 超时 / 5xx` 自动无缝 Fallback 到备用模型；支持绝密笔记（`noAI`）永不发送给外部模型。

## 本地快速运行与测试（Node.js 22+）
```bash
cd server
npm test     # 运行全链路端到端自动化测试
npm start    # 本地启动服务（默认 http://0.0.0.0:8787）
```

## 极空间 Z2Pro (ARM64) 部署步骤
1. 复制 `.env.example` 为 `.env`，填写 `ZSPACE_DATA_PATH`、`ZDROP_CLIENT_SECRET` 和 `CF_TUNNEL_TOKEN`。
2. 在 Cloudflare Zero Trust 后台创建 Tunnel，将你的自有域名（如 `note.yourdomain.com`）映射到 `http://zdrop-server:8787`。
3. 在极空间 Docker 中导入本目录并启动：
   ```bash
   docker compose --profile tunnel up -d --build
   ```
4. 首次打开客户端连接你的域名，完成管理员账号初始化（初始化后永久关闭公开注册）。
