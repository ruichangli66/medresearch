# MedResearch AI · 医学科研智能分析平台

> 一套可真实运行的医学文献与科研数据智能分析系统：**上传论文 → PDF 解析与结构化 → 上传实验数据 → 真实统计计算 → 可视化 → AI 解读 → 生成科研报告**，覆盖科研工作的完整闭环。
>
> 技术栈：**uni-app（Vue 3 + Vite + Pinia）** 多端前端 ＋ **uniCloud 支付宝云（兼容阿里云）** 云后端 ＋ **Python / FastAPI 统计引擎** ＋ **Electron Windows 桌面端**。
>
> 当前版本：`v0.1.0`（前端 `versionName`）｜ 仓库可见性：**私有** ｜ 作者：`komelo324125-cmyk`

---

## 一、在线体验与桌面版

- **在线演示（H5，浏览器直接打开，地址末尾的 `/` 不能省略）：**
  <https://env-00jy77dhx63j-static.normal.cloudstatic.cn/medresearch/>
- **Windows 桌面版：** 提供 NSIS 安装包 `MedResearchAI-Setup-0.1.0.exe`（约 239 MB，内置 Python 统计引擎，安装后无需另装 Python / Node）。安装包体积较大，**不随本 Git 仓库分发**，如需安装包或老师版使用说明，请联系作者获取。
- 首次进入可在登录页选择 **「免登录本地演示」** 快速浏览界面；完整功能需注册登录（见 [第六节](#六账号-api-key-与数据安全)）。

> 在线地址由当前 uniCloud 服务空间的前端网页托管提供；若后续更换服务空间，该地址会相应变化，以作者最新通知为准。

---

## 二、功能特性

平台按科研流程组织为 9 大模块、21 个页面：

| 模块 | 页面 | 主要能力 |
|---|---|---|
| **工作台** | `pages/index/index` | 科研数据总览、快捷入口、服务连接状态检测、任务进度 |
| **文献库** | 列表 / 上传 / 解析详情 | PDF 上传与文本抽取、研究方法与数据结构化、原文证据溯源（A–I 板块）、中英文关键词自动提取（规则引擎 + AI 合并） |
| **科研前沿** | `pages/feed/index` | 按主题订阅文献源、定时抓取与更新、前沿信息流（`feed-co` + `feed-worker`） |
| **数据分析** | 上传 / 质量检查 / 描述统计 / 推断统计 / 可视化 / 规律洞察 | Excel/CSV 解析、数据质量评分与缺失/异常/重复检查；描述统计、t 检验、方差、卡方、Fisher、Mann-Whitney、Wilcoxon、相关分析；直方图/箱线图/散点图/柱状图/热力图；自动发现分布、相关、组间差异、分类关联、缺失五类规律 |
| **文献知识库** | 知识库 / 研究趋势 / 多文献对比 | 分类标签检索、RAG 问答、基于本人文献库的年度发文量/关键词演变/新兴方向/分类趋势聚合、多篇文献横向对比 |
| **联合分析** | `pages/joint/index` | 选择「一篇文献 + 一个数据集」，生成文献方法与自有数据的匹配分析 |
| **AI 科研助手** | `pages/assistant/chat` | 多轮对话式科研问答、文献/数据联合解读 |
| **科研报告** | `pages/report/index` | 选择模板生成 Markdown / HTML 报告并下载 |
| **任务中心** | `pages/task/index` | 异步解析/统计/报告任务的状态、进度、错误信息，支持重试与取消 |
| **我的与设置** | `pages/profile/index` | 账号信息、**个人 AI Key 配置**、Python 服务地址、服务状态、退出登录 |

### 设计原则：数字真实，AI 只解读不编造

- 所有统计数字均由 **Python（SciPy / Statsmodels / Lifelines / scikit-learn）** 或云端内置 Node 数学引擎**真实计算**；AI 只负责解读、综述与撰写，**不会生成或篡改统计结果**。
- 未配置 AI Key 时，PDF 解析、规则关键词、数据统计、趋势聚合等**不依赖 AI 的功能全部可用**；AI 功能会明确提示「请配置你自己的 Key」并优雅降级，**不会用假数据冒充**。
- 统计采用**双引擎兜底**：本地 Python 引擎为主（支持回归、Cox 生存、Kaplan-Meier、ROC/AUC 等高级方法）；Python 服务未启动时，云端 Node 引擎仍可完成 9 种基础检验。

---

## 三、技术架构

```
┌──────────────────────────────────────────────┐
│ 前端  uni-app Vue3 + Vite + Pinia + uview-plus + ECharts │
│ 21 个页面 · 6 个自研组件 · 12 个 API 封装      │
│ H5（端口 8080）/ 微信小程序 / App             │
└───────────────┬──────────────────────────────┘
                │ ① 云对象调用（uniCloud 客户端 SDK + 自建 Token）
                │ ② /pyapi 开发代理 → 本地 Python 统计服务（127.0.0.1:8765）
┌───────────────▼──────────────────────────────┐
│ uniCloud 服务空间（支付宝云 / 阿里云，免费版） │
│ 10 个云对象 + 2 个定时云函数 + 1 个公共模块   │
│ 15 张数据表（Schema 权限全部为 false）        │
└───────────────┬──────────────────────────────┘
                │ ③ 服务端 HTTPS 调用（Key 只在云端，不进前端）
┌───────────────▼──────────────────────────────┐
│ DeepSeek 大模型 API（OpenAI 兼容协议）         │
│ 文献结构化 · AI 解读 · 联合分析 · 报告撰写      │
└──────────────────────────────────────────────┘

┌──────────────────────────────────────────────┐
│ 本地 Python 统计服务（FastAPI，127.0.0.1:8765）│
│ pandas / numpy / scipy / statsmodels /        │
│ lifelines / scikit-learn                      │
│ 统计计算 · 数据质量 · 规律扫描 · 本地邮箱账号    │
└──────────────────────────────────────────────┘

┌──────────────────────────────────────────────┐
│ Windows 桌面端（Electron + electron-builder）  │
│ 内置 Python 引擎与前端静态资源，NSIS 安装包      │
└──────────────────────────────────────────────┘
```

### 技术栈一览

| 层 | 技术 |
|---|---|
| 前端框架 | uni-app、Vue 3.4、Vite 5、Pinia 2、uview-plus 3 |
| 图表 | Apache ECharts 5 |
| 云端后端 | uniCloud 云对象 / 云函数、云数据库、云存储、定时触发器 |
| 公共模块 | `mr-common`（鉴权、统一响应、任务状态机、AI 客户端、Node 统计引擎、中英文关键词规则提取） |
| AI | DeepSeek（OpenAI 兼容 `/chat/completions`，可切换其他兼容端点） |
| 统计服务 | Python 3.11、FastAPI、pandas、NumPy、SciPy、Statsmodels、Lifelines、scikit-learn |
| 桌面端 | Electron 45、electron-builder 26（NSIS x64） |
| 工程化 | npm、Git、HBuilderX 4.76、PyInstaller（Python 引擎打包） |

---

## 四、目录结构

```
MedResearch-AI/
├── pages/                  # 21 个页面（工作台/文献/分析/知识库/前沿/助手/报告/任务/我的/登录）
├── components/             # 6 个自研组件（布局、图标、图表、空状态、统计卡、任务进度）
├── api/                    # 12 个前端 API 封装（统一解包与错误提示）
├── store/                  # Pinia：user / task / app
├── utils/                  # 常量、格式化、本地存储、云调用封装、主题
├── styles/                 # 全局样式与设计令牌
├── static/                 # 静态资源
├── uniCloud-alipay/        # 支付宝云空间目录（当前使用；改用阿里云时为 uniCloud-aliyun）
│   ├── cloudfunctions/
│   │   ├── common/mr-common/   # 公共模块（必须最先上传）
│   │   ├── user-co/            # 账号与个人 Key（云对象）
│   │   ├── literature-co/      # 文献库与关键词（云对象）
│   │   ├── parser-co/          # PDF 解析任务（云对象）
│   │   ├── dataset-co/         # 数据集管理（云对象）
│   │   ├── analysis-co/        # 统计分析与 AI 解读（云对象）
│   │   ├── knowledge-co/      # 知识库 / 趋势 / 对比（云对象）
│   │   ├── feed-co/            # 科研前沿订阅（云对象）
│   │   ├── ai-co/              # AI 助手（云对象）
│   │   ├── report-co/          # 报告生成（云对象）
│   │   ├── task-co/            # 任务中心（云对象）
│   │   ├── task-worker/        # 定时补偿函数（每分钟）
│   │   └── feed-worker/        # 科研前沿定时抓取函数
│   └── database/               # 15 个 Schema（权限全部 false，前端不可直连数据库）
├── python-service/         # FastAPI 统计 + 本地邮箱账号服务
│   ├── app/routers/        # auth / datasets / statistics
│   ├── app/services/       # 描述/推断/高级统计、质量、规律、可视化、数据加载、脱敏
│   ├── start.bat           # 一键建虚拟环境、装依赖、启动（端口 8765）
│   ├── selftest.py         # 全部统计方法合成数据自测
│   └── test_patterns.py    # 数据规律扫描自测
├── desktop/                # Electron 桌面端（main.js / preload.js / config.json / build/）
├── scripts/                # 一键启动、H5 构建部署、静态检查、同步脚本
├── docs/                   # 部署说明、API 配置说明、测试报告、开发计划、已知问题
├── 启动MedResearch.bat      # 双击一键启动（Python 服务 + H5 开发服务器 + 自动开浏览器）
├── 同步到GitHub.bat         # 双击一键「提交并推送」到 GitHub（见第七节）
├── manifest.json           # uni-app 配置（AppID、H5 端口 8080、/pyapi 代理）
├── pages.json              # 页面路由、tabBar、easycom
├── main.js / App.vue       # 应用入口与全局状态恢复
└── package.json            # 前端依赖与脚本
```

---

## 五、快速开始（本地运行）

### 环境要求

- **Node.js 18+**（推荐 22 LTS）与 npm；
- **Python 3.11**（统计服务，建议使用独立虚拟环境）；
- 可选：**HBuilderX 4.x**（图形化运行 / 上传云函数与 Schema / 打包 App）；
- 可选：一个 **uniCloud 服务空间**（仅云端功能需要，免费版即可）与一个 **DeepSeek API Key**（仅 AI 功能需要）。

### 方式 A：一键启动（推荐，无需打开 HBuilderX）

1. 双击项目根目录的 **`启动MedResearch.bat`**；
2. 首次运行会自动 `npm install` 并创建 Python 虚拟环境、安装依赖（需联网，首次较慢）；
3. 就绪后自动打开 <http://127.0.0.1:8080/>，Python 统计服务运行在 <http://127.0.0.1:8765>；
4. 保持弹出的命令行窗口开启，关闭窗口即停止全部本地服务。

也可手动分步执行：

```bash
npm install                       # 安装前端依赖
npm run py:install                # 安装 Python 统计服务依赖
npm run py:start                  # 启动 Python 服务（127.0.0.1:8765）
npm run dev:h5:cli               # 启动 H5 开发服务器（127.0.0.1:8080）
```

### 方式 B：HBuilderX 图形化运行

用 HBuilderX 打开**项目根目录**（能直接看到 `manifest.json`、`pages.json`、`pages/`、`uniCloud-alipay/` 的那一层），菜单 **运行 → 运行到浏览器 → Chrome/Edge**。

### 方式 C：桌面版

运行 `MedResearchAI-Setup-0.1.0.exe` 按向导安装（可自选安装目录、创建桌面与开始菜单快捷方式）。桌面版内置 Python 统计引擎，启动后直接加载云端 H5 地址，无需本地配置环境。

### 自检

- Python 健康检查：<http://127.0.0.1:8765/health> 返回 `{"status":"ok",...}`；
- 接口文档（Swagger）：<http://127.0.0.1:8765/docs>；
- 统计引擎自测：`python-service\.venv\Scripts\python.exe selftest.py`（应全部 PASS）；
- 规律扫描自测：`python-service\.venv\Scripts\python.exe test_patterns.py`（应输出 `ALL PATTERNS TESTS PASSED`）。

---

## 六、账号、API Key 与数据安全

### 三套互不互通的身份体系

| 身份 | 登录方式 | 数据位置 | 适用场景 |
|---|---|---|---|
| **本地邮箱账号**（默认） | 邮箱/用户名 + 密码（≥8 位） | 本机 Python 服务 SQLite，PBKDF2-SHA256 加盐哈希 | 本地运行、无需云空间 |
| **云端 uniCloud 账号** | `user-co` 云对象校验 | uniCloud 云数据库 `users` 集合（scrypt 加盐） | 云端部署、多端同步 |
| **免登录本地演示** | 登录页一键进入 | 仅浏览器会话 | 快速浏览界面 |

### 每人使用自己的 AI Key（多用户隔离）

- 每位用户登录后，在 **「我的 → 配置 AI Key」** 填写**本人的** DeepSeek Key，Key 仅保存在该用户自己的 `users.ai_api_key` 字段，前端不回显明文（仅显示如 `sk-a05****41f7` 的脱敏值）。
- AI 调用只使用**当前登录用户本人**的 Key，各自消耗各自的 DeepSeek 额度，**互不共用、互不可见**；未配置本人 Key 时不会回退使用平台所有者或其他用户的 Key。
- 开发者兜底 Key（云函数环境变量 `DEEPSEEK_API_KEY` / 本地 `config.json` / 云端 `config` 集合）仅在**无用户身份的系统内部调用**时使用。

### 安全设计

- 数据库 15 张表的 `permission` 全部为 `false`，前端不能直接读写数据库，必须经带登录鉴权与资源归属校验的云对象访问；
- 所有真实密钥（DeepSeek Key、uniCloud accessKey/secretKey、本地账号库 `mr_auth.db`、本地 `config.json`、构建产物与依赖目录）均通过 `.gitignore` 排除，**不会提交到 Git**；
- 日志在发送给 AI 前会检测并对手机号、身份证号、邮箱等直接标识符做脱敏；
- Python 统计服务默认只监听 `127.0.0.1`，不暴露公网。

> 详细的云端部署步骤（关联服务空间、上传公共模块与云函数、上传 Schema、配置环境变量、构建并部署 H5 托管）见 **[`docs/部署说明.md`](docs/部署说明.md)** 与 **[`docs/API配置说明.md`](docs/API配置说明.md)**。
> 注：`docs/` 文档撰写于早期版本，其中云函数/数据表/页面数量与服务空间名称可能与当前代码（本 README 以实际代码为准）存在差异，操作时以本 README 与项目实际目录为准。

---

## 七、如何同步代码到 GitHub（本仓库）

本仓库已关联远程 `origin`（`https://github.com/komelo324125-cmyk/MedResearch-AI`，私有），默认分支 `main`。

**最简单的方式——双击一键同步：**

1. 在 HBuilderX 里改完代码并保存；
2. 双击项目根目录的 **`同步到GitHub.bat`**；
3. 按提示输入一句提交说明（直接回车则使用默认说明），脚本会自动完成 `git add → commit → push`；
4. 看到 `推送成功` 即完成，GitHub 仓库页面刷新即可看到最新代码。

**命令行方式（等价）：**

```bash
git add -A
git commit -m "你的修改说明"
git push
```

> 首次推送需在弹出的 GitHub 登录窗口中授权一次（Git Credential Manager），之后凭据会被系统记住。若 `git push` 报网络超时，请先确认本机代理软件（如 SakuraCat）已开启；本仓库已为 `github.com` 单独配置代理与 OpenSSL 后端（仅影响 git，不影响其他软件）。

---

## 八、文档索引

| 文档 | 内容 |
|---|---|
| [`docs/部署说明.md`](docs/部署说明.md) | 系统架构、本地/云端部署、账号体系、首次走查、FAQ、目录结构 |
| [`docs/API配置说明.md`](docs/API配置说明.md) | DeepSeek Key 多用户隔离、Python 服务地址、依赖镜像、错误码对照 |
| [`docs/测试报告.md`](docs/测试报告.md) | 功能与统计引擎测试结果 |
| [`docs/开发计划.md`](docs/开发计划.md) | 迭代规划与里程碑 |
| [`docs/已知问题清单.md`](docs/已知问题清单.md) | 已知限制、规避方案与后续增强 |

---

## 九、免责声明

- 本项目为**科研学习与演示用途**的学生项目，统计方法与 AI 生成内容仅供参考，正式科研结论请结合专业统计软件（如 R / SPSS）并由专业人员复核。
- 平台不提供任何医疗诊断建议；上传的文献与数据请确保你拥有合法使用权限，并遵守所在机构的科研伦理与数据安全规定。
- DeepSeek 等第三方服务的可用性、计费与数据处理以其官方条款为准；本项目不代为购买任何云资源或 API 额度。

---

© 2026 MedResearch AI · 本仓库为私有项目，未经作者许可请勿公开传播或用于商业用途。
