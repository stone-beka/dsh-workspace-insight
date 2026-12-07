# 测试

没有测试框架、没有依赖：每个文件都是一条能直接 `node` 跑的脚本，失败时退出码非 0。

```sh
node tests/run.mjs          # 全部（约 0.5 秒）
node tests/overview.test.mjs   # 单跑一条
```

## 各条测什么

| 文件 | 覆盖 |
|---|---|
| `lineage.test.mjs` | 会话谱系的纯函数：父在前子在后、折叠/展开、孤儿降级成根、自环与环不丢行；`childCounts` / `rootCount` |
| `overview.test.mjs` | 真的渲染总览组件：折叠态只显示主对话、展开态出现 `↳`、子代理计数徽标、行内不再有路径/已归档、`i` 按钮弹出详情（路径 + 复制 + 数字）、今天/非今天的深浅差异 |
| `monthview.test.mjs` | 真的渲染月视图 + 时间轴：段宽与日期角标只数顶层对话（1 主 + 2 子代理 = 1）、列色是星期几的颜色、时间轴每格只列主对话并标 `+2` |
| `prefs-host.test.mjs` | Host 侧 `/workspace-insight/prefs`：默认值、写入落盘、非法值不覆盖、坏文件回落、405/403/HEAD/超大 body |
| `prefs-client.test.mjs` | 默认视图：启动读 prefs 并打开对应标签、手动切换不被拽回、下拉 POST 新值、窄版把「总览」回退成时间轴 |

`data-audit.mjs` 是**手动**的：它只读地扫一遍真实 `~/.dsh`，检查每个会话 id 都能在磁盘上找到、子代理的父会话都存在、工作区计数与自身列表一致。约 1–2 分钟。

```sh
node tests/data-audit.mjs
```

## 怎么做到的

`index.js` / `client.js` 都不是可供 import 的模块（一个是 Host 插件入口、一个跑在浏览器里），所以：

- **Host**：`host-module.mjs` 每次都把 `../index.js` 复制到临时目录、尾部补上 `export { buildDoc, buildActivity, … }`，再 `import`。永远测当前工作区里的那份代码。
- **Client**：把 `../client.js` 读成字符串，用 `vm` 在一个假 `window.__ModuleLoader__` 里执行，拿到 factory；`require('react')` 返回一个自带 hooks 引擎的假 React（按组件路径存状态、支持 setState 触发重渲染、useEffect 按依赖去重）。测试再遍历渲染出来的元素树做断言。

## 加一条测试

1. 新建 `xxx.test.mjs`，`import { hostModule } from './host-module.mjs'`（需要 Host）或照 `overview.test.mjs` 自己搭 client 沙箱。
2. 用文件里那个 `check(name, ok, extra)` 记账，最后 `process.exit(fail === 0 ? 0 : 1)`。
3. 把文件名加进 `run.mjs` 的 `suites`。
