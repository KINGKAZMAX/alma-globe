# ALMA · 母校星球

在 3D 地球上点亮你就读过的每一所学校：登记届别、写下校园故事，与全世界的校友连成一张关系网。

## 功能

- **地球可视化**：全球数十万所学校（数据来自 [Wikidata](https://www.wikidata.org)）按类型着色标注在 3D 地球上（globe.gl / three.js，夜景地球 + 大气光晕 + 星空）
- **点亮学校**：注册后搜索自己的学校（支持中文/英文/本地语言名），登记届别、身份、起止年份
- **求学轨迹**：登记 2 所以上学校后，地球上自动生成你的跨校弧线，个人主页可「重播」
- **校园故事**：为任意一段经历写下故事，永久保留在这所学校的页面下
- **校友关系**：学校面板查看历届校友，点击查看 TA 的轨迹与故事

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vite + React + TypeScript + globe.gl + three.js |
| 后端 | Node.js + Express + better-sqlite3 |
| 数据 | Wikidata SPARQL（构建期拉取，本地缓存） |

## 开发

```bash
# 1. 安装依赖
npm install --prefix server && npm install --prefix client

# 2. 拉取全球学校数据（QLever 实时查询 Wikidata 全量镜像，约 10 分钟，可断点续传）
npm run fetch:schools

# 3. 导入 SQLite + 生成前端点层数据
npm run import:schools

# 4. 生成演示用户（可选；默认密码见脚本输出，可用 SEED_PASSWORD 覆盖）
npm run seed

# 5. 启动（两个终端）
npm run server   # API → http://localhost:3001
npm run client   # 前端 → http://localhost:5173
```

生产部署：`npm run build` 后由后端直接托管 `client/dist`，单进程即可运行（`PORT=xxx npm start`）。

## 安全与限制

面向公开演示场景已内置的基础防线：

- **接口限流**：按 IP 计数的内存限流中间件——登录/注册 15 分钟窗口最多 10 次（防爆破，超限返回 429 + `Retry-After`）；写接口（点亮/留言/故事等）每分钟最多 30 次（防刷屏）
- **登录态令牌 30 天过期**：随机 token 在服务端只存 SHA-256 摘要（不落明文），签发时固定 30 天有效期，过期自动失效，签发时顺带清理过期 token
- **错误脱敏**：异常统一由全局错误处理器兜底，客户端只收到简短错误信息（不含堆栈等内部细节），完整错误仅打印在服务端日志

已知限制（演示定位，请勿存放真实敏感数据）：SQLite 单文件无副本；账号无邮箱/手机绑定，不支持找回密码；内容对所有人公开可写。

## 性能：轻量两级渲染

67 万学校点不可能全量渲染，采用两级策略（自动切换，无需配置）：

- **远视角（总览）**：按 0.5° 网格聚合的点层（`points/overview-*.json`，单类型仅 24-172KB，为全量的 1/20~1/40），点击总览点即放大进入该区域
- **近视角（明细，alt<0.85）**：自动按当前视野调用 `GET /api/schools/bbox` 拉取范围内学校（上限 6000 所），移出视野/缩小则回到总览（带滞回防抖）

## 数据说明

- **Wikidata（59 万所，全球）**：`scripts/fetch-schools-qlever.mjs` 通过 [QLever](https://qlever.dev)（Wikidata 全量镜像，对 `P279*` 递归子类查询极快）拉取 6 个类型根（大学/学院/中学/小学/幼儿园/学校的完整子类树，共 2032 个类型 QID）下所有带坐标的学校，按 QID 区间分块、断点续传，含中/英/本地名与国家 ISO；官方 WDQS 端点做同样查询会超时，仅用于生成类型子类树映射（`scripts/fetch-schools.mjs` 的第一步）
- **OpenStreetMap（重点大中华区）**：`scripts/fetch-schools-osm.mjs`（`npm run fetch:schools:osm`）通过 Overpass API 采集港澳台+中国大陆的 `amenity ∈ school/university/college/kindergarten`，中文名按模式智能分桶（「实验中学→中学」「國小→小学」等），自适应细分防超时、多镜像轮换、断点续传。Wikidata 在大中华区覆盖薄弱，OSM 恰好互补
- **Google Maps（可选）**：`scripts/fetch-schools-google.mjs`（`npm run fetch:schools:google`，需 `export GOOGLE_MAPS_API_KEY=...`，Places API 为计费服务且条款限制数据缓存时长，长期入库请自行评估合规；默认只跑港澳台小区域控制费用）
- `data/schools.jsonl` 为原始缓存（增量追加，Wikidata 行 qid=Q*，OSM 行 qid=O*，Google 行 qid=G*）；导入时按类型优先级去重，并做跨源地理去重（OSM/Google 与 Wikidata 同名且相距 <300m 视为同一所）
- 学校存于 `server/data/worldcampus.db`；前端点层在 `client/public/points/*.json`（大学+学院默认加载，其余按需懒加载）
- 类型桶按优先级去重：大学 > 学院 > 高中 > 中学 > 初中 > 小学 > 幼儿园 > 学校
- 种子用户均为虚构，仅用于演示效果
