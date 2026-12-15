# API 与本地服务配置说明

> 适用版本：v0.3.3　更新日期：2026-12-14
> 本文说明 DeepSeek 大模型 Key、Python 统计服务地址、依赖镜像与常见错误码。
>
> **v0.3.3 重要变更（多用户、每人用自己的 Key）**：本平台已从"全站共用一个 Key"改为**每个登录用户在「我的 → 配置 AI Key」填写并保存自己的 DeepSeek Key**，Key 仅加密/明文存储在该用户自己的 `users.ai_api_key` 字段，AI 调用只使用当前登录用户本人的 Key，**各自消耗各自的 DeepSeek 额度，互不共用、互不可见**。未配置自己 Key 的用户仍可使用 PDF 文本解析、规则关键词、章节切分、数据统计、趋势聚合等**不依赖 AI** 的功能，AI 深度功能（AI 结构化、AI 综述、AI 解读、AI 问答、AI 报告）会明确提示"请配置你自己的 Key"并优雅降级，不会回退使用平台所有者或其他用户的 Key。

---

## 1. DeepSeek API Key 配置

### 1.1 在哪里获取 Key

1. 打开 DeepSeek 开放平台 <https://platform.deepseek.com>，注册并登录。
2. 进入 **API keys** 页面，点击 **创建 API key**，复制形如 `sk-xxxxxxxx` 的字符串（**只显示一次，请立即保存**）。
3. 如账户余额不足，在 **充值** 页面充值（按 token 计费，本项目单次分析通常消耗很少；具体单价以官网当前公示为准）。

> 安全红线：**Key 只能保存在服务端**（用户自己的 `users.ai_api_key` 字段 / 云函数环境变量 / 本地被 git 忽略的配置文件）。严禁把 Key 写进 `pages/`、`components/`、`api/`、`utils/` 等前端代码，也不要提交到 Git。前端「我的 → 配置 AI Key」只会显示脱敏后的 Key（如 `sk-a05****41f7`），无法回显明文。

### 1.2 普通用户：在「我的」里配置自己的 Key（推荐，多用户版本的标准方式）

1. 运行 H5 并**用自己的邮箱注册 / 登录**（每位老师、同学各自一个账号）。
2. 进入 **我的 → DeepSeek AI 服务（我的 Key）→ 配置 AI Key**。
3. 在输入框粘贴**你自己的** `sk-...`，点击 **保存到我的账号**。
4. 云对象 `user-co.saveApiKey` / `ai-co.saveApiKey` 会把 Key 写入**当前登录用户自己的** `users.ai_api_key` 字段（同时记录 `ai_api_key_updated_at`），前端不保存明文、不回显完整 Key。
5. 保存后状态卡显示"已配置"与脱敏 Key；想更换就粘贴新 Key 覆盖，想清除可点"清除我的 Key"（`user-co.clearApiKey`）。
6. **每个账号的 Key 互相隔离**：A 配置的 Key 只用于 A 的 AI 调用，B 看不到、也不会用到 A 的 Key；费用各自走自己的 DeepSeek 账户。

> 未配置自己 Key 的用户：PDF 文本解析、规则关键词、章节切分、数据统计、趋势聚合等**不依赖 AI 的功能照常可用**；AI 结构化 / 综述 / 解读 / 问答 / 报告等会返回 `AI_NOT_CONFIGURED` 并在界面提示去配置本人 Key，任务以 `ai_degraded` 优雅降级，**不会静默借用平台所有者或其他用户的 Key**。

### 1.3 平台所有者 / 开发者的可选兜底配置（仅系统内部调用，普通用户无需配置）

> **多用户版本下，普通登录用户的 AI 调用只认其本人 `users.ai_api_key`（见 1.4）。** 以下三种来源仅在**调用方没有携带用户身份（uid 为空）的系统内部 / 定时任务防御性场景**下才会作为兜底，普通老师 / 同学正常使用时不会走到，也不会用它们替代用户自己的 Key。

#### 方式 A：云函数环境变量（开发者兜底，部署后长期有效）

1. 打开 [uniCloud 控制台](https://unicloud.dcloud.net.cn/)，选择本项目关联的服务空间（当前为支付宝云空间 `kami1`；若你使用的是阿里云，则选择对应的阿里云空间）。
2. 进入 **云函数 / 云对象**，任选一个云对象（例如 `ai-co`）→ **配置** → **环境变量**。
3. 新增环境变量：
   - 名称：`DEEPSEEK_API_KEY`
   - 值：你的 `sk-...`
4. 保存。**所有云对象共用同一服务空间的环境变量**，配置一次即可，无需逐个函数设置。
5. 若某云对象在配置前已上传，建议对 `ai-co`、`analysis-co`、`knowledge-co`、`report-co`、`parser-co`、`user-co` 重新上传部署一次，确保读取到新环境变量（环境变量通常在函数冷启动时读取，重新部署最稳妥）。

可选环境变量（不填则用默认值）：

| 变量名 | 默认值 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | 无 | DeepSeek 密钥（仅无用户身份的系统内部调用兜底） |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | OpenAI 兼容接口根地址（一般不用改） |
| `DEEPSEEK_MODEL` | `deepseek-chat` | 模型名，可改为 `deepseek-reasoner` 等 |
| `MR_AI_PROVIDER` | `deepseek` | 模型供应商标识（预留多供应商） |
| `PY_SERVICE_URL` | 空 | 云端调用 Python 服务的地址（见第 2 节，一般留空） |

#### 方式 B：云端 config 集合全局 Key（旧版遗留，已不再对登录用户生效）

v0.3.3 之前，前端设置页提交的 Key 写入云端 `config` 集合（`key = deepseek_api_key`），全站共用。**v0.3.3 起，已登录用户的 AI 调用不再读取该全局记录**，只读取本人 `users.ai_api_key`；该记录仅作为无 uid 系统内部调用的最后兜底保留。历史全局 Key 已由开发者迁移到平台所有者本人账号下（`users.ai_api_key`），旧 config 记录保留作备份，确认无误后可在 uniCloud 控制台删除 `config` 集合中 `key=deepseek_api_key` 的文档。

#### 方式 C：本地配置文件（仅本机开发调试）

1. 复制模板：
   `uniCloud-alipay/cloudfunctions/common/mr-common/config.example.json`
   为同目录下的 `config.json`。
2. 填入：

```json
{
  "deepseek": {
    "apiKey": "sk-你的真实Key",
    "baseUrl": "https://api.deepseek.com",
    "model": "deepseek-chat"
  },
  "ai": { "provider": "deepseek" },
  "python": { "baseUrl": "" }
}
```

3. `config.json` 已被 `.gitignore` 忽略，不会被提交。**注意：该文件位于公共模块目录，上传公共模块时会一并上传到云端**，因此仅建议在本地调试时使用；正式部署推荐改用方式 A，避免把个人 Key 随公共模块上传。

### 1.4 配置读取优先级（v0.3.3 多用户隔离，重要）

`mr-common/config.js` 中 `getAiConfig(db, uid)` 的实际顺序为：

1. **当调用方携带登录用户 `uid`（所有业务云对象方法、worker 任务均会透传 `auth.uid` / `task.user_id`）**：**只读取该用户本人的 `users.ai_api_key`**。
   - 本人已配置 → 使用本人 Key（`configSource='user'`）；
   - 本人未配置 → 直接返回空配置（`configSource='none'`），**不会回退到环境变量 / 本地文件 / 全局 config**，AI 功能返回 `AI_NOT_CONFIGURED` 并引导其配置自己的 Key。
2. **仅当 `uid` 为空（系统内部 / 定时任务等无用户身份的防御性调用）**：才按以下顺序兜底：
   1. 云函数环境变量 `DEEPSEEK_API_KEY`（或 `MR_AI_API_KEY`）；
   2. 本地公共模块 `config.json` 中的 `deepseek.apiKey`；
   3. 云端数据库 `config` 集合中的 `deepseek_api_key`（旧版全局记录）。

> 说明：本地 `config.json` 仅在其填入**非空** Key 时才会覆盖数据库配置；若该字段为空字符串，会自动继续向下读取数据库配置。所有 9 处业务 AI 调用点（`ai-co`、`analysis-co`、`knowledge-co`、`parser-co`）均已透传当前用户身份，worker 异步任务透传 `task.user_id`，确保后台解析 / 报告也使用任务所属用户的 Key。

### 1.4 模型调用参数（服务端统一客户端 `mr-common/aiClient.js`）

- 协议：OpenAI 兼容 `POST {baseUrl}/chat/completions`，请求头 `Authorization: Bearer <key>`。
- 默认模型：`deepseek-chat`；默认 `temperature = 0.3`（医学结构化任务偏稳定），`max_tokens = 4096`。
- 超时：单次请求 90 秒；对 HTTP 429 / 5xx 自动指数退避重试最多 3 次（约 0.7s、1.4s、2.8s）。
- 缓存：相同请求（模型+消息+参数）的结果写入 `ai_cache` 集合，7 天内复用，减少重复消耗。
- 结构化输出：需要 JSON 的任务（文献结构化、联合分析等）使用 `response_format=json_object`；若模型返回非法 JSON，会自动追加一次"只输出合法 JSON"的修复重试。
- 隐私：发送前用 `detectSensitive` 检测手机号、身份证号、邮箱等直接标识符并在云函数日志告警（不阻断，提醒用户去标识化）。

---

## 2. Python 统计服务地址配置

### 2.1 H5（浏览器）——无需配置

`manifest.json` 的 `h5.devServer.proxy` 已配置：

```json
"/pyapi": {
  "target": "http://127.0.0.1:8765",
  "changeOrigin": true,
  "pathRewrite": { "^/pyapi": "" }
}
```

前端 `api/python.js` 在 H5 端固定请求相对路径 `/pyapi/...`，由 HBuilderX 开发服务器转发到本机 8765 端口，**不存在跨域问题，也无需填写地址**。

### 2.2 微信小程序 / App（真机）——需要填写局域网地址

小程序/App 没有开发服务器代理，`api/python.js` 会读取本地存储 `pyServiceUrl`（默认 `http://127.0.0.1:8765`，真机上的 127.0.0.1 指手机自身，不可用）。请：

1. 电脑与手机连接**同一 Wi-Fi/局域网**。
2. 电脑上用 PowerShell 执行 `ipconfig`，找到"无线局域网适配器 WLAN"下的 **IPv4 地址**，例如 `192.168.1.10`。
3. 前端进入 **我的 → 设置 → Python 服务地址**，填写 `http://192.168.1.10:8765`（替换为你的实际 IP），保存。
4. Windows 首次可能弹出防火墙提示，勾选"专用网络"并允许访问；若仍不通，可在"Windows 安全中心 → 防火墙 → 高级设置 → 入站规则"放行 8765 端口。
5. 手机浏览器访问 `http://192.168.1.10:8765/health`，能返回 `{"status":"ok"}` 即网络通畅。

> 若要在公网/云端使用 Python 服务，需自行部署到有公网 IP 的服务器并配置 HTTPS 与访问鉴权；**本项目不会替你购买服务器或云资源**。云端云函数若要调用该 Python 服务，可配置环境变量 `PY_SERVICE_URL`（当前第一阶段云端统计走内置 Node 引擎，Python 主要服务于前端直连）。

### 2.3 启动与自检

- 启动：双击 `python-service/start.bat`（自动建虚拟环境、装依赖、启动服务）。
- 健康检查：<http://127.0.0.1:8765/health>
- 接口文档：<http://127.0.0.1:8765/docs>
- 自测：`python-service\.venv\Scripts\python.exe selftest.py`（全部 PASS、退出码 0 即正常）。
- 规律扫描自测：`python-service\.venv\Scripts\python.exe test_patterns.py`（输出 `ALL PATTERNS TESTS PASSED`）。

### 2.4 数据规律接口 `POST /api/statistics/patterns`

请求体二选一（与其他统计接口一致，由 `data_loader.resolve_dataframe` 统一取数）：

```json
{ "datasetId": "ds_xxx" }
```

或内联数据（无需先上传）：

```json
{ "data": { "columns": ["age", "group"], "rows": [{ "age": 30, "group": "A" }] } }
```

返回（经 `sanitize` 清洗，全部为可 JSON 序列化的真实计算结果）：

| 字段 | 含义 |
|---|---|
| `profile` | 数据画像：行列数、数值/分类/布尔/日期/文本列数、缺失率、重复行、质量分、分组均衡 `groupBalance`、各列画像 |
| `patterns[]` | 规律列表，每条含 `id/type/level/title/detail/metrics`；`type` 为 `distribution/correlation/group_difference/association/missing`，`level` 为 `danger/warning/info` |
| `counts` | 五类规律各自条数 |
| `summary` | 规则生成的客观文字摘要（非 AI） |
| `disclaimer` | 探索性分析、未做多重比较校正等声明 |

阈值集中在 `python-service/app/services/patterns.py` 顶部，可按需调整：相关 `|r|≥0.5` 提示、`≥0.7` 提示共线性；组间差异 `p<0.05`（2 组 Mann-Whitney U、≥3 组 Kruskal-Wallis）；分类关联 `p<0.05` 且 Cramér's V `≥0.3`；缺失率 `≥20%` 提示、`≥50%` 危险；偏度 `|skew|≥1` 警告、IQR 异常值占比 `≥5%` 警告。

> 前端经 `api/python.js → pythonApi.patterns(payload)` 调用（超时 120s）。`p` 值四舍五入后可能为 `0.0`，前端统一显示为 `<0.0001`。

---

## 3. 依赖镜像源（国内网络加速）

### 3.1 Python pip 镜像

`start.bat` 默认使用阿里云镜像安装：

```
https://mirrors.aliyun.com/pypi/simple/
```

若阿里云镜像偶发超时，可手动改用以下任一镜像重试（已下载的包会走 pip 缓存，不会重复下载）：

- 腾讯云：`https://mirrors.cloud.tencent.com/pypi/simple/`
- 华为云：`https://repo.huaweicloud.com/repository/pypi/simple`
- 清华：`https://pypi.tuna.tsinghua.edu.cn/simple`

手动安装命令（在 `python-service` 目录、激活虚拟环境后）：

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt `
  -i https://mirrors.aliyun.com/pypi/simple/ --timeout 120 --retries 30
```

> 依赖版本已在 `requirements.txt` 锁定兼容组合：numpy 1.26.4（兼容 lifelines 0.29 对 numpy<2 的要求）、pandas 2.2.3、scipy 1.14.1、statsmodels 0.14.4、lifelines 0.29.0、scikit-learn 1.6.0、fastapi 0.115.6。**请勿随意把 numpy 升到 2.x**，否则 lifelines 可能无法安装。

### 3.2 前端 npm 镜像

前端依赖已用 npmmirror 安装完成（`node_modules` 已就绪）。若日后需要重新安装：

```powershell
cd E:\projects\MedResearch-AI
npm install --registry=https://registry.npmmirror.com
```

---

## 4. 本轮新增的云对象方法（前端 API 已封装）

| 云对象.方法 | 前端封装 | 作用 | 关键返回 |
|---|---|---|---|
| `literature-co.extractKeywords(id)` | `literatureApi.extractKeywords(id)` | 鉴权 + 资源归属校验后，聚合摘要 / 正文 / 文本块，用 `mr-common/keywords.js` 规则提取并合并已有 AI 关键词，回写 `literature.keywords` | `{ id, keywords, detail, count }` |
| `knowledge-co.trendAnalysis(params)` | `knowledgeApi.trendAnalysis({ ai:true })` | 基于本人文献库真实聚合年度量、年份×关键词矩阵、新兴词、分类趋势、标签；`ai!==false` 时追加 AI 综述，失败降级为 `aiError`，不影响聚合 | `{ empty,total,validYearCount,keywordCount,yearRange,yearlyCount,topKeywords,keywordYearMatrix,emergingKeywords,categoryTrend,topTags,aiSummary,model,aiError }` |
| `analysis-co.explainPatterns(payload)` | `analysisApi.explainPatterns(payload)` | 仅在 Python 扫描得到的 `profile/patterns/summary` 上做 AI 解读（数据特点 / 规律含义 / 风险局限 / 下一步建议），不生成统计数字；`datasetId` 仅用于归属校验，校验失败不阻断解读 | `{ aiExplanation, model }` |

> 三个方法都走统一 `mr.wrap` 响应与 `mr.requireAuth` 鉴权：未登录返回 `NOT_LOGIN`，未关联空间返回 `SPACE_NOT_LINKED`；未配置 Key 时 AI 部分返回 `AI_NOT_CONFIGURED`（关键词规则提取与趋势聚合仍可正常使用）。

---

## 5. 常见错误码对照

| 错误码 | 含义 | 处理建议 |
|---|---|---|
| `NOT_LOGIN` | 未登录或 Token 失效 | 重新登录；Token 经 `x-mr-token` 请求头传递 |
| `NO_PERMISSION` | 无权访问他人资源 | 确认访问的是本人上传的文献/数据/报告 |
| `SPACE_NOT_LINKED` | 未关联 uniCloud 服务空间 | 按《部署说明.md》第 3 步关联 |
| `AI_NOT_CONFIGURED` | 当前账号未配置**自己的** DeepSeek Key（多用户隔离，不会借用他人/全局 Key） | 登录后到「我的 → 配置 AI Key」填写本人 `sk-` Key；不填也可用非 AI 功能 |
| `AI_RATE_LIMIT` | 模型限流（429） | 系统已自动重试；若持续出现请稍后再试或检查账户额度 |
| `AI_API_ERROR` | 模型接口返回错误 | 查看云函数日志中的具体 HTTP 状态与报错信息 |
| `PY_SERVICE_OFFLINE` | Python 统计服务不可达 | 启动 `start.bat`，检查地址/端口/防火墙 |
| `FILE_TOO_LARGE` | 上传文件超过限制 | 压缩或拆分文件；云存储与云函数均有大小限制 |
| `UNSUPPORTED_FILE` | 不支持的文件类型 | 论文用 PDF，数据用 xlsx/xls/csv |
| `WORKER_FORBIDDEN` | 定时任务内部令牌校验失败 | 检查 `mr-common` 中 worker token 配置是否一致 |

---

## 6. 切换其他 OpenAI 兼容模型（可选）

统一客户端走 OpenAI 兼容协议，若要改用其他兼容服务（如本地部署的 vLLM、其他厂商兼容端点），只需在 `config.json` 或环境变量中修改：

- `DEEPSEEK_BASE_URL`：兼容端点根地址（需包含 `/chat/completions` 路径前缀，通常填到 `/v1` 之前的根，客户端会自动拼接 `/chat/completions`）；
- `DEEPSEEK_MODEL`：该服务支持的模型名；
- `DEEPSEEK_API_KEY`：对应服务的密钥。

> 切换模型后，文献结构化、AI 解读、报告等提示词均按通用医学科研助手设计，可能需要按新模型特性微调 `mr-common` 与各云对象中的 prompt。
