# 部署指南

ALMA · 母校星球 是标准 Node.js + SQLite 应用（前端静态产物由 Express 托管），单进程即可运行。

## 方式一：Render 一键部署（推荐，免费层）

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/KINGKAZMAX/alma-globe)

1. 点击上方按钮，登录 Render（可选用 GitHub 账号）
2. 确认服务名，点 **Apply** —— Docker 镜像构建时会自动下载 67.4 万所学校数据库（GitHub Release 资产）
3. 约 5-8 分钟后即可通过 `https://<服务名>.onrender.com` 访问

> 免费层限制：15 分钟无访问会休眠（首次打开慢 ~30 秒）；**SQLite 写入不持久**（重新部署会回到初始数据）——演示用途没问题。要持久化：在 Render 控制台给服务挂一块 Disk（挂载到 `/app/server/data`）。

## 方式二：Fly.io / 任何 Docker 宿主

```bash
docker build -t alma-globe .
docker run -p 3001:3001 alma-globe
```

自定义数据库版本：`docker build --build-arg ALMA_DB_URL=<其他 Release 下载地址> .`

## 方式三：本机/VPS 直接运行

```bash
npm install --prefix server && npm install --prefix client
npm run build                      # 构建前端
curl -L https://github.com/KINGKAZMAX/alma-globe/releases/download/data-v1/worldcampus.db.gz | gunzip > server/data/worldcampus.db
PORT=3001 npm start                # http://localhost:3001
```

## 重新生成/更新数据

数据库由数据管线生成（详见 README「数据说明」）：`npm run fetch:schools && npm run fetch:schools:osm && npm run import:schools`，生成后可 `gh release create` 上传新版本并更新 Dockerfile 中的 `ALMA_DB_URL`。

## 演示账号

内置演示用户均为虚构（如 陈晓禾 / Emma Carter / 田中悠介）。本地演示运行 `npm run seed` 即可生成，默认密码以脚本运行输出为准；**生产环境请先设置 `SEED_PASSWORD` 环境变量再执行 seed**，避免任何人用默认密码登录演示账号。也可以直接注册新账号。

## 启用 GitHub Actions CI（可选）

仓库已附 CI 配置模板 `docs/ci.workflow.yml`（前端 TS 检查+构建、后端语法检查）。因 gh OAuth 默认无 workflow 权限，启用方式：

```bash
gh auth refresh -s workflow   # 浏览器授权一次
mkdir -p .github/workflows && mv docs/ci.workflow.yml .github/workflows/ci.yml
git add .github && git commit -m "ci: 启用 CI" && git push
```
