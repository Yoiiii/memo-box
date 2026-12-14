# 适配极空间 Z2Pro (ARM64) 与 x86_64 的极简零依赖镜像
FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY src ./src

ENV NODE_ENV=production
ENV PORT=8787
ENV ZDROP_DATA_DIR=/data/FileHelper

EXPOSE 8787

VOLUME ["/data/FileHelper"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1

CMD ["node", "src/server.js"]
