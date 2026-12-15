# 咖啡手账 · Coffee Journal

[中文](#中文) · [English](#english)

## 中文

一本保存在浏览器里的个人咖啡手账。可以在手机上快速记一杯，在电脑上查看时间线、冲煮日历和豆库余量。前端无需构建，既可以部署为静态 PWA，也可以配合本机 Node.js 服务保存多份备份。

### 启动

在项目根目录使用 Node.js 22 或更新版本运行以下命令。启动服务无需安装依赖。

```sh
npm start
```

打开 [本机手账](http://localhost:8080)。端口由 `PORT` 指定，默认 8080。服务只监听 IPv4 回环地址，供本机单人使用。

纯静态预览也可以用 `python3 -m http.server 8080 --bind 127.0.0.1`。GitHub Pages 直接发布仓库根目录即可，保留 `.nojekyll`。静态站点隐藏本机备份面板，仍可导入导出 JSON。首次联网访问并完成 Service Worker 安装后，核心页面、图表、二维码和器具图标可离线使用。PWA 需要 HTTPS 或 localhost。

### 记录与回顾

- **手账**按日期合并冲煮和探店。按类别筛选或搜索豆名、店名、笔记和风味。点卡片打开详情，左滑可编辑或删除。右侧或下方显示本周与之前 11 周的冲煮日历。
- **记一杯**支持只填饮品名称，或选豆后切换到详细模式。可复制上次参数，使用手冲分段计时、浸泡倒计时、意式和冷萃表单，记录五维品鉴、风味和心情。
- **豆库**管理豆子、冲煮器具和磨豆机。烘焙后 0–7 天显示养豆期，8–45 天为最佳赏味期，超过 45 天提示尽快喝完。器具和磨豆机可以归档。
- **探店**记录门店、出品、价格、多张照片与评分，可提取分享文本里的店铺信息并生成分享卡片。
- **统计和产地地图**提供五维均值、连续天数、杯数排行、评分趋势、器具分布、风味词典与产地分组。未填的评分不算作零分。

### 数据与升级

原有 IndexedDB 数据库名仍是 `coffee-journal`。新版直接读取原 localForage 建立的五张表，只补建缺失的表。请在原浏览器和原站点地址使用。协议、主机或端口不同，浏览器就会使用独立存储，`localhost` 与 `127.0.0.1` 也不同。换地址或设备前，在原站点的设置页导出 JSON，再去新站点导入。清除站点数据会丢失未备份的手账。

冲煮和库存写入同一个 IndexedDB 事务。修改时从库里读取旧记录并回补，再扣除新用量。余量最低为零，库存耗尽时自动标记喝完。新记录有 `deducted` 字段，保存实际扣减克数。原记录没有这个字段时按旧粉量回补。未关联豆子或没填粉量的快速记录不扣库存。

导出包括豆子、冲煮、器具、磨豆机、探店及照片，不包含服务密钥和外观偏好。导入兼容没有 `visits` 的老版文件。导入和恢复会校验结构与重复 ID，确认后整本替换，写入失败会回滚。恢复前如需保留当前内容，请先导出。

### 本机备份

用 `npm start` 打开的设置页有「本机备份」。点击「立即备份」会在电脑上新增一个含照片的明文 JSON 文件。默认目录为 `~/.coffee-journal/backups/`，可用 `COFFEE_BACKUP_DIR` 指定其他非公开目录。单次请求上限 64 MiB，超过时请使用浏览器 JSON 导出。没有定时上传、跨设备同步或自动清理。清空手账不会删除磁盘备份，要移除旧备份可在目录里管理文件。

| 方法与路径 | 功能 |
| --- | --- |
| GET /api/backups | 返回备份编号与创建时间 |
| POST /api/backups | 校验并写入新快照，临时文件写完后再改名 |
| GET /api/backups/:id | 读取指定快照 |

接口要求请求头 `X-Coffee-Journal: 1`，写入使用 `application/json`。接口不进离线缓存。服务没有账号或多用户隔离，勿通过公网或共享代理暴露。

### 可选联网功能

设置页可选择智谱、通义千问、OpenAI 或 Gemini，模型名可自行填写。识别会把压缩照片和提示发送给选定服务，结果只回填表单。官网搜索可选择 Tavily 或博查，按店名查询。密钥存储于当前浏览器的 localStorage，调用时由浏览器直接发送给对应服务商。默认字体和图标使用本地资源，主动选择霞鹜文楷时从 jsDelivr 加载。

### 代码结构

| 路径 | 职责 |
| --- | --- |
| `index.html`、`js/app.js` | 应用外壳、Hash 路由、按页面加载模块 |
| `js/pages/` | 时间线、库、豆子表单、冲煮、探店、地图、统计、设置 |
| `js/ui/` | 对话框、图表与计时器清理、风味轮、照片识别交互、分享卡 |
| `js/domain/` | 库存规则、前后端共用备份校验、地图和风味数据 |
| `js/store.js` | IndexedDB 建表、事务、快照与恢复 |
| `js/services/` | 备份客户端、图片压缩、模型请求与店铺查询 |
| `server/` | 本机 HTTP 服务、静态资源和备份接口 |
| `css/`、`art/`、`methods/` | 样式、原创 SVG 插画、器具图 |
| `vendor/` | 自托管的 Chart.js、qrcode-generator、Font Awesome 与许可证 |
| `sw.js`、`manifest.json` | 离线缓存和 PWA 配置 |

### 开发验证

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

如已安装 Chromium，可用 `CHROME_PATH` 指向可执行文件。浏览器测试使用独立环境和临时备份目录，模拟模型响应，无需真实密钥。更新第三方资源后用 `node scripts/vendor.js` 重新生成静态文件。新增离线资源时同步更新 `sw.js` 的清单和缓存版本。

## English

Coffee Journal is a local-first PWA for brews, café visits, tasting notes and bean inventory. Search the timeline, follow the 12-week brew calendar, explore origins and reuse brew recipes.

Run `npm start` with Node.js 22+ and open [localhost:8080](http://localhost:8080). No build or runtime dependency installation is required. Static hosting, including GitHub Pages at the repository root, supports the full journal with JSON import/export. The optional Node server adds manual, versioned backups on the same computer.

The browser uses the original `coffee-journal` IndexedDB stores. Stay on the same origin to see existing data. Export JSON before changing browsers, hosts or ports. Restoring a validated snapshot replaces all five collections in one transaction. Inventory updates and brew edits also commit together.

Local snapshots include photos and are stored as plain JSON in `~/.coffee-journal/backups/` by default. Set `COFFEE_BACKUP_DIR` to change the directory. Each request is limited to 64 MiB. Browser resets leave disk snapshots intact. The loopback service is intended for a single local user. Keep it off public networks.

Optional recognition and website search send photos or shop queries directly to the configured provider. Keys are stored in browser localStorage and excluded from snapshots. Run `npm ci` and `npm test` for storage and API tests, then `npx playwright install chromium` and `npm run test:browser` for isolated browser tests.
