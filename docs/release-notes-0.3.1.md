## 0.3.1 — 日回顾：昨天用了哪个工作区、哪个 API

新增 **「日回顾」** 视图，回答一个问题：**「我昨天到底用了哪个工作区、哪个 API，为什么开那几轮对话？」**

### 日回顾怎么看

- **竖轴 = 一天 0–24 点**（左侧时间轴，0 点在顶、24 点在底）；**第一行是工作区表头**，一个工作区一列，列底铺该工作区身份色的淡底。
- **列内每一轮对话 = 一段**：起点是提问时刻，终点是这一轮跑完（`turn/start` → `turn/end`），高度按真实时长；空档不画。
- **颜色 = provider（渠道）**；段上用**横排粗体**写这一轮提问的开头，按列宽省略号截断，段太短就不显示（悬停看全文）。
- 同一工作区并行的多轮自动分道（最多 3 道）。`Ctrl / ⌘ + 滚轮`纵向放大画布（最小 1×、无上限），放大后短轮也能放下字，刻度跟着变细。
- 顶部：前一天 / 今天 / 后一天 / 日期选择器；摘要卡（对话 / 轮次 / 工作区 / 活跃时长）；provider 图例。
- 下方「当天轮次」列表按时间正序，点段或点行都能打开那个对话。空日期显示空态，不会自动跳日期。

### 数据与口径

- 日索引缓存升级到 **v5**：每个会话每一天新增 `turns`（起止分钟 / provider / model / 提问前 80 字 / 轮内模型数）。旧 v4 缓存会被忽略并全量重扫一次。
- 实测本机 747 个会话 / 约 405 MB 日志：全量重扫约 13 秒，之后按 size+mtime 增量。
- 提问只认 `user/message` 里 `source.kind === "user"` 的一条（一条提问会附带 5–6 条系统注入）；没有 `request/header` 的轮次继承会话上一次的 provider/model。实测 2540 轮里 2538 轮拿到 provider。

### 兼容性

- 适配 **DSH 0.3.0-rc.1 / 0.3.0-rc.2**：补上 `engines.dsh: "^0.2.0-rc.2 || ^0.3.0-rc.1"`，peer 依赖同步放宽；在 0.3.0-rc.2 上复核 Host/Client 均 active，9 组回归测试全过。
- 会话日志仍是 `session.v4.jsonl.zstd`，投影缓存与 `workspace.json` 结构不变。

### 安装 / 升级

```sh
dsh plugin --profile web add dsh-workspace-insight@0.3.1
```

桌面版：设置 → 插件 → 添加插件，粘贴包名 `dsh-workspace-insight`。装完**硬刷新**（Ctrl/Cmd + Shift + R）。升级后如果左栏入口或新字段没生效，把 `include:workspace-insight` 关掉再打开，或重启 DSH。

**完整变更**：见 [CHANGELOG](https://github.com/stone-beka/dsh-workspace-insight/blob/main/CHANGELOG.md) ｜ [v0.2.2…v0.3.1 对比](https://github.com/stone-beka/dsh-workspace-insight/compare/v0.2.2...v0.3.1)

MIT · 只读 `$DSH_HOME` 本地文件，不发任何网络请求。
