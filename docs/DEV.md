# 开发说明（给以后的自己 / 新会话）

插件的两半、数据链路、几个容易再踩的坑。看完这一页就能改。

## 两个文件就是全部

| 文件 | 跑在哪 | 干什么 |
|---|---|---|
| `index.js` | DSH Host（Node） | 只读扫 `$DSH_HOME`，给出三条 HTTP 路由；不写任何插件数据（除了偏好文件） |
| `client.js` | 浏览器 | 单文件 ESM，用 DSH 运行时给的 `h()` 渲染总览 / 月视图 / 时间轴 / 日回顾，注册进设置页、主面板、右侧栏 |
| `locale/*.json` | 两边 | 插件在市场里的名称 / 描述；界面文案在 `client.js` 顶部自带的 `ZH`/`EN` 字典里 |

`client.js` 用 `window.__ModuleLoader__.load({ id, factory })` 注册，`factory` 里 `require('react')`；
`apply(ctx)` 里往 `ctx.slots` 注册：`settings.section`（设置页）、`main` + `sidebar.panellist`（左栏图标 → 主区域）、
`sidebar.right.pane.tab`（右侧栏标签页）。三个入口共用同一个 `App`，靠 `mode`（`settings` / `panel` / `sidebar`）区分宽度。

## 数据从哪来

Host 只读三处，全部在 `$DSH_HOME`（默认 `~/.dsh`）下：

| 来源 | 用途 |
|---|---|
| `storages/workspace.json` | 工作区注册表、会话归属、已归档 id |
| `storages/session_projcache/sessions/*.json` | 每个会话折叠后的投影：标题、轮次、耗时、token、`subagentCatalog` |
| `sessions/<编码后的 cwd>/<会话 id>/session.v4.jsonl.zstd` | 会话日志（多帧 zstd），只为拿「哪天有活动」、日志头里的 `origin` / `parentSession`、`turns`（每轮起止分钟 / provider / model / 提问前 80 字） |

三条路由（都要过 `connection.admit()` 或同源 `x-workspace-insight: 1` 头）：

| 路由 | 内容 |
|---|---|
| `GET /workspace-insight/data` | 总览：工作区 → 会话列表、统计、趋势 |
| `GET /workspace-insight/activity` | 日活跃索引：`records`（天 / 工作区 / 会话）、会话元信息（含 `turns`）、范围 |
| `GET/POST /workspace-insight/prefs` | 唯一的写：`{"defaultTab": "overview"|"month"|"timeline"|"day"}` → `$DSH_HOME/workspace-insight/prefs.json` |

日活跃索引按文件 `size+mtime` 增量缓存到 `$DSH_HOME/cache/workspace-insight/session-days.v5.json`。`files[路径]` 每项带
`days` 和 `turns`，`turns[day] = [[起分钟, 止分钟, provider, model, 提问前80字, 轮内模型数], …]`，分钟是当地 0..1440。
换字段就要把版本号 +1（否则老缓存会被当成新格式读）。0.3.0 从 v4 升到 v5 时，旧缓存会被忽略并全量重扫一次（本机 747 会话约 13 秒）。

## 三个必须记住的坑

**会话 id 有两种形态，不能互相转换。** 投影缓存的文件名就是会话 id：
顶层会话是 `session-<uuid>`，**子代理会话是裸 `<uuid>`**。不要给裸 id 补前缀——那会造出一个
Session Controller 不认识的 id，`openSession` 抛错，用户看起来像「点了打开却停在别的对话上」。

**子代理的父子关系只有一个来源。** 子会话自己的投影里没有父字段，只有日志头有
（`origin: "subagent"` + `parentSession`）。Host 用两条路拿：父会话投影里的 `subagentCatalog`
（便宜），以及日索引扫日志头时的 `parentSession`（权威，覆盖老格式日志）。

**计数口径是「用户开的对话」。** 一切数字都先顺着 `parentId` 找到顶层会话再去重：
`rootSessions` / `subagents` / 月视图段宽和日期角标 / 时间轴每格 / 今日热力 / 环比。
列表仍然**列出**子代理（缩进 + `↳`），只是不单独计数。

**提问与 API 有两个坑。** `user/message` 里只有 `data.source.kind === "user"` 是你打的字，其余（`agent-instructions` / `runtime-context` / `skill-catalog` 等）是系统注入——一条提问会带出 5–6 条，不过滤就会把系统提示当成用户提问。provider / model 也不是每轮都有：`request/header` 只在请求配置变化时落盘，所以没有它的轮次**继承本会话上一次的 provider/model**（见 `closeTurn` 里的 `lastProvider`），别改成空，否则大部分段会变成「渠道未知」。

## 颜色怎么定的

- 工作区身份色：`columnColorsFor`（月视图/时间轴）和 `overviewColors`（总览）用同一套规则——
  按最近活跃分 4 段、段内排序，取 `hsl(i*137.508, 62%, 52%)`。所以同一个工作区在三个视图里同色。
- 星期几 7 色：`WEEK_PALETTE`，月视图的列带、日期数字、时间轴日期列都用它。
- 今日热力：只有它用绿色 `HEAT`，不和身份色混。
- 深浅：`color-mix(in srgb, <色> N%, transparent)`，N 随「今天动过 / 没动」和「悬停 / 不悬停」变。

## 改完怎么生效

| 改了 | 生效方式 |
|---|---|
| `client.js` | 保存后 DSH 自动重建 client bundle，**`Ctrl/Cmd + Shift + R` 硬刷新** |
| `index.js` | 设置 → 插件里把 `include:workspace-insight` 关掉再打开（或重启 DSH） |
| `package.json` / `cordis.patch.yml` | 重新装一次插件（桌面版「添加插件」），或重启 |

## 测试

```sh
node tests/run.mjs            # 9 条：谱系 / 总览 / 月视图+时间轴 / Host 偏好 / 默认视图 / 轮次 / 日回顾
node tests/data-audit.mjs     # 手动，只读扫真实 ~/.dsh（约 1–2 分钟）
```

细节见 [tests/README.md](../tests/README.md)。测试直接读当前工作区里的 `client.js` / `index.js`，不发 npm 包。

### 日回顾的缩放（2026-12-11）

- `Ctrl/⌘ + 滚轮` 纵向放大画布：最小 1×、**无上限**，每格 ×1.2，锚在指针所在时刻；普通滚轮只滚动。
- 画布高 `Math.round((compact ? 520 : 960) × zoom)`，可视区固定 960（窄版 520）+ `overflowY:auto`，工作区表头在滚动容器里 `position:sticky` 吸顶（和画布同宽，不会跟列错位）。
- 刻度：`dayTickStep()` 从 `5/10/15/30/60/120/180/360/720` 分钟里挑第一个「间距 ≥ 44px」的档，`dayTicks()` 出刻度；1× 两小时一格。
- 段的比例语义没变（`段高 = 真实时长 / 1440 × 画布高`，最小 2px）——放大只是让像素变大，竖排小字才有位置。
- 纯函数 `dayTickStep` / `dayTicks` 在 `tests/dayview.test.mjs` 里有断言；`DayView` 的 zoom 在第 4 个 state，测试用「种 hookState」的方式模拟 4×。
- 想肉眼验收：`node promo/qa/dayzoom-preview.mjs` 生成静态预览（真实 DayView 渲染成 HTML，1×/4×/8×/16× 四段），再用本机 Chrome/Edge `--headless=new --screenshot` 截 `promo/qa/dayzoom-preview.png`。

## 发布

版本号在 `package.json` + `CHANGELOG.md` + 一条 git tag（`vX.Y.Z`，轻量 tag）。

**首选：Trusted Publishing（已配置，2026-12-14）** —— npmjs.com → `dsh-workspace-insight` → Settings → Trusted publishing：GitHub Actions / owner `stone-beka` / repo `dsh-workspace-insight` / workflow `publish.yml` / environment 空（npm trust id `0f3fcc49-8b39-4381-b91a-6616d687fa4c`，权限 publish + stage publish）。所以正常发版只要推 tag：

```sh
git tag vX.Y.Z && git push origin main && git push origin vX.Y.Z
```

`publish.yml` 用 `id-token: write` + Node 24 / npm 11 自动换 OIDC 短时凭据并 `--provenance`，不需要 `NPM_TOKEN` secret（env 里的空 token 已移除）。推完在 Actions 里看 `publish` 是否绿。配 TP 之前推 tag 会 `ENEEDAUTH`——0.3.1 第一次推 tag 就是这么失败的，后来手动发 + 补配 TP。

**兜底：真实控制台手动发**（0.3.1 在 2026-12-14 就是这么发出去的）——账号 2FA 是 security key：

1. 终端里 `npm login --auth-type=web`，打开打印的 URL 用安全密钥登录；`npm whoami` 应返回 `stone-beka`（`.npmrc` 里旧 token 可能已失效，`E401` 别再依赖它）。
2. `npm publish --access public` —— 必须真 TTY（用户可见的终端），别重定向输出、别隐藏窗口；拿不到 TTY 会 `EOTP`。
3. 出现 `Authenticate your account at: …` / `Press ENTER to open in the browser…` 时回车，在浏览器用 Windows Hello 批准发布。批准后 CLI 立刻回 `+ dsh-workspace-insight@X.Y.Z`，但 registry 可能还要 30–60 秒才出现。
4. 用 `npm view dsh-workspace-insight versions dist-tags` 或直接查 `https://registry.npmjs.org/dsh-workspace-insight` 确认；脚本轮询 `/-/v1/done?authId=` 走不通。
5. GitHub Release：`gh release create vX.Y.Z --title "…" --notes-file docs/release-notes-X.Y.Z.md out\packages\dsh-workspace-insight-X.Y.Z.tgz`（tarball 用 `pnpm pack --pack-destination out\packages` 生成，`*.tgz` 已被 gitignore）。

手动发之后可以顺手 `npm trust github dsh-workspace-insight --file publish.yml --repo stone-beka/dsh-workspace-insight --allow-publish -y` 把 TP 配上（需要已登录 + 可能再按一次安全密钥）。

## 别做

- 不要把宣传片 / 封面提交进 git（`docs/launch/promo.mp4` 等已在 `.gitignore`，走 Release 附件）。
- 不要用 `zlib.zstdDecompressSync(整份文件)` 处理会话日志再写回——那是多帧 zstd，只会取到第一帧，
  写回去会把正文清空。
- 不要给裸会话 id 补 `session-` 前缀。
- 桌面版每次启动的本地端口不同，所以**别用 localStorage 存设置**（跨端口就丢）。
