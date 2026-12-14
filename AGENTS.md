# AGENTS.md — workspace-insight

给在这个工作区里干活的 agent：这是 `dsh-workspace-insight` 插件的仓库，改之前先读完这一页。

- **入口**：`交接说明.md`（本机状态、待办）、`docs/DEV.md`（架构、数据链路、坑、发布流程）。
- **版本**：工作区是 `0.3.1`；npm `latest` = `0.3.1`（2026-12-14 发布），GitHub Release `v0.3.1` 已建（附 tarball）。发版前先看 `docs/DEV.md` 的「发布」。

## 改代码前必须知道的四个坑

1. **会话 id 有两种形态**：顶层会话 `session-<uuid>`，子代理会话是**裸 `<uuid>`**。
   不要给裸 id 补 `session-` 前缀——那会造出不存在的 id，`openSession` 抛错，用户看到的是“点了打开跳到别的对话”。
2. **子代理的父子关系**只在父会话投影的 `subagentCatalog` 和日志头（`origin` / `parentSession`）里。
   客户端拿到的是 Host 算好的 `parentId`，别再自己猜。
3. **计数口径 = 用户开的对话**：所有数字先顺着 `parentId` 归到顶层会话再去重；
   列表仍要**列出**子代理（缩进 + `↳`），只是不单独计数。改任何计数先想这一条。
4. **别用 localStorage 存设置**：桌面版每次启动的本地端口都不同，浏览器存储跨端口就丢。设置走 Host 的 prefs 路由。

## 改完怎么生效

- `client.js`：DSH 自动重建，浏览器 `Ctrl/Cmd + Shift + R`
- `index.js`：设置 → 插件里把 `include:workspace-insight` 关掉再打开（或重启 DSH）
- 数据字段变了要同时改 Host 与 Client，并给日索引缓存的版本号 +1（否则旧缓存被当成新格式读）

## 验证

```sh
node tests/run.mjs            # 9 组：谱系 / 总览 / 月视图+时间轴 / Host 偏好路由 / 默认视图 / 轮次扫描 / 活动轮次 / 日辅助 / 日视图
node tests/data-audit.mjs     # 手动，只读扫真实 ~/.dsh（1–2 分钟）
```

改 UI 要让用户看到效果时，可以照 `promo/qa/*.html` 的写法做一版静态预览、用本机 Chromium 截屏，再让用户确认。

## 提交 / 发布

- 提交用英文 conventional commit（`feat:` / `fix:` / `docs:` / `test:`），和仓库历史一致。
- 发布走**真实控制台**的 `npm publish --access public` + 安全密钥（没有 6 位验证码）；
  用脚本轮询 `/-/v1/done?authId=` 走不通。细节见 `docs/DEV.md`。

## 不要做

- 不要提交宣传片 / 封面 / `promo/`（大文件，已在 `.gitignore`，走 Release 附件）。
- 不要往仓库里写本机绝对路径（`C:\Users\...`）；本地笔记用 `交接说明.md`，它已被忽略。
- 不要用 `zlib.zstdDecompressSync(整份文件)` 处理或回写 `~/.dsh/sessions` 下的日志（多帧 zstd，会清空正文）。
- 不要改动用户的会话库；插件对它只读。
