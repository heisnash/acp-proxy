# Tailwind CSS v4 新特性一览（本项目适用）

> 本项目使用 `tailwindcss@4.3.3` + `@tailwindcss/vite@4.3.3`（`node_modules` 实测版本），样式入口是 `src/styles/index.css`，**没有 `tailwind.config.js`，也没有 `postcss.config.js`**——这是 v4 的正确形态（CSS-first 配置），不要再把它们加回来。
>
> **结论先行：新写的样式，应尽量用本文列出的 v4 能力，而不是照搬 v3 的写法（JS config、`safelist`、手写 `@keyframes` 类、`html.dark .xxx { … !important }` 覆盖、手写 `mask-image`/滚动条 CSS、插件补齐 3D 变换/容器查询）。** 项目里已经在用其中一部分（`@theme` 令牌、`@container`、`has-[…]`、`group-has-*`、`starting:`、`transition-discrete`、`field-sizing`、`size-*`），后续开发请沿着这条线走。

参考来源：
- [Tailwind CSS v4.0 发布说明](https://tailwindcss.com/blog/tailwindcss-v4)（引擎重写、CSS-first 配置、容器查询、3D 变换、渐变扩展、`@starting-style`、`not-*`）
- [Tailwind CSS v4.1 发布说明](https://tailwindcss.com/blog/tailwindcss-v4-1)（`text-shadow-*`、`mask-*`、彩色 `drop-shadow`、`overflow-wrap`、`pointer-*`、安全对齐、`@source not` / `@source inline()`、一批新变体）
- [Tailwind CSS v4.3 发布说明](https://tailwindcss.com/blog/tailwindcss-v4-3)（同时覆盖 v4.2：新中性色板、逻辑属性工具、`font-features-*`；以及 v4.3：滚动条工具、`@container-size`、`zoom-*`、`tab-*`、堆叠/复合 `@variant`、函数式工具的默认值）
- 本目录 [`tailwind-docs/`](./tailwind-docs/)：官方文档 197 篇的离线 Markdown（由 [`tools/mdx-to-md.mjs`](./tools/mdx-to-md.mjs) 从 `tailwindlabs/tailwindcss.com` 的 MDX 源码编译而来），每篇 frontmatter 里有 `url` 和 `source` 可回溯。下文提到的工具类都能在这里查到完整表格，例如 [`tailwind-docs/theme.md`](./tailwind-docs/theme.md)、[`tailwind-docs/functions-and-directives.md`](./tailwind-docs/functions-and-directives.md)、[`tailwind-docs/hover-focus-and-other-states.md`](./tailwind-docs/hover-focus-and-other-states.md)。

浏览器基线（v4 的硬性要求，来自 [`compatibility.md`](./tailwind-docs/compatibility.md)）：**Chrome 111 / Safari 16.4 / Firefox 128**。v4.1 补了一批降级回退（`oklab` 颜色、`@property` 依赖的阴影与变换、透明度修饰符、渐变插值），老 Safari 上不再整块失效，但仍以上述版本为准。

---

## 1. CSS-first 配置：`@theme` 就是配置文件

v4 把设计令牌从 JS 搬进 CSS。`@theme` 里的每个变量既是**主题令牌**，又会真实输出成 `:root` 上的 CSS 变量，同时**自动生成对应的工具类**。

```css
@import "tailwindcss";

@theme {
  --color-primary: #3b82f6;        /* → bg-primary / text-primary / border-primary … */
  --breakpoint-3xl: 120rem;        /* → 3xl:* 断点变体 */
  --ease-out-quart: cubic-bezier(0.22, 1, 0.36, 1);  /* → ease-out-quart */
  --text-2xs: 11px;                /* → text-2xs */
}
```

本项目 `src/styles/index.css` 的 `@theme` 块已经是这个用法（品牌色、shadcn 语义令牌、`--text-2xs`/`--text-13` 这类补充字号、`--ease-*` 曲线）。要点：

- **命名空间决定生成什么工具类**：`--color-*` → 颜色类，`--text-*` → 字号，`--font-*` → 字体族，`--ease-*` → 过渡曲线，`--animate-*` → `animate-*`，`--breakpoint-*` → 响应式变体，`--container-*` → 容器查询尺寸与 `max-w-*`。完整命名空间表见 [`theme.md`](./tailwind-docs/theme.md)。
- **带修饰的子键**：`--text-2xl--letter-spacing`、`--text-base--line-height` 这类"令牌的令牌"会挂到对应工具类上。项目用它给 `text-2xl` 及以上加负字距，这正是 v4 才有的写法。
- `@theme inline { … }`：当令牌的值引用**另一个变量**时必须用 `inline`，否则工具类里引用的是令牌本身，解析位置在 `:root`，深层覆盖会失效。
  ```css
  @theme inline {
    --font-sans: var(--font-inter);   /* .font-sans { font-family: var(--font-inter) } */
  }
  ```
- `@theme static { … }`：强制输出所有变量（即使没有任何类用到），适合需要在运行时读取令牌的场景。
- 清空默认某一族令牌：`--color-*: initial;`（整族）或 `--*: initial;`（全部）。

**使用场景**：任何"要在多处复用的数值"——颜色、间距节奏、字号、动效曲线、断点。写死在组件 class 里的魔法数（`text-[11px]` 这种）应该上升成 `@theme` 令牌，项目已经这么做过一次（`--text-2xs`）。

如果确实需要加载 v3 遗产：`@config "../tailwind.config.js"` 和 `@plugin "some-plugin"`。注意 **v4 不会自动读取 `tailwind.config.js`**——项目 CSS 里那段长注释记录的就是这个坑（文件存在但从未生效，还被扫描器当普通源文件误采了一个类名）。

---

## 2. 令牌即 CSS 变量：`var()`、`--alpha()`、`--spacing()`

因为令牌就是原生 CSS 变量，自定义 CSS、内联样式、JS 动画库都能直接引用：

```css
.custom-panel {
  border-color: var(--color-border);
  transition-timing-function: var(--ease-out-quart);
}
```

两个构建期函数（[`functions-and-directives.md`](./tailwind-docs/functions-and-directives.md)）：

```css
.a { color: --alpha(var(--color-lime-300) / 50%); }  /* → color-mix(in oklab, …, transparent) */
.b { margin: --spacing(4); }                          /* → calc(var(--spacing) * 4) */
```

`--spacing()` 也能进任意值，用来做"节奏对齐的计算值"：

```html
<div class="py-[calc(--spacing(4)-1px)]">…</div>
```

**使用场景**：项目里手写 CSS 的地方（`.glass-panel`、`.aurora`、图表动画）应优先引用令牌变量，而不是重复写 `rgba(…)` 字面量——这样换主题时只改 `@theme` 和 `html.dark` 的变量赋值。`theme()` 函数（`theme(spacing.12)`）已废弃，不要新写。

---

## 3. 动态值：不用再扩配置、也不用处处写任意值

v4 的很多工具类是**动态推导**的，没在主题里列出的值也能用：

```html
<!-- 间距/尺寸整体由单个 --spacing 变量推导，任意整数都成立 -->
<div class="mt-8 w-17 pr-29">…</div>

<!-- 网格列数不再受配置限制 -->
<div class="grid grid-cols-15">…</div>

<!-- 布尔 data 属性直接当变体用，无需声明 -->
<div data-current class="opacity-75 data-current:opacity-100">…</div>
```

任意值的两种语法要分清：

- `[…]` 传**字面值**：`w-[32rem]`、`bg-[#bada55]`、`grid-cols-[1fr_500px_2fr]`
- `(…)` 传**CSS 变量**（`var()` 的简写）：`bg-(--brand)`、`zoom-(--preview-zoom)`，等价于 `bg-[var(--brand)]`
- 需要指明数据类型时：`text-(length:--my-size)`、`bg-(image:--my-img)`

**使用场景**：以前为了一个奇怪的数值去改配置或写长长的任意值，现在多数情况直接写数字即可。反过来说，**反复出现的字面量应该收敛成令牌**（见第 1 节）。

---

## 4. 自定义工具与变体：`@utility` / `@custom-variant` / `@variant`

v3 里这些要写 JS 插件，v4 全在 CSS 里。

### 4.1 `@utility`——自定义工具类（能配合所有变体）

```css
/* 静态工具 */
@utility glass-panel {
  background-color: var(--color-card);
  backdrop-filter: blur(16px) saturate(180%);
}

/* 函数式工具：值可来自主题键、裸值、任意值 */
@utility tab-* {
  tab-size: --value(integer, --default(4));   /* --default(…) 是 v4.3 新增 */
}
```

关键差别：**用 `@utility` 定义的类会被当作真正的工具类**——支持 `hover:glass-panel`、`md:glass-panel`，也参与 `utilities` 层的优先级排序。项目现在大量样式是写在普通 `.class` 里的（`.glass-panel`、`.liquid-glass`、`.pill-tabs-container`），这些**普通类不能被变体前缀修饰**，且优先级和工具类互相打架（CSS 里那 41 处 `!important` 有一部分就是这个后果）。新增可复用视觉样式时优先用 `@utility`。

### 4.2 `@custom-variant`——自定义变体

```css
@custom-variant theme-midnight (&:where([data-theme="midnight"] *));
/* → theme-midnight:bg-black、theme-midnight:text-white */
```

项目有四套主题（`blue`/`pink`/`purple`/`dark`，见 `src/stores/theme.ts`），主题差异现在靠"改 `:root` 变量 + 少量 `html.dark .xxx` 覆盖"实现。需要**结构性**差异（不只是换色）时，`@custom-variant` 比再堆一层后代选择器干净得多。

### 4.3 `@variant`——在 CSS 里套用变体（v4.3 支持堆叠与复合）

```css
.button {
  background: var(--color-sky-500);

  @variant hover:focus {          /* 堆叠：hover 且 focus */
    background: var(--color-sky-600);
  }
  @variant hover, focus {         /* 复合：hover 或 focus 共享同一块 */
    background: var(--color-sky-600);
  }
}
```

### 4.4 `@apply` 与 `@reference`

`@apply` 仍然可用，但请当逃生舱：主要用于覆盖第三方库样式（项目里 Kobalte 相关的场合）。如果要在**独立的 CSS 文件/组件 `<style>`** 里用 `@apply` 或 `@variant`，必须先 `@reference "…/index.css"` 把主题引进来（只引用、不重复输出 CSS）。

---

## 5. 暗色模式：本项目最值得动的一处

v4 的 `dark:` 默认跟随 `prefers-color-scheme`。要改成类名驱动，只需一行：

```css
@import "tailwindcss";

@custom-variant dark (&:where(.dark, .dark *));
```

**现状核对**：`src/stores/theme.ts:293` 用 `root.classList.toggle('dark', …)` 切换 `html.dark`；`src/styles/index.css` 里**没有** `@custom-variant dark`；`src/` 的 markup 里 `dark:` 变体用了 **0 次**；取而代之的是 `html.dark` 下约 41 处 `!important`，逐个覆盖 `.bg-white\/70`、`.hover\:bg-black\/5:hover`、`.divide-white\/40 > …`、`.bg-gray-100`、`.bg-blue-50` 等工具类。

这套覆盖能工作，但代价明确，而且 CSS 里的注释已经踩过全部三种坑：必须为每个 `hover:` 变体单独再写一条选择器（漏了就是暗色下悬停不可见）、必须手工排除真正要保持深色的 `bg-black/20..80` 遮罩、`divide-*` 还要同时写 `>` 和 `~` 两种形态。每新增一个组件用到的白色/灰色工具类，这张表就得再长一行。

建议：**加上 `@custom-variant dark` 之后，新组件直接写 `bg-white dark:bg-white/5`、`hover:bg-black/5 dark:hover:bg-white/10`**，让暗色差异跟在使用处，而不是集中在一张需要人工维护的覆盖表里。存量覆盖不必一次性清掉——它现在是正确的——但不应该继续增长。语义令牌那部分（`--color-card`、`--color-border` 在 `html.dark` 里重新赋值）本来就是 v4 推荐做法，继续保持。

配套的两个工具类：

- `scheme-light` / `scheme-dark` / `scheme-light-dark` / `scheme-only-dark`（`color-scheme`）——让浏览器原生 UI（滚动条、表单控件、`<dialog>` 默认样式）跟着变暗。项目在 `html.dark` 里手写了 `color-scheme: dark`，等价，但新写的局部深色区域用 `scheme-dark` 更省事。
- `inverted-colors:` 变体——系统开启反色时（阴影会被反成白色）可以 `inverted-colors:shadow-none`。

---

## 6. 内容检测：不用配 `content`，需要时用 `@source`

v4 自动扫描项目文件，自动跳过 `.gitignore` 里的路径和二进制文件。三个显式控制手段（[`detecting-classes-in-source-files.md`](./tailwind-docs/detecting-classes-in-source-files.md)）：

```css
@import "tailwindcss";

@source "../node_modules/@my-company/ui-lib";   /* 补扫默认被排除的目录 */
@source not "./src/legacy";                     /* 排除大目录，加快构建（v4.1） */
@source inline("{hover:,}bg-red-{50,{100..900..100},950}");  /* 安全名单，替代 v3 safelist（v4.1） */
```

`@source inline()` 支持大括号展开，也支持 `@source not inline("container")` 反向排除。**v4 没有 `safelist` 配置项**，运行时拼出来的类名（例如按主题名拼 `bg-${color}-600`）只能靠 `@source inline()` 兜住——或者干脆别拼，改用完整类名映射表。项目 `src/stores/theme.ts` 用的是完整类名/CSS 变量而非字符串拼接，符合 v4 的扫描模型，保持即可。

---

## 7. 容器查询：核心功能，不需要插件

```html
<div class="@container">
  <div class="grid grid-cols-1 @sm:grid-cols-3 @lg:grid-cols-4">…</div>
</div>

<!-- 上限与区间 -->
<div class="@container">
  <div class="@max-md:grid-cols-1 @min-md:@max-xl:hidden">…</div>
</div>

<!-- 命名容器，避免嵌套歧义 -->
<div class="@container/sidebar">
  <div class="@lg/sidebar:flex">…</div>
</div>

<!-- v4.3：需要 cqb/cqh（依赖块方向尺寸）时用 size 容器 -->
<div class="@container-size">
  <div class="h-[50cqb]">…</div>
</div>
```

**使用场景**：卡片、侧栏、表格行这类"同一个组件放在不同宽度容器里"的情况——比视口断点更准确。项目已有 5 处 `@container`，新写的可复用组件应默认考虑容器查询而不是 `md:`/`lg:`。尺寸档位由 `--container-*` 令牌控制（同时也是 `max-w-*` 的来源）。

---

## 8. 变体大扩容：先查表，再想着写自定义 CSS

v4 的变体表（完整版见 [`hover-focus-and-other-states.md`](./tailwind-docs/hover-focus-and-other-states.md)）已经覆盖了绝大多数以前要手写选择器的场景。挑对本项目有用的：

| 变体 | 作用 | 典型用途 |
| --- | --- | --- |
| `not-*` | `:not()`，也能否定媒体/`@supports` 查询 | `not-hover:opacity-75`、`not-supports-[backdrop-filter]:bg-white` |
| `in-*` | 像 `group-*` 但**不需要**父元素加 `group` 类 | `in-[details]:mt-2`、`in-focus:text-primary` |
| `has-*` / `group-has-*` / `peer-*` | 父级根据子级状态变化 | 项目已用 6 + 7 处 |
| `*` / `**` | 直接子元素 / 所有后代 | `*:mt-2`、`**:data-[slot=icon]:size-4` |
| `nth-*` / `nth-last-*` / `nth-of-type-*` | 任意 `nth` 公式 | 斑马纹、错位动画延迟 |
| `starting` | `@starting-style`，纯 CSS 进场动画 | 项目已用 4 处 |
| `inert` | `[inert]` 元素 | 抽屉打开时背景内容 |
| `details-content` | `<details>` 的内容容器本身（v4.1） | 折叠面板间距，不用包一层 div |
| `user-valid` / `user-invalid` | 只在用户交互过后才显示校验态（v4.1） | 表单——避免加载即满屏红框 |
| `pointer-coarse` / `pointer-fine` / `any-pointer-*` | 按输入设备精度分支（v4.1） | 触屏放大点击区：`pointer-coarse:p-4` |
| `noscript` | JS 被禁用时（v4.1） | 降级提示 |
| `open` | `<details>`/`<dialog>`/**popover 打开**态 | 项目用了 `[popover]`，可直接 `open:` |
| `supports-*` | 特性检测 | 替代手写 `@supports` |
| `motion-safe` / `motion-reduce` | 动效偏好 | 项目有 8 处手写 `prefers-reduced-motion` 媒体查询，工具类侧可直接用变体 |
| `forced-colors` / `contrast-more` | 高对比/强制颜色 | 无障碍 |

**使用场景**：写自定义 CSS 之前先在这张表里找一遍。项目里 `@media (prefers-reduced-motion: …)` 有 13 个块，这是合理的（它们在给自写的 `@keyframes` 类兜底），但组件层面的动效开关用 `motion-reduce:animate-none` 更直接，也不必每加一个动画就再补一个媒体查询块。

---

## 9. 进出场动画：`starting:` + `transition-discrete` + `--animate-*`

v4 让"元素出现/消失的过渡"可以完全不用 JS：

```html
<div popover id="menu" class="transition-discrete starting:open:opacity-0 open:opacity-100 transition-opacity">
  …
</div>
```

- `starting:`（`@starting-style`）给出"刚插入 DOM 时的起始值"；
- `transition-discrete`（`transition-behavior: allow-discrete`）让 `display`/`overlay` 这类离散属性也能参与过渡——这才是 `hidden` ↔ 可见能做动画的关键。项目 `ActionSheet` 已经在用这一对。

自定义动画在 v4 里属于主题的一部分，把 `@keyframes` 写进 `@theme` 即可获得工具类：

```css
@theme {
  --animate-wiggle: wiggle 1s ease-in-out infinite;

  @keyframes wiggle {
    0%, 100% { transform: rotate(-3deg); }
    50%      { transform: rotate(3deg); }
  }
}
```

**现状核对**：项目 `src/styles/index.css` 有 **41 个 `@keyframes`**、**0 个 `--animate-*` 令牌**，动画通过手写类（`.animate-fade-up`、`.animate-materialize`、`.animate-ping-slow` 等）和 `@plugin "tailwindcss-animate"` 提供的 `animate-in`/`animate-out`（markup 里各 30 / 19 次）暴露出来。

两点值得注意，但**都不要顺手改**（改动会波及全站动效，属于独立任务）：

1. 手写的 `.animate-xxx` 类和 Tailwind 自己的 `animate-*` 命名空间在同一个名字空间里，重名会静默相互替换——CSS 注释里已经记过一次 `.animate-materialize` 被替换的事故。改成 `@theme { --animate-materialize: … }` 就不存在这个问题，还自动获得 `md:animate-materialize`、`motion-reduce:animate-none` 这类变体能力。
2. `tailwindcss-animate` 是 v3 时代的 JS 插件，靠 `@plugin` 兼容加载。它的 `animate-in`/`animate-out`/`animate-duration-*` 语义在 v4 里可以由 `starting:` + `transition-discrete` + `@theme` 动画令牌覆盖。要迁移时按组件逐个替换，别整体删插件。

**新写动画的默认选择**：能用 `transition-*` + `starting:` 表达的进出场，不要引入 keyframes；需要 keyframes 的，写成 `@theme` 里的 `--animate-*`。

---

## 10. 阴影体系：四层可叠加 + 文字阴影 + 彩色投影

```html
<!-- 外阴影 / 内阴影 / 外环 / 内环，可同时叠加 -->
<div class="shadow-md inset-shadow-sm ring ring-black/5 inset-ring inset-ring-white/10">…</div>

<!-- v4.1：文字阴影，支持颜色与透明度修饰符 -->
<h1 class="text-shadow-lg text-shadow-sky-300/30">…</h1>

<!-- v4.1：彩色 drop-shadow（作用于 SVG/透明图形轮廓） -->
<svg class="fill-cyan-500 drop-shadow-xl drop-shadow-cyan-500/50">…</svg>
```

注意 v3 → v4 的档位平移（[`upgrade-guide.md`](./tailwind-docs/upgrade-guide.md)）：`shadow` → `shadow-sm`、`shadow-sm` → `shadow-xs`，`rounded` → `rounded-sm`、`rounded-sm` → `rounded-xs`，`blur`/`backdrop-blur`/`drop-shadow` 同理；`ring` 默认宽度从 3px 变 1px（要 3px 写 `ring-3`）；`outline-none` → `outline-hidden`。**从 v3 时代的示例或旧项目里抄样式时，这几个名字必须换**，否则视觉会静默偏移一档。

项目的玻璃质感现在靠手写 `box-shadow`（`inset 0 1px 0 …` + 外阴影）实现——那是多层组合，`inset-shadow-*` + `shadow-*` 的工具类组合可以表达同样的东西，新组件可以直接用工具类而不必再写 CSS 类。

---

## 11. 渐变：角度、径向、锥形、插值空间

```html
<div class="bg-linear-45 from-indigo-500 via-purple-500 to-pink-500">…</div>
<div class="bg-radial-[at_25%_25%] from-white to-zinc-900 to-75%">…</div>
<div class="bg-conic/[in_hsl_longer_hue] from-red-600 to-red-600">…</div>

<!-- 插值空间修饰符：两端色相差很远时，oklch/hsl 比默认 oklab 更鲜艳 -->
<div class="bg-linear-to-r/oklch from-indigo-500 to-teal-400">…</div>
```

v3 的 `bg-gradient-to-r` 已改名 `bg-linear-to-r`。项目的 `.aurora` 是六个 `radial-gradient` 手写叠加——这种多层背景保持手写是合理的；但单层渐变（标题渐变文字、按钮高光）用工具类即可。

---

## 12. 遮罩 `mask-*`（v4.1）

v4.1 提供了一套**可组合**的遮罩工具类，按"要遮哪一边"来思考，而不是拼渐变字符串：

```html
<!-- 单边线性遮罩 -->
<div class="mask-b-from-20% mask-b-to-80% bg-[url(/img/mountains.jpg)]"></div>

<!-- 线性 + 径向组合 -->
<div class="mask-b-from-50% mask-radial-[50%_90%] mask-radial-from-80% …"></div>

<!-- 图片遮罩 -->
<div class="mask-[url(/img/shape.svg)] mask-contain mask-center"></div>
```

**现状核对**：项目 CSS 里有 8 处 `mask-image` 和 5 处 `-webkit-mask-image` 手写声明（图标裁切、渐隐边缘之类）。这些是 `mask-*` 工具类的直接替代目标——用工具类还能顺带获得变体支持（`md:mask-none`、`dark:mask-t-from-0%`）。完整 API 见 [`mask-image.md`](./tailwind-docs/mask-image.md)（篇幅很大，是 v4.1 最深的一块）。

---

## 13. 文本与排版

```html
<!-- v4.1：细粒度换行 -->
<p class="wrap-break-word">超长单词/URL 不再撑破布局</p>
<div class="flex"><div class="wrap-anywhere">flex 子项内换行，免去手写 min-width: 0</div></div>

<!-- v4.2：OpenType 特性逃生舱（优先用 tabular-nums 这类高层工具类） -->
<td class='font-features-["tnum"]'>1,234.56</td>

<!-- v4.3：tab 字符渲染宽度 -->
<pre class="tab-2">…</pre>

<!-- 其它常用 -->
<p class="text-balance">标题折行更均衡</p>
<p class="text-pretty line-clamp-3">正文避免孤字</p>
<p class="text-base/7">字号/行高一次写完</p>
```

`wrap-anywhere` 专治 flex 容器里的长邮箱/长 ID 溢出——项目有 `MonoId`、`DataTable` 这类展示长标识的组件，是直接受益点。字距/行高这类"跟着字号走"的值，用第 1 节的 `--text-*--letter-spacing` 令牌表达（项目已实践）。

---

## 14. 布局与对齐

```html
<!-- v4.1：安全对齐——空间不足时自动退回 start，不再两头溢出 -->
<ul class="flex justify-center-safe gap-2">…</ul>
<div class="grid items-center-safe">…</div>

<!-- v4.1：对齐到最后一行文字的基线 -->
<div class="grid grid-cols-[1fr_auto] items-baseline-last">…</div>

<!-- v3.4 起就有、但 v4 项目里应成为默认：一次设定宽高 -->
<div class="size-10">…</div>

<!-- v4.2：逻辑属性（书写方向无关） -->
<div class="mbs-6 mbe-2 pbs-4 pbe-8 border-bs border-be-2">…</div>
<div class="block-64 inline-full max-block-screen min-inline-0">…</div>
<div class="absolute inset-s-0 inset-e-4 inset-bs-2 inset-be-8">…</div>
```

`size-*` 项目里已用 52 次，保持。逻辑属性方面注意：**`start-*` / `end-*` 已被标记废弃**，新代码用 `inset-s-*` / `inset-e-*`，与 `inset-bs-*` / `inset-be-*` 对称。项目目前是纯 LTR 中英文界面，逻辑属性不是必需品；但 `ps-*`/`pe-*`/`ms-*`/`me-*` 这类写法零成本，未来要做 RTL 时省一次全量替换。

---

## 15. 表单与系统 UI

```html
<textarea class="field-sizing-content min-h-16"></textarea>  <!-- 随内容自增高，不用 JS -->
<input required class="border user-invalid:border-red-500 user-valid:border-green-500" />
<input type="checkbox" class="accent-primary" />
<input class="caret-primary selection:bg-primary/20" />
<div class="scheme-dark">…</div>  <!-- 原生控件/滚动条跟着变暗 -->
```

`field-sizing-content` 项目已用 1 处；`user-valid`/`user-invalid` 是表单校验的正确默认（避免页面一加载就满屏红）。

---

## 16. 滚动条（v4.3）：第一方工具类

```html
<div class="overflow-auto scrollbar-thin scrollbar-thumb-slate-900/60 scrollbar-track-slate-900/10">…</div>
<div class="overflow-auto scrollbar-gutter-stable">…</div>   <!-- 滚动条出现时不跳版 -->
<div class="overflow-auto scrollbar-none">…</div>
```

档位：`scrollbar-auto` / `scrollbar-thin` / `scrollbar-none`（`scrollbar-width`），`scrollbar-thumb-*` / `scrollbar-track-*`（支持透明度修饰符），`scrollbar-gutter-auto` / `-stable` / `-both`。

**现状核对**：项目此前自写过一个 `.scrollbar-thin`，与 v4.3 新增的同名第一方工具类撞车（CSS 注释与决策日志里记录了这次冲突，现已移除自写版本）。"本项目不显示滚动条"的规则目前用 `scrollbar-width: none` + `::-webkit-scrollbar { display: none }` 手写在 `html` 和 `.no-scrollbar` 上——用 `scrollbar-none` 工具类可以在组件层直接表达，避免再添自定义类。需要防跳版的容器（表格、抽屉）用 `scrollbar-gutter-stable`。

---

## 17. 3D 变换与 `zoom`

```html
<div class="perspective-distant">
  <article class="transform-3d rotate-x-51 rotate-z-43 translate-z-6 backface-hidden">…</article>
</div>

<div class="zoom-125">放大</div>              <!-- v4.3，CSS zoom -->
<div class="zoom-(--preview-zoom)">…</div>
```

3D 相关：`perspective-*`、`perspective-origin-*`、`rotate-x/y/z-*`、`scale-z-*`、`translate-z-*`、`transform-3d`、`transform-flat`、`backface-visible/hidden`。v3 需要插件或手写，现在是核心能力。

**使用场景**：卡片翻转、倾斜悬停、"液态玻璃"层次感。`zoom-*` 适合预览/缩略图整体缩放（连带布局一起缩，和 `scale-*` 只做视觉变换不同）。

---

## 18. 色板（v4.0 / v4.2）

- 默认色板整体从 `rgb` 迁到 `oklch`（P3 广色域，更鲜艳），透明度修饰符走 `color-mix(in oklab, …)`，所以 `bg-primary/50` 对**任意**颜色（含 CSS 变量、`currentColor`）都成立。
- v4.2 新增四个中性偏色板：`mauve`、`olive`、`mist`、`taupe`——比 `gray`/`zinc`/`neutral`/`stone`/`slate` 多一点性格。项目的灰阶目前散落在 `gray-*` 和自定义 `rgba(255,255,255,…)` 之间，若要统一"暖一点/冷一点"的中性色，这四个是现成选项。

---

## 19. 与 `clsx` / `tailwind-merge` 的配合（**没有 `cva`**）

项目只装了 `clsx@2` 和 `tailwind-merge@3`，两者由 `lib/utils.ts` 的 `cn()` 封装。
`class-variance-authority` **已经移除，且不要再引入**——v1 装过 0.7，v2 没有。要点：

- `tailwind-merge` **必须是 v3+** 才认识 v4 的类名语法（`bg-(--var)`、`inset-shadow-*`、`text-shadow-*` 等）——当前版本正确。
- variant 表就是一个 `Record<Variant, string>` 常量，取值 `variantStyles[props.variant ?? 'primary']`，
  再交给 `cn()` 合并。`Button.tsx` 是范例：七个 variant、七个 size 各一张表，尺寸表还顺手把
  “哪些 size 是圆形”这件事收在一个 `Set` 里。这比 `cva` 少一个依赖、少一层类型推导，
  而 `cva` 真正提供的两件事（默认值、组合 variant）在这里分别是 `??` 和一次 `cn()`。
- v4 的动态值（`grid-cols-15`、`w-17`）可以直接写在这些表里，不需要在任何地方登记。
- **不要**在表里或模板字符串里拼类名片段（`` `bg-${color}-500` ``）：v4 扫描器只认完整类名，
  拼出来的类不会被生成。要么写完整类名映射表，要么用 `@source inline()` 兜住（见第 6 节）。

---

## 20. 落地建议（新代码检查清单）

写新组件/样式时，按顺序自查：

1. **要复用的数值？** → 进 `@theme` 当令牌（`--color-*`/`--text-*`/`--ease-*`/`--animate-*`），不要散落字面量；引用别的变量时记得 `@theme inline`。
2. **要复用的一组声明？** → 用 `@utility` 定义，不要写普通 `.class`——只有 `@utility` 才能被 `hover:`/`md:`/`dark:` 前缀修饰。
3. **暗色差异？** → 先在 CSS 里加 `@custom-variant dark (&:where(.dark, .dark *))`，然后在组件上写 `dark:*`；不要再往 `html.dark .xxx { … !important }` 那张覆盖表里加行。
4. **响应式？** → 组件级优先 `@container` + `@sm:`/`@max-md:`，页面级才用 `md:`/`lg:`。
5. **状态/关系选择器？** → 先查第 8 节变体表（`has-*`、`in-*`、`not-*`、`nth-*`、`**`、`details-content`、`user-invalid`、`pointer-coarse`…），确认表里没有再写 CSS。
6. **进出场动画？** → `transition-*` + `starting:` + `transition-discrete`；需要 keyframes 时写成 `@theme` 里的 `--animate-*`，不要新增手写 `.animate-xxx` 类（会和 Tailwind 的 `animate-*` 命名空间撞车）。
7. **阴影/圆角？** → 用 v4 档位（`shadow-sm` 是旧 `shadow`，`ring` 是 1px），需要层次感用 `inset-shadow-*` + `inset-ring-*` 叠加，别手写 `box-shadow`。
8. **遮罩/渐隐边缘？** → `mask-*` 工具类，不要新写 `mask-image` / `-webkit-mask-image`。
9. **长文本/长 ID 会溢出？** → flex 容器内用 `wrap-anywhere`，普通块用 `wrap-break-word`；标题加 `text-balance`，正文 `text-pretty`。
10. **居中可能溢出？** → `justify-center-safe` / `items-center-safe`。
11. **可滚动容器？** → 本项目**没有可见滚动条**：用 `.no-scrollbar`（隐藏并回收滚动条槽位），需要给被裁切的边缘一点提示时用 `.scroll-quiet`（滚动驱动的边缘渐隐）。需要防跳版才加 `scrollbar-gutter-stable`；不要自写 `::-webkit-scrollbar`——也**不要**用 `scrollbar-thin`：Chrome 里只要把标准属性 `scrollbar-width` 设成非 `auto`，所有 `::-webkit-scrollbar-*` 规则就会失效，v1 手写的那份因此在十一个调用点上一次都没生效过。
12. **输入框/文本域？** → `field-sizing-content` 自增高，校验态用 `user-invalid:`。
13. **触屏点击区？** → `pointer-coarse:` 放大，而不是拿视口宽度猜设备。
14. **类名是拼出来的？** → 改成完整类名，或 `@source inline()` 显式安全名单。
15. **从旧示例抄样式？** → 检查 `bg-gradient-*`→`bg-linear-*`、`shadow`/`rounded`/`blur` 档位平移、`ring`→`ring-3`、`outline-none`→`outline-hidden`，以及有没有假设 `tailwind.config.js` 生效（本项目没有该文件，且 v4 不会自动读取）。
16. **这个像素是点击时变的吗？** → 那它不该经过 JS。见第 21 节 **PureCSS 优先**，这是本项目对交互状态的第一顺位选择，优先级高于上面任何一条。
17. **要写一个宽度或高度？** → 先去 [`tailwind-docs/width.md`](./tailwind-docs/width.md) / [`tailwind-docs/height.md`](./tailwind-docs/height.md) 里挑最接近的内置档位，不要随手写 `w-[137px]`。见第 22 节。

保持这些默认选择，能让样式层持续贴合 v4 的设计意图：**设计令牌在 CSS 里、变体在类名里、自定义 CSS 越少越好**，也更容易被理解 v4 心智模型的开发者（和 AI 编码工具）继续维护。

---

## 21. PureCSS 优先（编码规范）

> **一次点击应该在没有任何 JavaScript 参与的情况下完成视觉变化。**
> JS 只回答"多宽、多高"——随 resize / 字体加载 / 语言切换而变的东西，测一次写成 CSS 变量；
> CSS 回答"当前是哪一个"——每次点击都变的东西。

这不是性能洁癖，是 Solid 2 的 **async holding** 决定的。一个 update 只要触到还在 pending 的
async read，整个 update 会被 hold 到它 settle 才提交。`/collection` 的 tab 直接喂给列表的
stream query，所以"用 effect 把 `--seg-x` 写到选中的 label 上 + 用 class 切换激活色"这种写法，
会等 mock RPC 回来才落地：点击与变化之间出现肉眼可见的迟滞。v1 的同一个组件是纯 CSS 驱动，
所以点击不受 JS 执行速度影响，切换是丝滑的——迁移时丢掉这一点，就是丢掉这个组件的全部手感。

### 判断口径：三个问题

1. **这个像素随什么变化？** 每次点击 → 交给 CSS。resize / 字体加载 / 语言切换 / `size` 或
   `iconOnly` 变化 → JS 测量，但结果写成 CSS 变量，一次写入、多次使用。
2. **浏览器是不是已经持有这个状态？** `:checked`、`:hover`、`:focus-visible`、`:active`、
   `:disabled`、`details[open]`、`dialog[open]`、`[aria-busy]`、`:has()`、`:user-invalid` 都是免费的，
   不需要框架搬运，也不会排进 update 队列。
3. **需要框架把状态搬到 DOM 上吗？** 如果需要，这条像素就已经被排队了——排在谁后面你不知道。

### 可用机制

- **隐藏 radio + `:has()`**：每段一个 `input[type=radio]`，用
  `:has(> input:nth-of-type(N):checked)` 解析出 `--i`，或直接把 `--seg-x-N/--seg-w-N` 映射到
  `--seg-x/--seg-w`。radio 必须同时给 `checked`（DOM **属性**，`:checked` 匹配的是它）和
  `defaultChecked`（HTML **特性**，序列化文档里唯一留得下来的东西），Solid 不会由一个推导另一个。
- **把所有候选值预先算好**，让选择器去"选"，而不是让 JS 去"写选中项"。八段就写
  `--seg-x-0…7` 八条规则；这是 PureCSS 的核心手法。
- **一个属性拥有一整套外观**：`aria-busy` 拥有 Button 在途时的全部像素——sweep、`overflow: hidden`、
  `pointer-events: none`、以及"忙但不该看起来禁用"的 `opacity: 1`。组件只写这一个属性。
- **本样式表未分层，所以胜过任何 utility**：Tailwind 的输出在 `@layer utilities` 里，
  未分层声明胜过任何 layer 内声明且与 specificity 无关。所以
  `.seg-tabs > input:checked + label { color: … }` 不需要 `!important`；反过来也意味着调用方
  用 `segmentClass` 传颜色类是**盖不住**它的——这一点必须写在 prop 注释里。

### 代价，也要写进注释

- 组件**不能**再内联写 `--seg-x`/`--seg-w`：内联自定义属性会盖过 `:has()` 规则，把跑针重新钉死。
- 预算的候选值有上限：`MAX_SEGMENTS = 8`，第 9 段会静默停在第 1 段，没有任何警告。
- **CSS 动画只在 name 变化时才重播**，所以"落位"动画得按索引各写一份（`pill-settle-0…7`）；
  按奇偶写只有一半索引会触发（1→3 名字不变，闪光不出现）。

### 怎么验证（别用眼睛）

在**同一个同步任务**里点击并读值——没有 microtask 跑过，就没有任何框架 update 跑过：

```js
labels[to].click();
const segX = getComputedStyle(track).getPropertyValue('--seg-x'); // 已经是目标段的值
```

`design` 的 `SegmentedTabs` 在 dark/1280 与 light/393 两组、`/collection`（glass, content-width）、
`/records/data`（subtle, 等宽算术回退）、`/workspace/overview`（immersive）三条路由上都按此断言过：
`:checked` 与 `--seg-x/--seg-w` 在点击的同一个任务内就到位，四个 label 的 class 列表完全相同
（说明没有任何 class 被切换），沉降后跑针盒与选中 label 盒到小数点后两位一致。
Button 在真实提交路径上 `aria-busy=true` / `disabled` 缺席 / `opacity: 1` / sheen 在跑。

顺带一个本环境的坑：CDP 标签页的 `visibilityState` 常常是 `hidden`，rAF 被节流，**CSS transition 会
冻在中途**——一次探测读到在途按钮 `opacity: 0.5`，实际是"表单从无效变有效"那段 160ms 的
transition 被冻住了。先 `screenshot` 强制一次绘制再读值。

### 反例（仍然该用 JS）

真实测量（content-width 段宽）、网络数据、焦点管理、键盘语义——这些留给 JS。规范要求的不是
"不写 JS"，而是**把 JS 的产物降级成"一次性写入的 CSS 变量"，而不是"每次交互都要跑一遍的写入"**。

---

## 22. 尺寸优先用内置档位（编码规范）

> **要写宽高之前，先打开 [`tailwind-docs/width.md`](./tailwind-docs/width.md) 和
> [`tailwind-docs/height.md`](./tailwind-docs/height.md)，从内置档位里挑最接近的那一个。**
> 自定数字尺寸（`w-[137px]`、`h-[52px]`、`max-w-[860px]`）是最后手段，不是顺手的选择。

这两份文档就在仓库里，查一次的成本远低于一个对不齐的数字。**先查表，再想着写数字**——和第 8 节
「先查变体表」是同一条纪律。

### 挑选顺序（从上往下，能停就停）

1. **关键字**：`w-full` `w-auto` `w-fit` `w-min` `w-max` `h-full` `h-auto` `h-fit`。
   意图是"跟着内容/跟着容器"时，任何数字都是错的答案——它会在内容变化时失效。
2. **`size-*`**：宽高相等就用它，不要写 `w-11 h-11`。本项目的四个圆形按钮档位就是
   `size-8` / `size-9` / `size-10` / `size-11`（32 / 36 / 40 / **44**），44 是触屏最小点击目标。
3. **数字档位**：`w-<number>` / `h-<number>` 解析为 `calc(var(--spacing) * <number>)`，
   也就是全项目共用的 4px 节奏。`w-11`、`p-11`、`gap-11` 因此天然对齐，而
   `w-[44px]` 只是"恰好等于"——`--spacing` 一改就散了。
4. **命名容器档位**（内容列宽用这个，别用数字）：`w-3xs` 256px · `w-2xs` 288 · `w-xs` 320 ·
   `w-sm` 384 · `w-md` 448 · `w-lg` 512 · `w-xl` 576 · `w-2xl` 672 · `w-3xl` 768 ·
   `w-4xl` 896 · `w-5xl` 1024 · `w-6xl` 1152 · `w-7xl` 1280。`max-w-5xl` 就是本项目
   内容列的宽度，写成 `max-w-[1024px]` 是同一个数字的坏写法。
5. **分数与视口**：`w-1/2`、`w-2/3` 解析为 `calc(<fraction> * 100%)`；视口尺寸一律用
   **动态**单位 `h-dvh` / `w-dvw`，不要 `h-screen`——iOS 的地址栏一收起，`vh` 就是错的，
   而本项目的沉浸式布局正依赖这一点。行高用 `h-lh`。
6. **只有到这里**才考虑 `w-[<value>]`；而且如果这个数字会出现第二次，它应该是
   `@theme` 里的一个令牌，用 `w-(--my-token)` 引用，让数字只有一个家。

### v4 拿掉了写自定数字的主要理由

v3 时代 `w-17` 不存在，所以只能写 `w-[68px]`。**v4 的数字档位是动态的**（第 3 节）：`w-17`、
`h-23`、`grid-cols-15`、`mt-31` 直接可用，不需要在任何地方登记。所以"档位里没有这个数"在
v4 里几乎不再是真的——先试一下再说。

### 什么时候自定值是对的

规范约束的是**数字**，不是"任何方括号"。档位表达不了的单位，方括号才是正确答案：

- **`ch`——文字的可读行宽。** `max-w-[62ch]`、`max-w-[68ch]` 说的是"一行多少个字符"，
  这是排版决定（§15：正文行长），`rem` 档位表达不了它。本项目的正文段落用的就是它，
  **不要**把它"修正"成 `max-w-2xl`。
- **`%` / `calc()` 里混了 `env()`**：安全区偏移
  （`pt-[calc(7rem+var(--safe-top))]`）没有档位可选。
- **测出来的值**：由 JS 写进 CSS 变量的几何量（`--seg-x-N`），本来就不该出现在类名里。

### 代价，说清楚

一个自定数字的问题不是"丑"，是**它不参与任何一次统一调整**：`--spacing` 变了它不动，邻居
从 `w-10` 调到 `w-11` 它也不动，于是差 4px 的错位只有在截图里才看得见。命名也是同一件事——
v1 的图标按钮档位是 `icon-sm` 32 / `icon` 40 / `icon-md` **44** / `icon-lg` 48，`md` 比 `lg` 小，
于是手机布局唯一必须命中的那个值（44）成了序列中间的怪名字；v2 把四档改成递增的
`icon-sm` / `icon` / `icon-lg` / `icon-xl`，触屏下限落在刻度顶端。**一个尺寸的名字要能被排序，
一个尺寸的值要能被统一改。** 自定数字两条都做不到。
