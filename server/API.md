# ZDrop 后端 API 契约文档 (v1)

> 所有非 `/api/*` 与 `/ws` 路径均返回空白 `404`。
> 若服务端配置了 `ZDROP_CLIENT_SECRET`，除 `/api/health` 外的所有请求必须携带 Header：`X-ZDrop-Client-Secret: <secret>`。
> 登录后所有业务接口需携带 Header：`Authorization: Bearer <token>`（或 query `?token=<token>`）。

## 1. 系统与鉴权
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` | `/api/health` | 健康检查，返回 `{ ok, initialized, disk }` |
| `POST` | `/api/setup` | 首次初始化管理员（仅无用户时可用）`{ name, dir, password, deviceName }` |
| `POST` | `/api/auth/login` | 账号/目录名 + 密码登录（防爆破锁定）`{ account, password, deviceName }` |
| `POST` | `/api/auth/join` | 家人扫码/输码自助入驻 `{ code, name, customDir?, password?, deviceName }` |
| `POST` | `/api/auth/invites` | 生成 10 分钟一次性邀请码（`type: "new_member" \| "bind_device"`） |
| `GET` | `/api/me` | 获取当前用户信息、本机设备、个人已用字节数、物理盘真实剩余空间 |
| `PATCH` | `/api/me` | 修改本人昵称、首次设密码或改密 `{ name?, oldPassword?, newPassword? }` |
| `GET` | `/api/users` | 【管理员】全部家庭成员列表及各自真实已用字节数 |
| `DELETE` | `/api/users/:userId` | 【管理员】删除成员（默认保留其极空间文件；加 `?deleteFiles=true` 同时清理文件） |
| `DELETE` | `/api/users/:userId/devices/:deviceId` | 踢出指定设备下线（旧 Token 立刻失效并断开 WS） |
| `POST` | `/api/admin/reindex` | 【管理员】扫描极空间 `/FileHelper` 目录一键重建内存索引 |

## 2. 笔记与消息记录
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` | `/api/notes` | 查询记录，支持 `?space=private\|shared&type=&tag=&pinned=&q=` |
| `GET` | `/api/notes/sync` | 增量同步 `?since=<ISO时间>&space=private&includeShared=true` |
| `GET` | `/api/tags` | 获取当前空间全部标签及计数 `?space=private\|shared` |
| `POST` | `/api/notes` | 新建记录 `{ space, content, device?, type?, pinned?, noAI?, attachments? }` |
| `PATCH` | `/api/notes/:id` | 编辑正文、勾选待办、置顶、切换 `noAI` |
| `DELETE` | `/api/notes/:id` | 删除记录 |

## 3. 文件上传与 Range 流式预览/下载
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `POST` | `/api/files` | 小文件直传（Body 为二进制流，Header 带 `X-Filename`, `X-Space`, `X-Device`, `X-Note-Content`, `X-No-AI`） |
| `POST` | `/api/uploads/init` | 大文件分片上传初始化 `{ space, filename, mime, totalSize, totalChunks }` |
| `PUT` | `/api/uploads/:uploadId/:chunkIndex` | 上传第 `chunkIndex` 片（单片最大 32MB，直接流式写盘） |
| `POST` | `/api/uploads/:uploadId/complete` | 合并分片并自动创建对应记录 `{ content?, device?, noAI? }` |
| `GET` | `/api/files/:relPath` | 隔离下载与在线预览（支持标准 `Range: bytes=start-end` 返 `206`，加 `?inline=1` 在线预览图片/PDF/视频） |

## 4. 多模型 AI 网关与智能能力
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` | `/api/ai/providers` | 获取全部已配置大模型（API Key 已脱敏）及当前激活主模型 |
| `POST` | `/api/ai/providers` | 【管理员】添加 OpenAI 兼容模型 `{ name, baseUrl, apiKey, model, capabilities, priority, enabled }` |
| `PATCH` | `/api/ai/providers/:id` | 【管理员】更新模型配置/优先级/开关 |
| `DELETE` | `/api/ai/providers/:id` | 【管理员】删除模型渠道 |
| `PATCH` | `/api/ai/settings` | 【管理员】一键切换主模型 `{ activeProviderId?, autoFallback?, autoEnrich? }` |
| `POST` | `/api/ai/providers/:id/test` | 【管理员】测试指定模型连通性与延迟 |
| `POST` | `/api/ai/notes/:id/enrich` | 自动摘要与打标签（回写 `.md`；绝密 `noAI` 返 `403`） |
| `POST` | `/api/ai/notes/:id/vision` | 多模态图片/发票 OCR 识图（自动路由到 `vision` 能力模型；绝密 `noAI` 返 `403`） |
| `POST` | `/api/ai/ask` | `@AI` 私有知识库问答 `{ question, includeShared?, preferredProviderId? }` |
| `POST` | `/api/ai/chat` | 通用多模型代理 `{ messages, capability?, preferredProviderId?, temperature? }`（自动享受 429 Fallback） |

## 5. 实时推送 WebSocket
- 地址：`wss://<domain>/ws?token=<token>`（同时带 `X-ZDrop-Client-Secret`）
- 推送事件：`connected`、`note.created`、`note.updated`、`note.deleted`
