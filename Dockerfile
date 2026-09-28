# ---------- 阶段一：构建前端 ----------
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# ---------- 阶段二：运行时 ----------
FROM node:22-alpine
WORKDIR /app/server
# better-sqlite3 原生编译依赖
RUN apk add --no-cache python3 make g++ curl
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ ./
# 构建期下载数据库 Release 资产（67.4 万所学校，gzip 51MB）
ARG ALMA_DB_URL=https://github.com/KINGKAZMAX/alma-globe/releases/download/data-v1/worldcampus.db.gz
RUN mkdir -p data && curl -sL "$ALMA_DB_URL" | gunzip > data/worldcampus.db
# 前端产物（vite build 已把 public/points 拷入 dist）
COPY --from=client-build /app/client/dist /app/client/dist
ENV PORT=3001 NODE_ENV=production
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -sf http://localhost:$PORT/api/stats || exit 1
CMD ["node", "src/index.js"]
