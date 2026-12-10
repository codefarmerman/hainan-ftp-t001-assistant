# 琼关智算 · 海南自贸港加工增值免关税引擎与工作台（T001）

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0284C7)](https://codefarmerman.github.io/hainan-ftp-t001-assistant/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero%20npm%20Packages-047857)](#架构与构建流水线)
[![Offline HTML](https://img.shields.io/badge/Build-Single%20Offline%20HTML%20(525KB)-0B2545)](#快速开始本地运行与构建)
[![Unit Tests](https://img.shields.io/badge/Engine%20Tests-28%2F28%20Passing-059669)](#测试与双引擎对账)

> **定位**：不仅是一个双击即用的 100% 离线单文件 Web 工作台，更是一套**零第三方依赖、可直接 `require()` 复用的海南自贸港（2025-12-18 全岛封关新政）加工增值免关税精算引擎 + 2,323 项进口征税清单离线检索库**。

- **在线体验（GitHub Pages）**：https://codefarmerman.github.io/hainan-ftp-t001-assistant/
- **离线单文件成品**：直接下载 [`dist/index.html`](./dist/index.html)（零外部 CDN/字体请求，断网双击浏览器即用）
- **详细交接文档**：[`README_HANDOFF.md`](./README_HANDOFF.md) ｜ **路演与评审问答库**：[`docs/PITCH_AND_QA.md`](./docs/PITCH_AND_QA.md)

---

## 为什么值得其他开发者直接复用？

1. **纯 JS 零依赖、Node / 浏览器双端同构（UMD 风格）**：`src/engine.js` 与 `src/data/kb_data.js` 没有任何 `npm` 依赖，可直接引入 **Node.js 后端、ERP/财务系统、小程序、Electron 桌面端、或大模型 Function Calling / MCP Server**。
2. **金融级 `BigInt` 定点精确计算**：彻底规避 IEEE 754 浮点误差，严格按 `10 × S ≥ 13 × D` 交叉相乘判定 30% 门槛，杜绝 `29.999%` 四舍五入误判为 `30.00%` 的致命合规风险；进口三税（关税/价内消费税/增值税）与 Python `Decimal` 独立脚本逐分对账一致。
3. **开箱即用的 2025 封关政策结构化底座**：已从官方文件提取 **2,323 项财关税〔2025〕13 号《进口征税商品清单》**、**2026 年 10 位编码精选税率表**、**四类贸易措施预警规则**、**2024 鼓励类产业 14 大类关键词** 及 **14 篇核心法条卡片**。
4. **Neuro-Symbolic（规则引擎 + 可选 AI）范式**：LLM 仅做自然语言单据抽取与法条解释，所有数学测算与红线裁决 100% 交由确定性引擎完成，可直接复用这套反幻觉架构。

---

## 快速集成：4 种开发者复用方式

### 方式 1：作为纯计算引擎嵌入 Node.js / ERP / 后端服务

无需 `npm install`，直接克隆或拷贝 `src/engine.js` 与 `src/data/kb_data.js` 即可调用：

```js
const Engine = require('./src/engine.js');
const KB_DATA = require('./src/data/kb_data.js');

// 1. 执行全维度加工增值测算、合规体检、差距逆算与二线三税对比
const result = Engine.evaluateScenario({
  unitMode: 'wan',          // 'wan'（万元）或 'yuan'（元）
  fxRate: '1',              // 进口料件海关计征汇率（人民币填 '1'）
  industryCode: 'HN-AGR-01',
  importItems: [
    {
      name: '阿根廷进口冻去骨牛肉（含运保费）',
      hsCode: '02023000',
      amount: '35.6',
      dutyRate: '12',       // 进口关税率 (%)
      vatRate: '9',         // 进口增值税率 (%)
      consRate: '0'         // 进口消费税率 (%)
    }
  ],
  domesticItems: [
    {
      name: '内地采购包材（含 13% 增值税专票 5.65 万 → 自动折算不含税 5 万）',
      amount: '5.65',
      isTaxIncluded: true,
      vatRate: '13',
      isHainanSelfProduced: false // 设为 true 时按琼府办〔2025〕34号从分母扣除
    }
  ],
  salesPrice: '50',         // 制成品内销成交价（留空将触发资料不足拦截）
  finishedVatRate: '9',
  finishedConsRate: '0',
  compliance: {
    isEncouraged: true,     // 鼓励类产业目录（2024年本）
    isFiledAndErp: true,    // 公共平台备案、专用账册与 ERP 联网
    isSubstantialProcessing: true, // false 表示微小加工（仅贴标/换包装）→ 一票否决
    isFourMeasures: false,  // 四类措施（关税配额/贸易救济/加征等）
    isInfoComplete: true,
    isAeo: false            // 是否 AEO/白名单（影响分批出岛集中申报指引）
  }
}, KB_DATA);

console.log('综合裁决:', result.verdict.status, result.verdict.title);
console.log('精确增值率:', result.ratio.rawRatioPctStr, '是否达标:', result.ratio.qualified);
console.log('提价缺口(万):', Engine.formatScaled(result.gaps.priceGap, 4));
console.log('可免关税(万):', Engine.formatScaled(result.taxes.dutySaved, 2));
console.log('CFO 推荐路径:', result.economics.recommendation.headline);
```

### 方式 2：复用离线 HS 征税清单与鼓励类产业检索

```js
const Engine = require('./src/engine.js');
const KB_DATA = require('./src/data/kb_data.js');

// 毫秒级离线检索 2,323 项财关税〔2025〕13号进口征税清单 + 四类措施预警
const beef = Engine.searchTariffCatalog('02023000', KB_DATA);
// => { exactMatch: { seq: '10', hs8: '02023000', name: '冻的去骨牛肉', mfnRate: '12', inList13: true }, ... }

const wheat = Engine.searchTariffCatalog('10019900', KB_DATA);
// => quotaWarning: '小麦（关税配额管理）'

// 离线检索发改区域规〔2024〕227号 海南 14 大类鼓励类产业关键词
const industries = Engine.searchEncouragedCatalog('咖啡', KB_DATA);
```

### 方式 3：作为 AI Agent / LLM 的确定性 Tool（推荐范式）

在接入 LangChain / MCP / OpenAI Function Calling 时，**切勿让 LLM 直接计算 30% 门槛与进口三税**：

1. 让 LLM（或复用 [`src/ai_assistant.js`](./src/ai_assistant.js) 中的 `extractScenarioFromText`）把用户的自然语言/合同/BOM 抽取为标准 JSON；
2. 将 JSON 传入 `Engine.evaluateScenario(input, KB_DATA)` 获取 100% 确定性的裁决、缺口、税额和法条引用 ID；
3. 将结构化结果回传给 LLM 生成面向业务人员的解释报告。

### 方式 4：二次开发前端或打包自有单文件工具

直接修改 `src/` 下任意模块，运行 `npm run all` 即可完成“数据重提 → 28 项单测回归 → 单文件离线 HTML 内联打包”。

---

## 架构与构建流水线

```mermaid
flowchart LR
  M["materials/ 官方政策与CSV原件"] --> EXT["scripts/extract_kb.py"]
  EXT --> KB["src/data/kb_data.js (离线知识库)"]
  KB --> ENG["src/engine.js (BigInt精算与规则引擎)"]
  ENG --> TEST["tests/test_engine.js (28项断言校验)"]
  KB --> BLD["scripts/build_singlefile.py"]
  ENG --> BLD
  AI["src/ai_assistant.js (离线检索/可选LLM)"] --> BLD
  UI["src/ui/{charts,views,director}.js + app.js + styles.css + template.html"] --> BLD
  BLD --> DIST["dist/index.html (525KB 零依赖单文件)"]
```

### 目录结构与模块职责

```text
.
├── index.html                  # GitHub Pages 根入口（与 dist/index.html 保持同步）
├── dist/index.html             # ★ 构建产物：100% 离线零依赖单文件 HTML（勿手改）
├── src/
│   ├── engine.js               # ★ 核心引擎：BigInt 定点运算、158 号公式、双层裁决、CFO 划算度、敏感度曲线、进口三税
│   ├── data/kb_data.js         # ★ 离线知识库：2,323 项 13 号文清单、2026 税率样本、14 大类鼓励类、14 篇法条（脚本生成，勿手改）
│   ├── ai_assistant.js         # 离线法条关键词检索 + 原生 fetch 对接 OpenAI 兼容 / Gemini API
│   ├── template.html           # 5 大视图与抽屉/弹窗 HTML 骨架（含内联占位符）
│   ├── styles.css              # 海事金融风设计系统 + 响应式 + @media print A4 审计报告排版
│   ├── app.js                  # 主状态机与事件控制器（局部 DOM 更新，零输入丢焦点）
│   └── ui/
│       ├── charts.js           # 原生 SVG 图表（30% 外环游标仪表盘、临界敏感度曲线、二线税负对比瀑布图）
│       ├── views.js            # 视图 2–5 渲染器（CFO 决策卡、累计码、HS 秒查、鼓励类速查、批量看板、A4 底稿）
│       └── director.js         # 内置「3 分钟路演导演模式」6 幕状态机与键盘导航
├── scripts/
│   ├── extract_kb.py           # 从 materials/ 生成 src/data/kb_data.js（预设案例 P1–P4、D1–D6 亦在此维护）
│   └── build_singlefile.py     # 按严格依赖顺序内联 7 个 JS 模块并断言零外链/零占位符
├── tests/
│   └── test_engine.js          # 28 项自动化单元测试（与官方 verify_tax_calc.py 逐分对账）
├── docs/
│   ├── MIDTERM_CHECK.md        # 中期检查申报说明
│   └── PITCH_AND_QA.md         # 3 分钟路演逐字稿 & 评委高频 10 问应答卡
├── materials/                  # 原始官方政策归档、2,323 项清单 CSV 与 Python 独立复算脚本
├── package.json                # 纯 npm scripts 入口（无 dependencies）
└── README_HANDOFF.md           # 业务背景与交接备忘
```

---

## 核心 API 速查（`src/engine.js`）

`src/engine.js` 在 Node.js 中通过 `module.exports` 导出，在浏览器中挂载为 `window.HainanEngine`。

> **重要约定（BigInt 定点数）**：所有高精度金额与比率均以放大 `10^12`（`Engine.SCALE`）的 `BigInt` 表示。构造使用 `Engine.toScaled(str)`，格式化展示使用 `Engine.formatScaled(bigintVal, dp)` 或 `Engine.formatMoneyDisplay(bigintVal, dp)`（均采用 `ROUND_HALF_UP` 四舍五入）。

| 方法 | 作用 | 关键输入 / 输出 |
| :--- | :--- | :--- |
| `evaluateScenario(input, kb)` | 主测算入口 | 返回 `{ unitMode, isDataIncomplete, validationWarnings, totals, ratio, gaps, chainResult, compliance, verdict, taxes, economics, sensitivityCurve, actionChecklist }` |
| `calcImportTaxesAdValorem(opts)` | 进口三税精算（海关 272 号令） | `{ customsVal, dutyRate, vatRate, consRate, exemptDuty, roundDp }` → `{ duty, consTax, vatTax, total }` |
| `searchTariffCatalog(query, kb)` | 2,323 项 13 号文离线检索 | 支持 8/10 位 HS 编码或中文关键词 → `{ exactMatch, listMatches, sampleMatches, quotaWarning, hs8 }` |
| `searchEncouragedCatalog(query, kb)` | 2024 鼓励类产业 14 大类检索 | 返回匹配大类及 T001 适用性说明数组 |
| `evaluateBatchRows(rows, kb)` | 多票批量测算 | 接收批量货单对象数组，返回每票完整 `result` 与 `isNearThreshold`（27%–30% 高危临界标识） |
| `parseCsvText(text)` | RFC-4180 纯前端 CSV 解析 | 支持引号转义与 UTF-8 BOM，返回对象数组 |
| `parseTextLocally(text)` | 离线自然语言单据抽取 | 无需 LLM，基于正则抽取进口料件、境内料件、海南自产、内销价、税率、HS 编码与红线关键词 |
| `toScaled` / `formatScaled` / `formatMoneyDisplay` | BigInt 定点转换与格式化 | 精确解析字符串并按 `ROUND_HALF_UP` 输出 |

### `evaluateScenario` 核心返回字段说明

- **`verdict.status`**：枚举 `'PASS' | 'RATIO_FAIL' | 'COMPLIANCE_FAIL' | 'BOTH_FAIL' | 'INCOMPLETE'`
- **`totals`**：同时暴露单厂口径（`effectiveDenom`）与自适应口径（`isChainActive`、`activeImport`、`activeDomestic`、`activeDenom`、`activeValueAdded`），启用累计码（D3）时 UI 应优先使用 `active*` 字段保证全站数据一致。
- **`economics`**：CFO 商业划算度对象，含 `dutySaved`、`bestOptionId`、`options`（4 条商业路径横向对比数组）及 `recommendation`（`{ headline, badge, tone, detail, actionHint }`）。
- **`sensitivityCurve`**：内销价变动 `-15% ~ +25%` 的有序数组（自动精确插入 30% 达标临界点），每项含 `{ deltaPct, deltaLabel, salesPrice, ratioPct, qualified, isCurrent, isThreshold }`。
- **`validationWarnings`**：输入异常拦截告警（负金额、汇率 `<= 0`、消费税率 `>= 100%` 等已安全钳制并上报）。

---

## 二次开发不可违背的业务与法规红线

如果要基于本项目扩展功能，请务必保持以下 **6 条领域不变量（Domain Invariants）**：

1. **法定加工增值率公式**（海关总署公告 2025 年第 158 号第四条）：
   $$\text{增值率} = \frac{\text{内销价格} - \sum\text{进口料件价格} - \sum\text{有效境内采购料件价格}}{\sum\text{进口料件价格} + \sum\text{有效境内采购料件价格}} \times 100\%$$
   - 进口料件含起卸前运保费（CIF）；境内采购料件按**不含国内增值税的到厂价**计算（不含运抵仓库前运保费）；
   - 经认定的海南自产货物（琼府办〔2025〕34 号）从分母境内采购料件中扣除。
2. **严禁先四舍五入再与 30% 比较**：必须使用精确交叉相乘 `10n * salesPrice >= 13n * denom`（参考官方 P2 `46.28 → 30.00%` 达标、P3 `46.27 → 29.97%` 不达标及 `29.999%` 极限用例）。
3. **双层结论严格解耦**：比例达到 30% **绝不等于**一定免税；微小加工（贴标、换包装、分装等）、四类贸易措施（六部门 2025 年第 83 号公告）、非鼓励类企业、未备案或资料不全必须独立拦截。
4. **免关税 ≠ 全免税**：达标仅免征进口关税，进口环节增值税与消费税仍照章征收（海关总署令第 272 号从价计征，四舍五入至分）。
5. **资料不足拒绝盲算**：缺少内销价或关键料件数据时必须返回 `INCOMPLETE`（对应官方“椰浆粉报道案例”）。
6. **对政策缺口保持透明，严禁编造**：`署税函〔2025〕81 号`（缺口 `G-001`）为未公开内部函件、达标后增消税计税基数书面口径（`G-009`）及多批混用核扣细则（`G-008`）均须显式标注假设/待核实边界，不得硬编码为绝对结论。

---

## 快速开始：本地运行与构建

### 环境要求

- **Node.js** `>= 18`（仅用于运行测试，无需 `npm install`）
- **Python** `>= 3.9`（仅使用标准库，无需 `pip install`）

### 常用命令

```bash
# 1. 克隆仓库
git clone https://github.com/codefarmerman/hainan-ftp-t001-assistant.git
cd hainan-ftp-t001-assistant

# 2. 全量构建：提取知识库 -> 跑 28 项单元测试 -> 打包离线单文件 dist/index.html
npm run all

# 也可分步执行：
npm run kb      # 仅从 materials/ 重新生成 src/data/kb_data.js
npm test        # 仅运行 28 项核心引擎断言测试
npm run build   # 仅重新内联打包 dist/index.html

# 3. 本地 HTTP 预览（或直接双击 dist/index.html 打开）
python3 -m http.server 8765 --directory dist
# 浏览器访问 http://127.0.0.1:8765/

# 4. 如需同步更新 GitHub Pages 根入口并推送
cp dist/index.html index.html
git add -A && git commit -m "chore: rebuild dist and sync pages" && git push
```

### 测试与双引擎对账

运行 `npm test` 会执行 [`tests/test_engine.js`](./tests/test_engine.js) 中的 **28 项高密度断言**，覆盖：
- 官方配套练习表 `P1–P4` 精确值与缺口校验（与 [`materials/.../verify_tax_calc.py`](./materials/hainan-ftp-tax-assistant-kb/05_verification_scripts/verify_tax_calc.py) 逐分一致）；
- `29.999%` 防先舍入极限拦截；
- 境内含 13% 增值税自动折算不含税价；
- 琼府办〔2025〕34 号海南自产扣除与替代逆算；
- 海口海关〔2025〕6 号上下游“累计码”全站口径统一（D3）；
- 微小加工（D4）、四类措施小麦自动识别（D5）、资料不足（D6）拦截；
- 海关 272 号令进口三税（葡萄酒、高档化妆品价内消费税）逐分对账；
- CFO 商业划算度 4 路径推荐、敏感度曲线临界点插入、外币汇率与元/万元切换、负数与越界安全钳制、以及离线单据文本正则解析。

---

## 常见扩展指南（How to Extend）

| 扩展需求 | 需要修改的文件 | 验证方式 |
| :--- | :--- | :--- |
| **更新年度税则 / 13 号文清单 / 新增预设案例** | 替换 `materials/` 下对应 CSV，或编辑 `scripts/extract_kb.py` | 运行 `npm run all` |
| **新增前端 UI 子模块** | 在 `src/ui/` 新建 JS 文件，并按加载顺序添加到 `scripts/build_singlefile.py` 的 `JS_MODULES` 列表 | 运行 `npm run build`（自动检查零外链与零占位符） |
| **接入新的大模型 API 协议** | 修改 `src/ai_assistant.js` 中的 `callLLM()`（原生 `fetch`，无需 SDK） | 在 AI 抽屉配置 Key 实测 |
| **将引擎发布为独立 npm 包或微服务** | 直接抽取 `src/engine.js` + `src/data/kb_data.js` 即可零修改运行 | `node tests/test_engine.js` |

---

## 已知局限与后续演进方向

欢迎社区开发者或企业 IT 团队按需继续扩展：

- **动态贸易救济接口**：当前四类措施支持人工开关 + 关税配额 HS 前 4 位自动提示；反倾销/反补贴/保障措施按原产国与申报日动态变化，可对接商务部中国贸易救济信息网做服务端同步。
- **多批次混用与拆批核扣（`G-008`）**：尚未建模先进先出（FIFO）/ 加权平均批次账册核扣算法，可基于企业 ERP 单耗台账扩展。
- **原生 `.xlsx` Excel 解析**：当前离线单文件内置纯 JS RFC-4180 CSV 导入导出；如需原生读取复杂多 Sheet Excel，可按需内联 `SheetJS`。
- **完整 176 条鼓励类目录明细**：当前内嵌 14 大类代表条目与关键词速查，可进一步补充国家发改委 2024 年本完整逐条检索表。

---

## 合规与免责声明

- 本仓库内置演示企业、统一社会信用代码、报关单号及模拟货单均已显式标明 **“虚构数据”**；
- 测算结果、商业划算度分析与通关指引仅作政策测算练习与技术参考，**不构成正式海关报关、商品归类、审价或税务法律意见**；
- 实际进出口业务请以中国（海南）国际贸易“单一窗口”（`singlewindow.cn` / 热线 `95198`）及海口海关（`12360`）最新正式公告与核定为准。
