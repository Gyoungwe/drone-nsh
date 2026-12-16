# `drone-nsh` macOS 120Hz 原生动效实机验收清单（Item #509）

本清单用于 **改前基线（`e89f37dc2`）vs 改后候选** 的 macOS 实机定量验收，弥补静态审计无法直接证明「原生打断保速」「120Hz 无掉帧」「GPU 零动态模糊重算」的盲区。

> **铁律**：凡是无法在实机测得的项一律标注 `UNKNOWN`；任何硬门禁为 `UNKNOWN` 或 `FAIL` 时，**不得宣称验收通过**。严禁以 60fps 录屏推算 120Hz 帧预算（录屏仅作视觉辅助证据，帧率与卡顿必须以 Instruments Trace 为准）。

---

## 0. 静态前置门禁（上机前必须全绿）

```bash
node scripts/check-structure.mjs
node --test scripts/audit-motion.test.mjs
node scripts/audit-motion.mjs --base e89f37dc2
nsh check
nsh test
```

- [ ] `check-structure.mjs`：0 违规
- [ ] `audit-motion.test.mjs`：全部反例单测通过
- [ ] `audit-motion.mjs --base e89f37dc2`：0 违规（0 `ignoreReduceMotion`、0 `LayoutAnimation`、0 未批准/禁区 `animateLayout`、0 动态 blur/glass 穿透、0 `transitionProperty: all|filter`、0 主题外硬编码色、改动/新增业务文件 ≤ 400 行）
- [ ] `nsh check` & `nsh test`：全绿（含 `reduceMotion: true` 确定性测试）

---

## 1. 测量环境与实验控制

- **硬件**：同一台接电（非低电量模式）MacBook Pro / Apple Silicon，固定 ProMotion **120Hz** 内屏（另可选记录一块 60Hz 外屏对照）。
- **环境一致性**：基线与候选使用相同 macOS 版本、相同构建参数、相同字号/窗口尺寸（如 `1440×900`）、相同匿名测试数据集（含 ≥ 477 节点知识图谱、≥ 5 个会话、Bento 用量统计数据，**严禁在 trace 或截图中保留真实私密会话**）。
- **仪器工具**：
  - Xcode Instruments：**Animation Hitches**（主指标）+ **Core Animation** + **Time Profiler**；
  - **Quartz Debug** → 勾选 `Flash Screen Updates`（核实交互期不触发整屏重绘或逐帧玻璃重算）；
  - GPU Frame Capture（可选复核动画期动态表面无实时 blur pass）。
- **采样协议**：基线与候选各预热 1 次，核心交互场景按 **交错顺序**（A-B-A-B）采集，每组记录 `p50` / `p95` / `p99` 帧耗、Hitch Time Ratio（`ms/s`）、最长单帧卡顿、输入至首反馈延迟。

| 环境项 | 记录值 |
|---|---|
| 机型 / 芯片 / macOS 版本 | |
| 显示器刷新率 / 低电量模式 | `120Hz ProMotion` / `Off` |
| 基线 Commit SHA | `e89f37dc2` |
| 候选 Commit SHA | |
| 测试日期 / 执行人 | |

---

## 2. 定量通过硬门禁（120Hz 预算 = 8.33 ms/帧）

| 门禁项 | 通过阈值 | 实测方式 |
|---|---|---|
| 交互期 Hitch Time Ratio | **< 5 ms/s** | Instruments Animation Hitches |
| 活跃连续动画帧耗 p95 | **≤ 8.33 ms**（+ 仪器误差） | Core Animation / Animation Hitches（不把静止帧计入掉帧） |
| 活跃连续动画帧耗 p99 | **≤ 16.67 ms**（≤ 2 刷新周期） | Core Animation |
| 单次交互最长单帧卡顿 | **≤ 25 ms**，且 **0 帧 > 50 ms** | Animation Hitches |
| 输入至首视觉反馈 p95 | **≤ 16.67 ms**（≤ 2 周期） | Time Profiler + Animation Hitches 对齐 |
| 打断保速与终态一致性 | **0 回原点 / 0 反向重启 / 0 漂移**；末次输入后 **≤ 250 ms** 稳定 | 连续快速反向打断实测（S1/S3/S5/S6） |
| 动态 blur / 玻璃重绘 | **0 处**运动表面触发实时 `backdropFilter` / `glassEffect` | 静态门禁 + Quartz Debug / GPU 复核 |
| 减弱动态效果（`reduceMotion`） | **0 位移 / 0 缩放 / 0 弹簧循环**；仅允许 ≤ 100 ms opacity 或 0 ms 直切 | S10 + 运行中实时开关对照（§4） |

---

## 3. 双主题 × 11 个实机验收场景（S1–S11）

> 每个场景均需在 **`light-glass`** 与 **`warm-alabaster`** 双主题下各执行一次；涉及动效的场景须与基线（`e89f37dc2`）做对照。

| # | 场景 | 操作步骤 | 通过标准（改后验收） | `light-glass` | `warm-alabaster` |
|---|---|---|---|---|---|
| **S1** | 会话 Tab 连点打断 + 关闭 | 打开 5 个会话（其中 1 个流式输出）；以 ~10Hz 交替点击不同 Tab 持续 3 秒；随后关闭中间 Tab | 1) Tab 顺序绝不因流式 `updatedAt` 抽搐换位；<br>2) 单层静态 `pillTrack` + 实色指示器连续平滑滑动、不回弹不闪烁；<br>3) 关闭立刻执行业务、无玻璃快照残留；<br>4) Instruments 0 帧 > 25 ms | `[ ]` | `[ ]` |
| **S2** | 主题连续快速切换 | 在设置或快捷键中 `light-glass` ↔ `warm-alabaster` 连续切换 6 次 | 1) 每次轻量安全交叉淡化，无闪白、无半主题撕裂帧；<br>2) Flash Screen Updates 无逐帧整屏玻璃重绘；<br>3) 连续打断不堆积队列、末次选择准确落地 | `[ ]` | `[ ]` |
| **S3** | ⌘B / ⌘⇧B 侧栏与检查器连按 | 连续按 ⌘B、⌘⇧B 各 8 次（~6Hz）；同时核查 Item #513 自由分屏与右上角极简 `X` | 1) 宽度瞬切、主舞台仅重排一次、无文本逐帧折行；<br>2) `SidebarIconRail` 指示器平滑切换、运行态脉冲 30Hz 克制呼吸；<br>3) 自由分屏布局与角标 `X` 零回归 | `[ ]` | `[ ]` |
| **S4** | 477 节点知识图谱缩放/悬停/点选 | 打开 ≥ 477 节点图谱执行 `fit()`；双指慢速缩放跨越阈值往返 3 次；鼠标以 ~2 节点/100ms 扫过中心枢纽区；连续点选 5 个节点 | 1) 远景自动抑制拥挤 hull/普通标签，中心区无文字重叠；<br>2) 阈值附近滞回防闪烁；<br>3) 点选 0 全图重建掉帧（Instruments 无 hitch）；<br>4) 详情卡仅随 selection 锁定出现、hover 不与 tooltip 叠闪；<br>5) tooltip 与详情卡均为 `floatingSolid` 实色 | `[ ]` | `[ ]` |
| **S5** | Bento 4 行统计范围狂切 | 7d / 30d / All 以 ~4Hz 连续点击 6 次（可模拟慢/乱序响应） | 1) 请求序号防乱序，旧请求绝不覆盖最新范围；<br>2) `RollingNumber` 仅变化位逐位滚动，连续打断不跳零、终值 100% 精确；<br>3) Donut/柱状图平滑补间，Plot tooltip 为 `floatingSolid`；<br>4) 53 周大热图结构零回归 | `[ ]` | `[ ]` |
| **S6** | Toast 洪峰 + 展开 + 划除 | 1 秒内连续触发 5 个 Toast；鼠标悬停展开栈；右滑关闭中间一条 | 1) `ToastManager` 与 `ToastStack` 规格一致、弹簧入栈/退场丝滑；<br>2) Toast 为 `floatingSolid` 实色，无动画期 blur 卡顿；<br>3) 连续关闭不留幽灵节点 | `[ ]` | `[ ]` |
| **S7** | 流式长回复零干扰 | 触发 > 3000 token 流式输出，期间不操作；同步观察 `SessionTasks` 1s 计时器 | 1) 0 逐 token 动画、0 1s 计时器触发胶囊重播；<br>2) CPU 占用与基线偏差 ≤ 5% | `[ ]` | `[ ]` |
| **S8** | 内嵌终端高吞吐洪流 | 终端执行 `yes \| head -n 200000` | 终端 0 动效，帧率与基线持平 | `[ ]` | `[ ]` |
| **S9** | 文献列表键盘扫描 + 点选 | 文献表按住 ↓ 连续扫过大量条目；随后鼠标点选 3 篇 | 90ms 节奏门生效：键盘长按 0ms 瞬切零积压；鼠标点选轻柔切换 | `[ ]` | `[ ]` |
| **S10** | 减弱动态效果全量复测 | 系统设置 → 辅助功能 → 显示 → 开启「减弱动态效果」，重跑 S1–S6、S9 | 所有场景 0 位移、0 缩放、0 弹簧、0 呼吸循环（`BreathingPulse` 变实心静止）；主题切换 0ms 直切；`RollingNumber` 瞬时落位 | `[ ]` | `[ ]` |
| **S11** | 静态玻璃 Popup 复核 | `light-glass` 下打开顶栏布局菜单、⌘K、右键菜单各 10 次 | 仅 opacity 入场无缩放位移；若 Instruments 出现 > 25ms hitch，记录并评估降级 `floatingSolid` | `[ ]` | `N/A` |

---

## 4. `reduceMotion` 运行中实时开关对照（Mid-Flight Toggle）

> 验证应用在**动画进行途中**响应系统 `reduceMotion` 开关变化（不重启 App），确保无卡死中间态或残留循环。

1. **开启中切入（OFF → ON）**：
   - [ ] 在 `BreathingPulse` 运行态脉冲呼吸期间打开「减弱动态效果」→ 脉冲立刻停止并定格为实心圆点（opacity 1）。
   - [ ] 在 `RollingNumber` / `ToastStack` / `RevealCard` 过渡期间打开「减弱动态效果」→ 当前过渡立即落位终态，无反向回弹、无半透明残留、无未清理计时器。
   - [ ] 切换主题（`light-glass` ↔ `warm-alabaster`）→ 立刻 0ms 直切。
2. **关闭中恢复（ON → OFF）**：
   - [ ] 关闭「减弱动态效果」后再次执行 S1（Tab 切换）、S5（Bento 切换）、S6（Toast 弹入）→ 弹簧动效正常恢复，无需重启应用。

---

## 5. 实测数据汇总与签收记录

| 场景 | 基线 Hitch Ratio (ms/s) | 候选 Hitch Ratio (ms/s) | 候选 p95 / p99 (ms) | 最长卡顿 (ms) | 结论 (`PASS`/`FAIL`/`UNKNOWN`) | 证据路径（Trace / 截图） |
|---|---|---|---|---|---|---|
| S1 会话 Tab | | | | | | |
| S2 主题连切 | | | | | | |
| S3 ⌘B/⌘⇧B | | | | | | |
| S4 图谱 477 节点 | | | | | | |
| S5 Bento 狂切 | | | | | | |
| S6 Toast 洪峰 | | | | | | |
| S7 流式长回复 | | | | | | |
| S8 终端洪流 | | | | | | |
| S9 文献键盘扫表 | | | | | | |
| S10 减弱动态效果 | | | | | | |
| S11 玻璃 Popup | | | | | | |
| §4 运行中开关 | | | | | | |
