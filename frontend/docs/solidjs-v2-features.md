# SolidJS v2 新特性一览（客户端渲染场景）

> **2026-11-18 update: this console is on the stable `solid-js@2.0.1`** (`@solidjs/web` 2.0.1, `@solidjs/router` 2.0.0, `@solidjs/vite-plugin` 3.0.1). What changed from rc.20 and what this upgrade fixed is in [`solid-2.0.1-upgrade.md`](./solid-2.0.1-upgrade.md); the workspace-wide record is `foundation/design/docs/upgrades/solid-2.0.1.md`. Both take precedence over this file where they disagree.
>
> **2026-11 更新：模板已升级到 `solid-js@2.0.0-rc.20`。** rc.1 → rc.20 之间的语义变化（effect 不做比较、`onFlush`、可写派生信号、dev 诊断代码）以及这次修掉的问题，见 [`solid-2-rc20-upgrade.md`](./solid-2-rc20-upgrade.md)。下文写于 rc.1 时期，如果和那份文档冲突，以那份为准。
>
> 本项目使用 `solid-js@^2.0.0-rc.1` / `@solidjs/web@^2.0.0-rc.1`，且构建模式为**纯客户端渲染（CSR/SPA）**，未开启 SSR（详见 `vite.config.ts` 中 `solid({ start: { devtools: false } })`，没有设置 `ssr: true`）。
>
> 本文档只梳理与**客户端渲染**相关、在本项目里能用得上的 v2 新特性；SSR/流式渲染/hydration/server functions 等服务端专属能力不在范围内（如遇到，会明确标注"仅 SSR 相关，本项目不适用"）。
>
> **结论先行：新写的项目代码，应尽量使用本文列出的 v2 新特性，而不是照搬 v1（`solid-js@1.x`）的写法。** 本项目 `src/` 下的代码（`App.tsx`、`routes/users/[id].tsx`）已经在使用其中一部分（`Loading`、`query` + `createMemo`、`class` 字符串写法），后续开发请保持一致。

参考来源：
- [SolidJS 2.0 RC 官方发布说明 — "The Big \<Reveal\>"](https://github.com/solidjs/solid/releases)（权威、最新）
- [SolidJS 2.0 Beta 官方发布说明 — "The \<Suspense\> is Over"](https://github.com/solidjs/solid/discussions/2596)
- [dev.to — What is new in solid-js@2.0?](https://dev.to/lexlohr/what-is-new-in-solid-js20-11hk)
- [InfoQ — SolidJS 2.0 Beta: First-Class Async, Reworked Suspense and Deterministic Batching](https://www.infoq.com/news/2026/05/solidjs-2-async/)
- [morello.dev — SolidJS 2.0 for React Developers: A First Look](https://morello.dev/blog/solidjs-2-react-developers-first-look)
- [brenelz.com — Handling Errors in Solid 2.0](https://www.brenelz.com/posts/handling-errors-in-solid-2)
- [docs.solidjs.com — Stores](https://docs.solidjs.com/concepts/stores)
- [docs.solidjs.com/llms.txt](https://docs.solidjs.com/llms.txt) — 官方文档站的完整页面索引（供 LLM/agentic 工具消费），已原样下载到本目录 [`solidjs-llms.txt`](./solidjs-llms.txt)，可用作查阅官方文档具体页面路径的索引表

---

## 1. 核心心智模型：异步是响应式图的一等公民

这是 v2 最大的变化，几乎所有其他新特性都是它的推论。

- v1：异步数据要用 `createResource` 包一层特殊对象（`loading`/`error`/`value` 分开），还要配 `<Suspense>`。
- v2：**任何 `createMemo`（或 `createSignal`）都可以直接返回一个 `Promise`**，响应式图自动知道怎么挂起/恢复，行为和同步 memo 完全一致。

```tsx
// v1 写法（旧，不建议在新代码中使用）
const [data] = createResource(() => fetchUser(userId()));

// v2 写法（新，推荐）
const data = createMemo(() => fetchUser(userId()));
```

**使用场景**：任何客户端发起的异步请求（`fetch`、IndexedDB 查询、Web Worker 消息等），都不再需要 `createResource`，直接用 `createMemo` 包一层返回 Promise 的函数即可。本项目 `src/routes/users/[id].tsx` 已经这样做（配合 `@solidjs/router` 的 `query`）。

`createResource` 在 v2 中**已被移除**，新代码不要使用。

---

## 2. `<Loading>` 替代 `<Suspense>`

- 改名：`<Suspense>` → `<Loading>`，`<SuspenseList>` → `<Reveal>`。
- 语义变化（不只是改名）：`<Loading>` **只负责"首次可渲染前"的占位**（fallback）。一旦子树第一次成功渲染过，后续数据刷新（比如切换 `userId()`）**不会再把 UI 拆掉重新显示 fallback**，而是保持旧内容可见，直到新数据到位再替换——不再有"刷新一下界面就被整体撕掉"的闪烁感。

```tsx
import { createMemo, isPending, Loading } from 'solid-js';

function Profile(props: { id: string }) {
  const user = createMemo(() => fetchUser(props.id));

  return (
    <Loading fallback={<Skeleton />}>
      <h1 class={{ stale: isPending(user) }}>{user().name}</h1>
    </Loading>
  );
}
```

**使用场景**：任何页面级或组件级的数据加载占位。本项目 `App.tsx` 已经在路由外层用 `<Loading fallback={...}>` 包裹 `props.children`，这是页面切换时统一 loading 态的标准写法，新增页面无需再单独处理 loading。

---

## 3. `isPending` 替代 `useTransition` / 手动 loading 标志

- v1 需要 `useTransition()` 拿到 `[pending, start]`，或者在 resource 上读 `.loading`。
- v2：`isPending(() => expr)` 是一个纯粹的"表达式级"查询——问的是"这个具体表达式的答案是否正在被刷新"，而不是"全局是否有任何东西在 loading"。

```tsx
const users = createMemo(() => api.listUsers());
const refreshing = () => isPending(() => users());

<>
  <Show when={refreshing()}>{/* 细微的"正在刷新…"提示 */}</Show>
  <Loading fallback={<Spinner />}>
    <UserList users={users()} />
  </Loading>
</>
```

**使用场景**：列表刷新、分页切换、搜索防抖后的重新查询——任何"已有内容展示中，同时又有新请求在途"的场景，用 `isPending` 给用户一个不影响当前内容的"正在更新"提示。

`startTransition` / `useTransition` 在 v2 中**已被移除**（图会自动保持一致状态，不需要手动管理 transition）。

---

## 4. 确定性微任务批处理：`flush()` 和 `latest()`

v2 里所有的 signal 写入都是**微任务批处理**的，读取在 flush 之前拿到的是旧值：

```tsx
const [count, setCount] = createSignal(0);
setCount(1);
count();      // 仍然是 0 —— 更新还在微任务队列里
flush();      // 强制立即结算队列
count();      // 现在是 1
```

- `flush()`：强制同步结算所有排队中的更新，适合"改了状态后立刻要用新值做一件事"的场景（例如改了 signal 后马上要 focus 一个刚出现的 DOM 元素）。
- `latest(signal)`：强制拿到某一个信号/计算的最新值（不触发 Loading 兜底），而不必等待整体 flush。

`batch` 在 v2 中**已被移除**——因为现在所有写入本来就是批处理的，不需要手动包一层 `batch(() => ...)`。

**使用场景**：几乎不需要主动调用 `flush()`；只在极少数"写入后立刻同步读取新值/操作 DOM"的场景下才用（比如设置 signal 后立刻 `inputRef.focus()`）。日常业务代码几乎不会用到。

---

## 5. `action` + `createOptimistic` / `createOptimisticStore`：乐观更新与提交

v1 要手写"本地信号 + 远程 resource + 手动 reconcile"的组合逻辑；v2 把"乐观更新 → 等待远端 → 用真实结果刷新"收敛成一套原语。

```tsx
const [messages, setMessages] = createOptimisticStore(
  () => chatServer.loadMessages(),
  [],
);

const sendMessage = action(function* (next) {
  setMessages((m) => {
    m.push(next); // 立即乐观显示
  });
  yield chatServer.sendMessage(next); // 等待服务端写入
  refresh(messages); // 用服务端真实数据核对
});
```

要点：
- `action` 的回调是**generator 函数**，用 `yield` 而不是 `await`——这样 Solid 才能协调乐观状态、刷新和 transition 成为一个整体异步流程。
- 出错处理：在 generator 里用 `try/catch` 包住 `yield`，捕获失败后可以把这条数据标记为"失败"并保留在列表里，而不是让它随着 `refresh` 消失（参考 [Handling Errors in Solid 2.0](https://www.brenelz.com/posts/handling-errors-in-solid-2)）。
- 单值场景（不是数组/对象）用 `createOptimistic`；集合场景用 `createOptimisticStore`，能获得细粒度响应式（只更新变化的那一项）。

**使用场景**：任何"点击按钮 → 界面立刻反馈 → 后台请求确认/纠正"的交互——发消息、点赞、待办事项打勾、表单提交后的乐观 UI。这是目前**唯一需要写 generator 函数**的地方，其余 Solid 代码都是普通函数。

---

## 6. Store 的默认行为变化：draft-first 与派生 Store

### 6.1 setter 默认接受"可变草稿"（不再需要 `produce`）

- v1：直接修改 store 字段需要专门包一层 `produce(draft => { ... })`，否则要写繁琐的 path-setter（`setState('todos', id, 'done', true)`）。
- v2：**setter 回调本身默认就是可变草稿**，直接赋值即可；旧的 path-setter 仍可用，但要显式包一层 `storePath(...)`。

```tsx
// v2 默认写法（推荐）
setStore((s) => {
  s.todos[id].done = true;
});

// 旧的 path 风格（仍支持，作为可选逃生舱）
setStore(storePath('todos', id, 'done', true));
```

`produce` 和 `createMutable` 在 v2 中**已被移除**——因为"可变草稿"现在是默认行为，不需要额外包裹。

### 6.2 `reconcile` 支持按 key 高效比对

```tsx
// v1：全量位置比对
setState(reconcile(nextTodos));

// v2：按稳定的 id 字段做 keyed 比对，列表项移动时性能更好
setState(reconcile(nextTodos, 'id'));
```

**使用场景**：列表数据整体替换（比如接口返回全量最新列表）时，用 `reconcile(next, 'id')` 代替手动 diff，元素位置变化时不会整体重建。

### 6.3 派生 Store：`createProjection` / `createStore(fn)`

对标 `createMemo` 之于 signal——只读派生用 `createProjection`，可写派生（既能推导又能局部覆写）用 `createStore(fn, seed)`。

```tsx
const active = createProjection((s) => {
  const id = activeId();
  s[id] = true;
  if (s._prev) delete s[s._prev];
  s._prev = id;
}, {});
// 用 active[id] 时只有真正变化的元素才会触发更新
```

**使用场景**：需要从其他响应式状态"计算出"一个 Store 形态的派生数据（比如根据当前选中 ID 计算一个"哪些行处于高亮状态"的映射），且希望只有真正变化的字段触发重渲染。

### 6.4 `unwrap` 改名为 `snapshot`

`unwrap(store)` → `snapshot(store)`，语义不变（把 Store 转成普通对象，用于脱离追踪上下文的场景，例如传给第三方库或 `console.log`）。

> 注：官方文档站 `docs.solidjs.com/concepts/stores` 目前展示的部分示例（`unwrap`、`produce`、纯 path-setter）仍是 v1 风格，是文档站过渡期未完全跟上 v2 RC 的表现；请以本文档和 GitHub Release Notes 为准。

---

## 7. 统一列表渲染：`<For keyed={false}>` 替代 `<Index>`

- v1 有两个组件：`<For>`（keyed，按值比较）和 `<Index>`（按位置比较）。
- v2 只保留 `<For>`，用 `keyed` 属性控制模式；非 keyed 模式下 children 收到的是**访问器（accessor）**而不是裸值，行为等同旧的 `<Index>`。

```tsx
// v1
<Index each={list()}>{(item, i) => <Row data={item()} index={i} />}</Index>

// v2
<For each={list()} keyed={false}>
  {(item, i) => <Row data={item()} index={i} />}
</For>
```

新增 `<Repeat>`：按数量渲染、完全不做 diff，适合"渲染 N 个占位骨架"这类不关心具体数据身份的场景。

```tsx
<Repeat times={5}>{(i) => <SkeletonRow key={i} />}</Repeat>
```

**使用场景**：几乎所有列表渲染都用 `<For>`；`<Repeat>` 只用在"渲染固定数量、无需比对身份"的骨架屏/占位场景。

---

## 8. `createEffect` 拆分为「追踪」与「执行」两阶段

- v1：`createEffect(() => apiCallA(signalB()))`——追踪和副作用写在同一个函数里，容易漏追踪依赖。
- v2：`createEffect(compute, apply)`——第一个参数只负责"读哪些信号"，第二个参数拿到读取结果后执行副作用，两者职责分离。

```tsx
// v1
createEffect(() => apiCallA(signalB()));

// v2：等价写法（类似 v1 的 createEffect(on(...))）
createEffect(signalB, apiCallA);

// 多个依赖用数组：
createEffect(
  () => [signalA(), signalB()],
  ([a, b]) => a && apiCall(b),
);
```

`on` 和 `createComputed` 在 v2 中**已被移除**（拆分后的 `createEffect` 已经覆盖了它们的场景）。

**使用场景**：需要精确控制"追踪哪些依赖"而不依赖自动推断时（例如只想在 `signalB` 变化时执行，即使函数体里还读了别的信号）。日常简单副作用（依赖能被自动追踪覆盖）仍可以只传一个函数，写法和 v1 单参数用法兼容。

---

## 9. 生命周期：`onMount` → `onSettled`

`onSettled` 是异步感知版本的 `onMount`，语义更贴近"图已经稳定下来"而不是单纯的"组件挂载"；其回调的返回值现在会被当作 cleanup 函数（类似 `onCleanup` 语义合并进来了）。

```tsx
// v1
onMount(() => {
  const id = setInterval(tick, 1000);
  onCleanup(() => clearInterval(id));
});

// v2：返回值即 cleanup，无需额外调用 onCleanup
onSettled(() => {
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
});
```

**使用场景**：DOM 已挂载后需要跑一次的初始化逻辑——聚焦输入框、测量布局、初始化第三方库、设置定时器等，和 v1 的 `onMount` 用法场景一致，只是名字和 cleanup 写法变了。

---

## 10. DOM/JSX 模型清理

### 10.1 `class` 同时支持字符串 / 数组 / 对象，`classList` 被移除

```tsx
// v1：class 和 classList 分开，容易冲突
<button
  class="button"
  classList={{ [`variant-${props.variant}`]: true, disabled: props.disabled }}
>

// v2：全部合并进 class，接受字符串、数组、对象混合
<button
  class={['button', `variant-${props.variant}`, { disabled: props.disabled }]}
>
```

本项目已经在用这种数组式 `class` 写法的思路（目前多为纯字符串 class，符合规范；新增带条件类名的组件时应直接用数组/对象混合写法，不要引入 `classList`）。

### 10.2 `use:` 指令被移除，改用 ref 工厂函数（支持数组）

```tsx
// v1
<div use:myDirective={options} />

// v2：ref 现在可以接收一个"指令工厂函数"，也可以是数组组合多个
<div ref={myDirective(options)} />
<div ref={[directiveA(), directiveB()]} />
```

**使用场景**：任何需要直接操作 DOM 节点的可复用逻辑（自动聚焦、拖拽、Tooltip 定位、IntersectionObserver 绑定等），用 ref 工厂函数代替旧的 `use:` 指令。

### 10.3 `/*@once*/` 指令移除

用 `untrack(() => ...)` 明确表达"只读一次，不追踪"的语义，不再依赖魔法注释。

### 10.4 **JSX Fragment 在当前编译器里还没实现 —— `tsc` 绿、`vite build` 红**

这一条是实测踩到的,不是文档里读到的。`<>…</>` 类型检查完全通过,然后构建挂在编译器上:

```
GenericFailure, Fragments and spread children are not implemented in the AST-native milestone yet
```

失败形状值得记住:**`npx tsc --noEmit` 退出 0,`npx vite build` 退出非 0**,报错来自 AST-native 编译器而不是类型层,所以任何"先 typecheck 再说"的习惯都发现不了它。同一条消息也把 **spread children**(`<div>{...items}</div>`)一起点名了。

替代写法就是一个真实元素:需要包一层就用 `<div>`(或 `<Show>` / `<For>` 本身已经是一个组件),不要为了"少一个 DOM 节点"去用 fragment。`routes/settings/[[section]]/[[panel]].tsx` 的手机版推入屏因此是一个 `<div>` 而不是 fragment。

### 10.5 一次更新可能**在事件处理器内部同步冲刷**,不要假设"至少一个微任务"

`docs/tailwind-v4-features.md` §21 和 `CLAUDE.md` 里都有一句"1.9 里点击后的测量副作用是一个微任务",容易被读成"v2 也总有一个微任务的缓冲"。**不是。** 实测(把 `window.scrollTo` 包起来追踪调用顺序):一次点击里 Solid 2 把更新**同步**冲刷完毕,于是在 effect 里发出的 `scrollTo` 落在了 `@solidjs/router` 自己的归零之前,被后者覆盖 —— 顺序是 `scrollTo(0, 1328)` 然后 `scrollTo(0, 0)`,同一个 task 内。

所以要**在框架和其他事件监听器都跑完之后**做某件事,得显式排到下一个微任务(`queueMicrotask`),不能依赖框架的调度顺序。参见 §4 的 `flush()`。

---

## 11. Context 简化

- `createContext` 的返回值**本身就是 Provider**，不再需要 `.Provider`。
- `useContext` 现在会在找不到 Provider 时直接抛错（`ContextNotFoundError`），而不是返回 `undefined`——类型上更安全，不用再写 `T | undefined` 判空。

```tsx
// v1
const Theme = createContext('light');
<Theme.Provider value="dark">{children}</Theme.Provider>;
const theme: string | undefined = useContext(Theme);
if (theme === undefined) throw new Error('missing provider');

// v2
const Theme = createContext(); // 不给默认值 -> useContext 强类型返回，无 Provider 时自动抛错
<Theme value="dark">{children}</Theme>;
const theme: string = useContext(Theme); // 无需判空
```

**使用场景**：任何全局/局部共享状态的 Context（主题、当前用户、i18n）。新代码应直接使用简化后的 Provider 写法；如果确实希望"没有 Provider 时静默使用默认值"，创建 Context 时传入默认值即可保留旧的兼容行为。

---

## 12. Props 工具改名

`mergeProps` → `merge`，`splitProps` → `omit`（对称的 `pick` 目前社区已提出但需确认是否随 RC 落地，使用前请查最新 API）。语义不变，只是名字更短更通用。

```tsx
// v1
const merged = mergeProps({ name: 'default' }, props);
const [local, rest] = splitProps(props, ['class', 'style']);

// v2
const merged = merge({ name: 'default' }, props);
const rest = omit(props, ['class', 'style']);
```

---

## 13. 命名与包结构变化（了解即可，不改变用法）

- `solid-js/web` 的核心运行时被拆到独立包 `@solidjs/web`（`solid-js/web` 仍可用作兼容入口），`isServer` 也从这里导出。
- 响应式核心下沉为 `@solidjs/signals`，`solid-js` 本身重新导出常用 API，日常开发从 `solid-js` / `solid-js/store` 导入即可，无需直接依赖 `@solidjs/signals`。
- 编译器默认切换为基于 Rust/OXC 的原生编译器（通过 `@solidjs/vite-plugin`），无需任何配置；旧的 Babel 预设仍可作为选项保留，性能差距在官方 benchmark 中可达十倍到几百倍编译速度提升，日常开发无需关心，只是 dev server 冷启动会更快。

---

## 14. 不适用于本项目的特性（仅供了解）

以下内容属于 v2 的重要新增，但**仅与 SSR / 服务端渲染相关**，本项目当前是纯客户端渲染模式，不需要用到：

- `<Errored>`（v2 的 ErrorBoundary，支持自我修复）在 SSR 下有特殊的流式协调行为；纯 CSR 场景下用法和普通错误边界一致，值得关注但不是 SSR 专属，可正常使用。
- `"use server"` 服务端函数（`@solidjs/web/server-functions`）、`handleRequest`、`start.middleware`、`start.setup` 等——这些都要求开启 `ssr: true`，本项目未开启，暂不适用。
- Hydration 相关的一切（`<Hydration>`、`<NoHydration>`、hydration mismatch 处理）——只在服务端渲染 + 客户端接管的场景下才有意义。
- `filesystem-routing` 的 API 路由（GET/POST fetch middleware）——需要服务端运行时执行，纯静态 CSR 部署下不适用。

---

## 15. 落地建议（新代码检查清单）

写新的 Solid 组件/页面时，按下面顺序检查：

1. **有异步数据？** → 用 `createMemo` 直接返回 Promise，配合外层（或局部）`<Loading fallback={...}>`；不要用 `createResource`。
2. **要展示"正在刷新"而不打断已有内容？** → 用 `isPending(() => expr)`，不要手写 loading 标志或 `useTransition`。
3. **有用户触发的写操作（保存、点赞、发消息）？** → 用 `action(function* (...) { ... yield ...; refresh(...); })` + `createOptimistic`/`createOptimisticStore`，不要手工拼装"本地 signal + 远程状态 + 手动同步"。
4. **要修改 Store？** → 直接在 setter 回调里改草稿字段（`setStore(s => { s.x = 1 })`），不要引入 `produce`；替换整个列表时用 `reconcile(next, 'id')`。
5. **列表渲染？** → 统一用 `<For keyed={false}>` 代替 `<Index>`；纯占位骨架屏用 `<Repeat>`。
6. **需要精确控制副作用依赖？** → 用 `createEffect(compute, apply)` 两参数形式；简单场景可以继续用单参数写法。
7. **挂载后要跑初始化逻辑？** → 用 `onSettled`，cleanup 直接 `return` 一个函数。
8. **条件/多类名？** → `class={[...]}` 数组/对象混合写法，不要引入 `classList`。
9. **要复用 DOM 操作逻辑？** → 写成 ref 工厂函数传给 `ref`，不要用 `use:`。
10. **需要共享状态？** → `createContext()` 直接当 Provider 用，无默认值时享受 `useContext` 的强类型和自动报错。

保持这些默认选择，能让本项目的代码持续贴合 SolidJS v2 的设计意图，也更容易被同样理解 v2 心智模型的开发者（和 AI 编码工具）维护。
