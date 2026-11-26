# Solid 2.0.0-rc.1 → rc.20 升级记录（`design/` 模板）

> 范围：只升级了模板 `design/`。`prototype/lakehouse` 和 `prototype/idaas` 仍是 `solid-js@^2.0.0-rc.1`，
> 见文末「未完成 / 后续」。上线地址 https://design.nx.run 。

## 1. 依赖版本

| 包 | 旧 | 新 | 说明 |
| --- | --- | --- | --- |
| `solid-js` | `^2.0.0-rc.1` | `2.0.0-rc.20`（精确） | `@solidjs/signals` 随之到 rc.20 |
| `@solidjs/web` | `^2.0.0-rc.1` | `2.0.0-rc.20` | |
| `@solidjs/router` | `^2.0.0-next.17` | `2.0.0-next.43` | peer 要求 `solid-js ^2.0.0-rc.19`、`filesystem-routing >=0.4.0` |
| `@solidjs/vite-plugin` | `^3.0.0-next.31` | `3.0.0-next.55` | 编译器换成 `@solidjs/compiler`，不再用 `babel-preset-solid` |
| `filesystem-routing` | `0.2.1` | `0.4.2` | 重新生成的 `file-routes.d.ts` 改为 `Pick<…>` 形状，新增 `server?` 字段 |
| `@solidjs/testing-library` | `1.0.0-beta.2` | `1.0.0-rc.2` | |
| `@solidjs/meta` | `^1.0.0-next.2` | **删除** | 源码里没有任何 import |
| `vite` / `typescript` | `^8.2.2` / `^7.0.2` | `8.2.2` / `7.0.2`（精确） | 按 CLAUDE.md「Toolchain pins」改成精确版本 |
| `@fontsource-variable/material-symbols-outlined` | `^5.3.3` | `5.3.3`（精确） | 重装时 caret 解析到 5.3.9，`check-css` 立刻报「字体子集和已安装包不一致」。图标字体是按固定版本裁剪的，所以必须锁死 |

`package.json` 的 `scripts` 没有动（manifest 冻结规则）。所有 Solid 包都锁成精确版本：RC 阶段每个小版本都可能改语义，caret 会让一次 `npm install` 悄悄换掉运行时。

## 2. rc.1 → rc.20 之间影响本项目的语义变化

API 名字基本没变，导出面只增不减（新增 `onFlush`、`createDeferred`、`from`、`until`、`dynamicComponent`、`isHydrating` 等；`sharedConfig`、`$DEVCOMP`、`storePath`、`$REFRESH` 移到了内部入口，本项目没用到）。所以 **`tsc` 和 `vite build` 升级后直接全绿**，真正的问题全部在运行时，而且只在 dev 构建里可见。下面几条是这次修复的依据：

1. **Effect 不做比较。** compute 每次重新执行，上一轮 cleanup 和 apply 都会再跑一遍，即使 compute 返回了相同的值。要想「值变了才执行」，就在 compute 里读一个 memo（memo 默认 `===` 比较）。项目里好几处注释写着「effect 只在值变化时执行」，这在 rc.20 下不成立。
2. **dev 诊断带代码。** `STRICT_READ_UNTRACKED`、`CLEANUP_IN_FORBIDDEN_SCOPE`、`PRIMITIVE_IN_EFFECT_CALLBACK`、`NO_OWNER_CLEANUP`、`EFFECT_RELAY_TEAR`、`ASYNC_WATERFALL` 等。其中 `CLEANUP_IN_FORBIDDEN_SCOPE` 和 `PRIMITIVE_IN_EFFECT_CALLBACK` 是**抛异常**，不是警告：异常被框架吞掉，控制台只剩一行页脚链接，看不到正文。修复指南在 `node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md`。
3. **`onFlush(fn)`**：同一个同步帧里的写入会一起落地；如果其中一个写入触发了异步（导航、重新请求），其余写入会被一起「hold」住。`onFlush` 让「先关菜单、再执行动作」真正先关。
4. **`createSignal(fn)` 可写派生信号**，接收 `prev`。它取代了「effect 监听 A → 写信号 B」这种同步模式。
5. **ref 回调运行在没有 owner 的阶段**，在里面调用 `onCleanup` 不会注册（`NO_OWNER_CLEANUP`）。组件级的 setup/teardown 统一用 `onSettled(() => { …; return cleanup })`。
6. **dev 下的 HMR 会把首字母大写的顶层函数包装成组件**（`solid-js/refresh` 的 `HMRComp` 内部调用 `onCleanup`）。所以 `const TABS = () => [...]` 这种全大写的工厂函数，在 `onSettled` 里被调用时会抛 `CLEANUP_IN_FORBIDDEN_SCOPE`。生产构建不受影响，所以过去一直没被发现。

## 3. 修复清单（按诊断代码）

升级后用 `vite dev` 爬遍 20 条路由 × 2 种宽度（393 / 1440），一开始的诊断计数：

```
STRICT_READ_UNTRACKED 142 · CLEANUP_IN_FORBIDDEN_SCOPE 44 · PRIMITIVE_IN_EFFECT_CALLBACK 16 · NO_OWNER_CLEANUP 8 · ASYNC_WATERFALL 14
```

修复后，除了 `ASYNC_WATERFALL`（见 §5）全部归零，交互过程中出现的 `EFFECT_RELAY_TEAR` 也已修掉。

| 诊断 | 位置 | 原因 | 修法 |
| --- | --- | --- | --- |
| `CLEANUP_IN_FORBIDDEN_SCOPE`（抛异常） | `routes/{inbox,records,workspace,cards,collection,settings}` | `TABS()`、`VIEW_TABS()`、`PANEL_TABS()`、`FILTER_TABS()`、`ROLE_OPTIONS()` 首字母大写，被 dev HMR 当成组件；`SegmentedTabs` 在 `onSettled` 里测量时调用它们，于是抛异常，dev 下的测量直接中断 | 改名为 camelCase：`tabList()`、`viewTabs()`、`panelTabs()`、`filterTabs()`、`roleOptions()` |
| `PRIMITIVE_IN_EFFECT_CALLBACK`（抛异常） | `ui/TabPanel.tsx` | effect 回调里写 `if (!props.skeleton)`，而 `skeleton={<X/>}` 编译出来是一个会**创建组件**的 getter | 用 `'skeleton' in props` 判断是否传了这个 prop，不执行 getter |
| 骨架屏永远不消失（`TabPanel`） | `ui/TabPanel.tsx` | 第 1 条语义：`() => props.when` 在任意 tab 变化时都会重跑，cleanup 清掉了 reveal 定时器，上升沿判断又拒绝重新设置，于是 `gated` 永远为 true。idaas 那份副本打过补丁 `wasSelected && !gated()` | `const selected = createMemo(() => props.when)`，由 memo 的 `===` 吸收重复触发。这也是 CLAUDE.md 里「TabPanel 漂移」的结构性解法 |
| `STRICT_READ_UNTRACKED`（`createI18n.dict`） | inbox / records / workspace 页面组件体 | `useTabRoute({ tabs: TABS().map(x => x.id) })` 在组件体里读字典，只为了拿 id | 独立的 `TAB_IDS = [...] as const`，`type TabId = (typeof TAB_IDS)[number]` |
| `STRICT_READ_UNTRACKED`（`queryKey` / `cursorState`） | `lib/createStreamQuery.ts` 的越界回退 effect | effect 阶段读取实时游标 `position()` | `ok` 阶段的 committed 值携带产生它的 `move`，effect 只读 `settled.move` / `settled.key`，不读任何信号 |
| `STRICT_READ_UNTRACKED`（`seed`、`hue`、`chroma`、`tone`） | `layout/ThemeStudio.tsx` | 组件体里读 `themeStore.seed()` 初始化三个信号，再用 effect 回写 | 一个可写派生信号 `createSignal<Hct>((prev) => …)`：种子变成「不是自己产生的值」时重新推导，滑杆直接写入 |
| `STRICT_READ_UNTRACKED`（`seed`） | `stores/theme.ts` | 主题 effect 的 apply 阶段读 `seed()` 来缓存 canvas 颜色 | 在 compute 里读：`() => ({ theme: activeConfig(), seed: seed() })` |
| `STRICT_READ_UNTRACKED` | `routes/landing.tsx` 的 `NavLink` | `<For keyed={false}>` 的 item 访问器在 `onClick={…}` 里被读取（事件绑定只求值一次） | 改用默认 keyed 形式，拿到普通对象 |
| `NO_OWNER_CLEANUP`（泄漏） | `routes/cards.tsx` | `ResizeObserver` 和非 passive 的 wheel 监听装在 ref 回调里，`onCleanup` 从未注册，每次访问页面泄漏一份 | ref 只负责拿元素，在 `onSettled` 里装监听并返回 cleanup |
| `EFFECT_RELAY_TEAR` | `lib/topLayer.ts`（Modal / ConfirmDialog / NewTenantDialog 共用） | effect 根据 `open` 写 `closing`，读者先看到新的 `open`、晚一帧才看到 `closing` | `closing` 改为可写派生：`createSignal(() => !isOpen() && !!el?.open)`，只有退场结束时手写 `false` |

## 4. 现代化（没有诊断报错，但属于 rc.20 推荐写法）

- **「effect 同步信号」全部改成可写派生信号**：`Avatar` 的 `loaded`（`src` 变化时重置），`ConfirmDialog` 的输入短语，`NewTenantDialog` 的三个字段（打开时清空，关闭时保留，避免退场动画中内容消失）。
- **effect 的布尔触发条件统一套一层 memo**：`ActionSheet`、`Sheet`、`Dropdown`、`Select`、`lib/popper.ts`、`lib/topLayer.ts`。原来注释里「只在 open 变化时触发」的承诺，现在由 memo 真正兑现。
- **`onFlush` 让关闭先落地**：`Dropdown` 菜单项、`Select` 选项、`ActionSheet` 单选、`TenantMenu.go`、`ProfileMenu.openLink`。实测：点击菜单里的导航链接后，菜单在 1ms 内关闭，不再等下一个路由的 chunk 加载完。`window.open` 仍然同步调用，否则会被弹窗拦截。
- **路由 `preloadLinks: intentPreload()`**：悬停、聚焦或触摸链接时预取目标路由的代码块。
- **`vite dev` 也提供 `/mockServiceWorker.js`**（`vite.config.ts` 的 `configureServer`）。以前 dev 下 worker 注册不上，所有面板都显示加载错误；而 Solid 的诊断只在 dev 构建输出，结果「渲染数据的代码」恰好是诊断从来没覆盖到的代码。现在 dev 和生产构建一样带完整数据。

## 5. 保留的诊断：`ASYNC_WATERFALL`

`backendReady`（约 80ms，mock worker 注册）→ 路由 chunk（约 100ms）→ 首个 RPC。worker 必须先拦截请求，否则 RPC 会打到 SPA 回退页，所以这个顺序是 mock 后端本身的要求，接入真实后端后就不存在。

我试过在 `<Router>` 回调里调用 `usePreloadRoute()` 提前预热当前路由，结果每次渲染都会产生 2 条新的 `STRICT_READ_UNTRACKED`（在 `<RootComp>` 里），还让一次运行中 RPC 打到了 SPA 回退页，所以已回退。如果要做，正确的位置在路由器之外（例如按 URL 直接 `import()` 对应的 chunk）。

## 6. 验证

- `npx tsc --noEmit`、`npx vite build`、`node scripts/check-locales.mjs`、`node scripts/check-css.mjs`：全部通过。
- dev 爬取：20 路由 × 2 宽度，只剩 `ASYNC_WATERFALL`；`scrollWidth − clientWidth` 在 393px 下全部为 0。
- 生产包（`vite preview`）爬取：0 诊断，38/40 有 `<main>`（`/landing` 两种宽度本来就没有 `<main>`）。
- 交互脚本 9/9 通过：TabPanel 快速切换后不残留骨架屏；workspace 切 tab；ThemeStudio 滑杆写 seed、外部 seed 变化带动滑杆；NewTenantDialog 打开期间保留输入、重新打开时清空；ProfileMenu 导航后关闭；Select 选中后关闭并更新显示；/cards 渲染。
- RPC 计数（Network 面板的等价检查）：`/records/data` 首载 3 次（Profile、Notifications、Records），切到 Catalog 只多 1 次 `QueryCatalog`，切回 Data 0 次，翻页 1 次。没有重复请求。

复现用的脚本思路：用 playwright-core 直接 `chromium.launch()`，在 `addInitScript` 里用 `Proxy` 包一层全局 `Error`，就能拿到被框架吞掉的 `CLEANUP_IN_FORBIDDEN_SCOPE` / `PRIMITIVE_IN_EFFECT_CALLBACK` 抛出点的堆栈。

**部署（2026-11-03）**：`./scripts/deploy-all.sh --only design`，门禁通过，镜像 `design-frontend`（digest `sha256:d6a83612…`）已推送并完成滚动更新，线上包哈希与本地一致（`assets/app-DQ-C8car.js`）。对 https://design.nx.run 重新跑了一遍：爬取 0 诊断、38/40 有 `<main>`，交互脚本 9/9 通过，`/mockServiceWorker.js` 返回 `200 text/javascript`。

注意：部署时工作区里还有别人未提交的 `ui/Tabbar.tsx`、`ui/Toggle.tsx` 改动（`Toggle` 增加了 `aria-label` / `aria-labelledby`），它们随这次镜像一起上线了，但没有包含在这次的提交里。

## 7. 未完成 / 后续

- **两个控制台没升级。** `prototype/lakehouse`、`prototype/idaas` 仍是 rc.1，而 rc.1 没有 `onFlush`，所以这次改过的共享文件（`ActionSheet`、`Avatar`、`ConfirmDialog`、`Dropdown`、`Select`、`Sheet`、`TabPanel`、`lib/createStreamQuery.ts`、`lib/popper.ts`、`lib/topLayer.ts`）**不能直接 `cp` 过去**，必须先给两个控制台升级依赖。`cmp` 循环会把它们列为 `DIFFERS`，这是预期结果，不是漂移。升级后 `TabPanel` 可以统一用 memo 版本，idaas 那行 `wasSelected && !gated()` 补丁就不再需要。agentx 同理，需要手动处理。
- Store 仍是模块级 `createRoot`。rc.20 推荐把状态放进 Context Provider（为将来开启 SSR 做准备）。本项目是纯客户端渲染，构建期的预渲染只跑一次，所以暂不改；一旦开启 `ssr: true`，这就是第一件要做的事。
