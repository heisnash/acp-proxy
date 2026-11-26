# 编码规范（本项目怎么写）

这份文档是**规范的唯一入口**。它只回答一件事：在这个项目里写新代码时，每个选择的默认答案是什么。

和同目录另外两份的分工必须记住，否则会出现两份互相漂移的规范：

| 文档 | 回答的问题 | 内容形态 |
| --- | --- | --- |
| [`solidjs-v2-features.md`](./solidjs-v2-features.md) | **Solid 2 有什么** | 特性清单 + 迁移对照，§15 是检查清单 |
| [`tailwind-v4-features.md`](./tailwind-v4-features.md) | **Tailwind v4 有什么** | 特性清单，§20 是检查清单，§21/§22 是两条规范正文 |
| **本文** | **本项目怎么选** | 祈使句 + 它防住的缺陷 + 长文位置 |

**元规则：规则写在这里，理由和实测数字写在它指向的那一处。** 不要把长篇论证复制进来——一条在两个
地方都有正文的规范，只会有一个地方被更新。反过来，一条只在某个 `.tsx` 注释里存在的规范，等于不
存在，请在这里补一行指过去。

参考文档就在仓库里：[`solid-docs/`](./solid-docs/)（Solid 2 RC 官方文档，根目录 `llms.txt` 是索引）
和 [`tailwind-docs/`](./tailwind-docs/)（Tailwind 官方文档 197 篇）。**任何 API 语义问题先查它们**，
不要凭 v1/v3 的习惯推断——那样写出来的代码能编译，而且是错的。

---

## 0. 三条总纲

优先级高于本文其余任何一条。它们互相独立，但都在回答同一个问题：这段状态该由谁持有。

1. **异步优先。** 请求、方法、组件，凡是"要等"的东西都做成异步原语交给框架编排，不要手工拼
   「本地 signal + 远程状态 + 手动同步」。→ [§1](#1-异步优先)
2. **PureCSS 优先。** 一次点击带来的视觉变化不该经过框架；浏览器已经持有的状态
   （`:checked`/`:hover`/`[open]`/`[aria-busy]`/`:has()`）直接用。
   → [`tailwind-v4-features.md` §21](./tailwind-v4-features.md)
3. **内置档位优先。** 尺寸、间距、圆角、阴影、字号一律先从 Tailwind 的内置档位里挑，不要自定
   数字。→ [`tailwind-v4-features.md` §22](./tailwind-v4-features.md)

第 1 条和第 2 条会在同一个页面上相遇，那正是它们都存在的原因：**数据越是异步，交互状态就越该
留在 CSS 里**。一个 update 只要触到还在 pending 的 async read 就会被 hold 到它 settle，所以搭在
那个 update 上的颜色 class 或内联 `--seg-x` 会一直等到 RPC 返回——组件在每张截图里都正确，只是
每次点击都慢。

---

## A. Solid 2

### 1. 异步优先

- **异步数据用返回 Promise 的 `createMemo`**，配合 `<Loading fallback>`；不要 `createResource`。
- **一个页面只放两三个边界**，不是每个面板一个：边界越细，越容易出现"半张页面是旧答案"。
- **不要为了刷新而卸载子树。** `<Show when={!loading()}>` 包住一个 refetch，会在旧字典还没提交
  时重建子节点，于是它们捕获了上一版字典并且永不重跑——半翻译的页面，直到刷新为止。
- **`loading()` 与 `pending()` 是两个访问器。** `loading()` = 屏幕上没有值得保留的东西；
  `pending()` = 替换正在路上。骨架屏读第一个，忙碌指示读第二个。
- **错误：上一个答案还值得看就返回错误"值"，不值得看才 reject。** `latest()` 在源 reject 时会
  **重新抛出**并退出 `runUpdates`，整批 update 被放弃——页面停在 loading 帧，`error()` 却是对的。
- **写操作是 `action` + `createOptimistic`**，不是"改本地数组再发请求"。
- **写入批处理到微任务，所以写完立刻读回拿到的是旧值。** `setBusy(true); busy()` 是 `false`。
  让 mutator 返回新值，不要读回状态；重入用一个普通 `let` 守，不要用正在写的 signal 守。
- 长文：[`../migrating-from-v1.md`](../migrating-from-v1.md) §"Async first" 与 §"Three rules that
  keep an async layer honest"；[`solidjs-v2-features.md`](./solidjs-v2-features.md) §1–§5。

### 2. 生命周期与副作用

- **`onSettled`，不是 `onMount`**（v2 直接删掉了后者）。cleanup 是 **return** 出去的函数，不是
  函数体里的 `onCleanup`——返回式 teardown 不可能注册到错误的 owner 上。
- **`onCleanup` 只用于库/自定义原语内部。** 组件里用不到它。
- **需要精确依赖时用 `createEffect(compute, apply)` 两参数形式。**
- 长文：[`solid-docs/…/on-cleanup.md`](./solid-docs/reference/solid-js/advanced/specialized-reactivity/on-cleanup.md)、
  [`solidjs-v2-features.md`](./solidjs-v2-features.md) §8–§9。

### 3. Store、Context、列表

- Store 直接改草稿字段（`setStore(s => { s.x = 1 })`），不要 `produce`；整表替换用
  `reconcile(next, 'id')`。
- **spread 会执行 getter。** `{ ...record }` 在模块作用域上执行一次，i18n getter 就被冻结成英文
  ——周围全是翻译过的，只有它不是。spread 之后重新声明每个 getter，或者干脆别 spread。
- 列表统一 `<For keyed={false}>`，占位骨架用 `<Repeat count={n}>`。
- Store 是 `createRoot` 单例，直接 import，不套 Provider；**Store 不持有路由观点**——
  `signOut()` 清会话，导航由调用方做。

### 4. 路由

- **路由表就是 `src/routes/` 目录**，由 `filesystem-routing` 生成。新增路由 = 新增文件。
- **每个目标地址都从 `paths` 拿**（生成的类型化 builder），不要拼模板字符串：指向不存在路由的
  链接因此不能编译，而 v1 是靠一个 dev-only 启动检查才发现同样的问题。
- **一个可选段，不是两条路由。** `workspace/[[tab]].tsx` 只能产出一个条目；手写
  `/workspace` + `/workspace/:tab` 是两个 router 分支，每次裸↔tab 跳转都会**重挂载**页面、重置
  signal、重发请求。
- **只能从菜单进入的页面在两个模型里都没有**（既不在 nav 也不在 settings），所以 `/search` 要
  手工列一条——`/help` 是范例。搜不到的页面和不存在的页面在用户那里是一回事。
- **tab 与 URL 的同步交给 `lib/useTabRoute.ts`**，不要重写：只有一个方向是响应式的，两个方向都
  响应式会让 tab 视觉上切了而地址栏留在原处。

### 5. 组件边界

- **只有一个 `Button`。** 没有 `IconButton`：没有文字的控件是**圆形**，这是关于所有按钮的规则，
  不是第二种按钮。`size="icon-*"` 让盒子变正方形，props 联合类型让漏写 `aria-label` 变成编译错
  误。提交动画是 `loading` prop → `aria-busy`，样式表从这一个属性拥有在途状态的全部像素。
- **重复实现的组件要删，没有调用点的组件不一定要删。** 后者是"模板多给的选项"，前者是陷阱：
  拿到它的人得到的是一套微妙不同的机制，而没有任何东西会警告他。
- **一次声明，两种呈现。** `Select`（dropdown/sheet）、`ExpandingSearch`（field/icon）、
  `DataTable`（按钮/菜单）都是调用方给一份数据、组件自己决定形态。页面按宽度分支渲染两个不同
  控件 = 两处要同步的东西。

---

## B. Tailwind v4

### 6. PureCSS 优先（总纲 2 的落地）

判断口径三问：这个像素随什么变化（每次点击 → CSS；resize/字体/语言 → JS 测一次写成变量）；
浏览器是否已经持有这个状态；需不需要框架把状态搬到 DOM 上。

- 隐藏 radio + `:has(> input:nth-of-type(N):checked)` 做选择态；**所有候选值预先算好**
  （`--seg-x-0…7`），让选择器去选，而不是让 JS 去写选中项。
- **一个属性拥有一整套外观**（`aria-busy` 拥有 sweep + clip + pointer-events + opacity）。
- 本样式表**未分层**，所以胜过 `@layer utilities` 里的任何 utility——`input:checked + label` 不需要
  `!important`；反过来，调用方传的颜色类也盖不住它，这一点要写在 prop 注释里。
- **浮层的高度是 CSS 的，不是 JS 的。** `lib/popper.ts` 只写**一条**被 placement 命名的定位边
  （`bottom-*` 钉 `top`，`top-*` 和 `*-end` 钉 `bottom`），从不写 `height`；浮层 `height: auto`，
  所以打开之后内容再变（展开一个折叠区、列表到货）由浏览器保持那条边不动、让另一条边自己走。
  没写死的那一条**必须**清成 `auto`——`position: fixed` 上 `top` 和 `bottom` 同时有值是
  over-constrained，浏览器会丢掉其中一个，而丢的不是你想丢的那个。高度上限也交给 CSS：JS 只发布
  `--popper-pin`（那条边离视口多远），类名用 `calc(100dvh - var(--popper-pin) - 间距)` 推导，于是
  改窗口不需要任何 JS。**这条规则来自一个缺陷**：`place()` 曾在所有情况下都写用打开那一刻的高度算出
  的 `top`，而它不在尺寸变化时重跑，所以侧栏底部的租户菜单展开「切换租户」后向**下**长出屏幕，租户行
  彻底摸不到（浮层是 `fixed`，文档滚不到它）。
- 验证：在**同一个同步任务**里点击并读取自定义属性。没有 microtask 跑过，就没有框架 update 跑过。
- 长文：[`tailwind-v4-features.md` §21](./tailwind-v4-features.md)；代码里的长注释在
  `lib/popper.ts` 的「ONE pinned vertical edge」段和 `components/ui/Dropdown.tsx` 的面板类名处。

### 7. 内置档位优先（总纲 3 的落地）

写宽高之前先查 [`tailwind-docs/width.md`](./tailwind-docs/width.md) /
[`tailwind-docs/height.md`](./tailwind-docs/height.md)。挑选顺序：

关键字（`w-full`/`w-fit`/`w-min`/`w-max`）→ `size-*`（宽高相等就别写 `w-11 h-11`）→ 数字档位
（`calc(var(--spacing) * n)`，全项目共用 4px 节奏）→ 命名容器档位（`w-3xs` 256 … `w-7xl` 1280，
内容列用 `max-w-5xl` 而不是 `max-w-[1024px]`）→ 分数与**动态**视口单位（`h-dvh`，永远不要
`h-screen`）→ 最后才是 `w-[…]`，且重复出现的数字应该变成 `@theme` 令牌并用 `w-(--token)` 引用。

- v4 的数字档位是**动态**的（`w-17`、`grid-cols-15` 直接可用），所以"档位里没有这个数"几乎不再
  成立。
- 规范约束的是**数字**，不是方括号：`ch`（可读行宽，如 `max-w-[68ch]`）和混了 `env()` 的
  `calc()`（安全区）没有档位可选，**不要**把它们"修正"成档位。
- 圆角/阴影/字号同理：用 v4 档位，不要手写 `box-shadow`；需要层次用 `inset-shadow-*` +
  `inset-ring-*` 叠加。
- 长文：[`tailwind-v4-features.md` §22](./tailwind-v4-features.md)。

### 8. 令牌、工具类、变体

- **要复用的数值** → 进 `@theme`（`--color-*`/`--text-*`/`--ease-*`/`--animate-*`）；引用别的变量
  时记得 `@theme inline`。
- **要复用的一组声明** → `@utility`，不要写普通 `.class`：只有 `@utility` 能被 `hover:`/`md:`/
  `dark:` 修饰，也才参与 utilities 层的排序。
- **状态/关系选择器** → 先查 [`tailwind-v4-features.md` §8](./tailwind-v4-features.md) 的变体表
  （`has-*`/`in-*`/`not-*`/`nth-*`/`**`/`details-content`/`user-invalid`/`pointer-coarse`…），
  确认表里没有再写 CSS。
- **响应式** → 组件级优先 `@container` + `@sm:`/`@max-md:`，页面级才用 `md:`/`lg:`。问题是"我的
  列有多宽"就绝不该用视口断点：侧边栏展开也会让列变窄。
- **进出场动画** → `transition-*` + `starting:` + `transition-discrete`；需要 keyframes 就写成
  `@theme` 里的 `--animate-*`，不要新增手写 `.animate-xxx`（会和 Tailwind 命名空间撞车）。
- **类名不能在运行时拼。** 扫描器只认完整类名，`` `px-${n}` `` 永远不会被生成。同理，任何"读源码
  文本才能发现工作"的构建步骤（图标子集化等），都要让 HTML 拥有那份名单。
- **不要 `cva`**（已移除，不要再引入）：variant 表就是 `Record<Variant, string>`，取值后交给
  `cn()`。

### 9. 形状、暗色、手机

- **液态玻璃只有圆和药丸。** 每个交互控件和图标容器都是 `rounded-full`，只有面板/卡片吃大圆角
  （`rounded-3xl`、`[2rem]`）。带色图标圆用 `IconHolder`，规则只在一个地方。
- **没有滚动条。** `.no-scrollbar` 隐藏并回收槽位，`.scroll-quiet` 给被裁切的边缘一点提示。
  **不要**用 `scrollbar-thin`：Chrome 里标准属性 `scrollbar-width` 一旦非 `auto`，所有
  `::-webkit-scrollbar-*` 规则失效。
- **暗色是 `html` 上的一个 class，在一个 CSS 块里整体反转**，组件不需要 per-mode JS。新增
  `bg-white/N` 或 `hover:bg-black/N` 表面时，去那个块里确认有对应条目——**它列的是选择器，所以
  每个变体都是独立一条**（`before:`/`after:`/`active:` 同理），漏了就是暗色下看不见的分隔线。
  SVG 的 `<text>` 不在覆盖范围内，直接读变量：`style={{ fill: 'var(--text-primary, #0f172a)' }}`。
- **先在 393px 上做，再往宽处扩。** 一行一件事，44px 点击目标，`scrollWidth - clientWidth === 0`。
  视觉尺寸故意小于 44px 时，命中区是一个**必须单独做的决定**（`.touch-44` 长一个透明 `::before`，
  且必须加在处理点击的元素上，加在包装 `div` 上等于没加）。
- **一级选择用 `ActionSheet`，嵌套在浮层里的保持 dropdown。** 表单里的用 `sheet={false}`。
- **一屏只有一个搜索入口，而且手机上 header 的搜索是「跳转」不是「展开」。** `HeaderSearch` 在 `sm`
  以上是 `ExpandingSearch`，以下是一个 44px 圆形按钮直接打开 `/search`——393px 的 header 已经装了
  导航按钮、标题、通知和头像，展开的输入框是盖在**标题**上的，恰好拿掉了「我在哪一页」这唯一的线索。
  用 `createMediaQuery` 而不是 `hidden sm:block`：两种宽度渲染的是**不同的树**，CSS 写法会让两个
  搜索控件同时留在文档里。配套的另一半：**页面自己的列表过滤器是桌面控件**（`<Show when={wide()}>`）。
  393px 实测：tab 行 273 + 搜索圆 44 + 主操作 44 + 三个 gap = 397，而内容列只有 361，于是 tab 的
  滚动容器吃掉溢出、把 "Failed" 裁掉了。四个控件里，它的活儿 header 那个圆已经在干。
- **内容宽度的 tab 变体是桌面形态，手机上四个 tab 要等宽。** `glass`/`immersive` 按标签宽度排段，
  桌面上对；393px 上是反的：`/workspace` 四个带图标的 immersive 段实测 **505px**，而那一行只能给
  ~301px，于是两个段藏在主操作后面且毫无提示。去掉图标 385，还差一整个 tab。`subtle` + `fill` 等分
  容器（就是 iOS 分段控件，也是组件自己 HIG 注释里写的那条），再配 `size="sm"` 收窄内边距 +
  `max-sm:h-11` 把触摸高度补回 44px，四个标签才完整（各 76px，`hidden: 0`）。**要查的是标签，不是
  轨道**——轨道放得下而文字被截成 "Activit"，比溢出更糟，它看起来像错别字。

---

## C. 跨层

### 10. i18n

- 两种取字符串的方式，按目录选：`routes/`、`components/layout/` 用 `t()`（有 `MessageKey` 类型）；
  **`components/ui/`、`lib/` 用 `tr()`**（内联英文兜底）。
- **`components/ui/` 和 `lib/` 里不准 import `@/stores/i18n`。** 一次 `t()` 就让这个文件不可复制：
  `t()` 是按**那个 app 的** `MessageKey` 定型的。自查：
  `grep -rn '@/stores/i18n' src/components/ui/ src/lib/` 要为空。
- **永远不要拼句子。** 整句进字典，用 `{{ placeholder }}`，让译者移动语序。
- **props 传进去的显示字符串绕过了 i18n。** `totalLabel="records"` 把英文名词塞进翻译好的框架里，
  中文渲染出 `records总数`。
- **模块作用域的数组会冻结语言。** import 时构建的东西（nav 标签、搜索索引）要持有 `MessageKey`，
  在 render 时才 `t()`。
- 字典里的 key 顺手也要有中文：`check-locales` 只**报告**覆盖率缺口，不失败，所以缺翻译不会有人
  提醒你。

### 11. 共享代码

`components/ui/`、`lib/`、`styles/index.css` 从 `design` 逐字节复制进每个 console。改完要
复制到每一个并**用 `cmp` 量**，不要相信文档里的豁免表——根 `CLAUDE.md` §The consoles 有豁免表
和那段 `cmp` 循环，以及当前已经漂移的那个文件。

**`components/layout/` 不在这个集合里，是手工复制的**，`nav.ts` 和 `locales/en.ts` 更是 per-app、
**绝对不能被覆盖**（覆盖 `nav.ts` = 侧栏指向这个 console 没有的路由）。那段 `cmp` 循环也只扫
`lib`/`components/ui`/`styles` 三个目录，所以它会在 shell 还只搬了一半时就变绿。整套搬迁清单
（三个文件集合、每个豁免被覆盖会毁掉什么、共享代码需要的 locale key 及其推导用的 grep、四个 gate
的调用方式、以及每个各花掉一轮的坑）在 [`porting-the-shell.md`](./porting-the-shell.md)。

### 12. 注释

注释解释**为什么**，读者是"正在把这个模板改成自己产品的人"。密度对齐现有文件。**每条不显然的
规范都要能追到它防住的那次缺陷**——这也是为什么本文每条规则都带一个"它防什么"，以及为什么在代
码里写「v1 曾这样做、错在哪」的注释要保留：结论没有缺陷撑着，下一个人就会把它优化掉。

---

## D. 验证：绿构建看不到的东西

`tsc --noEmit` 和 `vite build` 都看不到下面这些，所以它们不是可选步骤：

| 要查的东西 | 怎么查 |
| --- | --- |
| 请求数 | 网络面板计数。改 `createStreamQuery`、`useTabRoute` 或 `TabPanel` 骨架之后必查——一个 list 一个 Request 一个 Response |
| 语言冻结 | 挂载后切中文再切回，重点断言 `DataTable` 的**表头带**；不要拿 fixture 里的词当探针 |
| PureCSS | 点击与读取自定义属性放在**同一个同步任务** |
| 命中区 | `elementFromPoint` 在盒子外 2px 处取值；读 `::before`（`content: none` 就是没长） |
| 对比度 | 采样**画出来的像素**，`getComputedStyle` 算不出半透明叠加的结果；两种主题都要查 |
| 手机 | 393px 下 `scrollWidth - clientWidth === 0`；每个浮层都从其他浮层里打开一次 |
| 写操作 | **只能对着构建产物验证**：mock worker 在 `closeBundle` 才被搬到根目录，dev server 下每个 RPC 都 404，而读会明显坏、写不会 |
| 上线后 | 比对线上与本地的 bundle hash。文档带 `max-age=3600`，浏览器可以拿旧的渲染，看起来完全像代码 bug |

本环境的两个坑：CDP 标签页的 `visibilityState` 常常是 `hidden`，rAF 被节流，**CSS transition 会
冻在中途**——先 `screenshot` 强制绘制再读值；以及每个验证服务器都会一直活着，累积起来会把构建
OOM 掉（`Terminated` 而没有任何诊断），用完就关。

---

## E. 一页速查

| 遇到 | 默认答案 |
| --- | --- |
| 要等的数据 | 返回 Promise 的 `createMemo` + `<Loading>`；不要 `createResource` |
| 刷新时的占位 | `pending()`，且**不卸载**子树 |
| 挂载后的初始化 | `onSettled`，cleanup 用 `return` |
| 用户写操作 | `action` + `createOptimistic`；mutator 返回新值 |
| 新页面 | 在 `src/routes/` 建文件；地址从 `paths` 拿 |
| tab 页 | `[[tab]].tsx` 一个可选段 + `useTabRoute` |
| 点击改变的像素 | CSS（`:checked`/`[open]`/`[aria-busy]`/`:has()`） |
| 宽高 | 查 `tailwind-docs/width.md`；关键字 → `size-*` → 数字档位 → 命名档位 → 最后才 `[…]` |
| 复用的数值 | `@theme` 令牌 |
| 复用的一组声明 | `@utility`，不是普通 `.class` |
| 响应式 | 组件级 `@container`，页面级 `md:` |
| variant 表 | `Record<K, string>` + `cn()`；不要 `cva` |
| 圆角 | 控件 `rounded-full`，卡片 `rounded-3xl` |
| 字符串（页面/布局） | `t('section.key')` |
| 字符串（`ui/`、`lib/`） | `tr('section.key', 'English')` |
| 一个没有文字的按钮 | `<Button size="icon-md" aria-label="…" />`，别自己写 |
