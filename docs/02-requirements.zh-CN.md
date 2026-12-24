# 需求规格：v0.1 MVP

## 1. 范围与优先级

P0 为 MVP 发布阻断项；P1 同样纳入本次 MVP，在核心闭环之后交付；P2 留给后续版本。单用户、本地工作区；浏览器与服务同源；无需账户和云端上传。

| ID | 优先级 | 功能 | 验收条件 |
| --- | --- | --- | --- |
| M01 | P0 | 自定义模型管理 | 创建、编辑、删除；模型名、协议、Base URL、密钥环境变量名、温度、输出上限、超时、输入/输出单价；校验错误可见 |
| M02 | P0 | 三类适配器 | OpenAI Chat Completions 兼容、Ollama 原生、明确标注的确定性 Demo；Demo 不消耗额度 |
| M03 | P0 | 测试集编辑 | 系统提示词、案例名、输入及规则；Web JSON 编辑和文件导入；格式错误不覆盖旧数据 |
| M04 | P0 | 规则引擎 | 包含、完全相等、合法 JSON、JSON 顶层必需键；全部规则通过才通过；不执行用户代码 |
| M05 | P0 | 持久化任务 | 模型×案例展开矩阵；创建快照后后台执行；刷新页面和 shell 断开不影响服务器内任务 |
| M06 | P0 | 停止与恢复 | 取消立即终止当前 HTTP 请求并标记未完成项；重启后将运行中单元标记 interrupted，不自动重发可能计费的请求；继续排队任务 |
| M07 | P0 | 结果比较 | 每格输出、通过规则数、错误、延迟、token；逐模型通过率及 P50/P95 延迟；错误计入失败分母 |
| M08 | P0 | 持久化与凭证 | SQLite WAL；任务快照不受后续模型/测试集编辑影响；仅存密钥变量名，API 不接受原始 key 字段 |
| M09 | P0 | 基础服务防护 | 默认仅回环监听；Host/Origin 检查；跨站请求拒绝；非回环绑定必须提供管理 token；禁止端点重定向和明显云元数据目标 |
| M10 | P0 | 开箱即用 | 自动创建 Demo 模型和原创入门集；不自动运行真实模型；提供健康检查和清晰启动说明 |
| M11 | P1 | 预算控制 | 用户指定美元软预算；达到后不再发送下一请求；已知单价与供应商 token 统计计算；缺失 usage 标为未知且预算任务停止 |
| M12 | P1 | 历史与重跑 | 历史运行列表、详情、状态；使用当前配置重跑时说明并创建新快照 |
| M13 | P1 | 导出与分享 | 导出测试集 JSON、仅指标 HTML、用户主动选择的完整 HTML、去掉模型连接配置的完整结果 JSON；HTML 无脚本与外部资源并转义所有文本 |
| M14 | P1 | 运行反馈 | 进度、总数、错误、取消、完成；轮询刷新；网络错误明确展示 |
| M15 | P1 | 工程交付 | 锁文件、CI、测试、Docker 配置、后台启动/停止/日志脚本、分批 Git 提交、文档 |

MVP 不包含：多租户、原生 Anthropic/Gemini 协议、LLM 主观裁判、Agent 工具执行、MCP、分布式队列、语义相似度、GPU 调度、自动公开排行榜。可通过兼容网关接入其他模型，但须由用户自行提供网关。

## 2. 页面与交互

- 工作台：侧栏切换 Compare / Models / Test suites / History；始终可见本地工作区标识。
- 对比页：测试集下拉、多选模型、软预算、运行按钮；未选择模型或测试集时禁用；任务运行时显示停止。
- 结果区：显式 Demo/real 标签、状态、进度条；模型汇总卡与案例矩阵；展开单元格看完整输出和规则结果。
- 模型页：表单可修改所有受支持参数；密钥字段只接受环境变量名，如 `MY_MODEL_API_KEY`；帮助说明服务重启后读取新环境。
- 测试集页：JSON 编辑器、导入与导出、保存/新建/删除；给出合法模板及字段提示。
- 历史页：按时间倒序；打开记录不触发任何新模型请求。
- 鉴权：配置管理 token 时在 UI 输入，保存在 sessionStorage；同源 API 使用 Bearer，导出通过 fetch 下载以携带鉴权。

## 3. 数据模型

Model：id/name/provider/baseUrl/model/apiKeyEnv/temperature/maxTokens/timeoutMs/inputPrice/outputPrice。价格单位 USD/百万 token，默认 0 代表用户配置为免费，非从网络自动更新。

Suite：id/name/description/systemPrompt/cases[{id,name,prompt,assertions[]} ]。规则 `{type:'contains'|'equals'|'json'|'json_keys',value?:string}`；json_keys 为逗号分隔顶层键。

Run：id/createdAt/status/suiteSnapshot/modelSnapshots/budgetUsd；Result：runId/modelId/caseId/status/output/error/latencyMs/inputTokens/outputTokens/costUsd/checks。输出缺失 token 统计时 costUsd=null；Demo token 数为模拟值。未知成本不显示为 0。

任务状态：queued → running → completed / cancelled / budget_exceeded / interrupted。单元状态：queued → running → passed / failed / error / cancelled / skipped / interrupted。completed 表示执行结束，不保证所有用例通过。

## 4. API 与限制

`GET /api/health` 无敏感信息；`GET/POST /api/models`、`PUT/DELETE /api/models/:id`；测试集同结构；`GET/POST /api/runs`、`GET /api/runs/:id`、`POST /api/runs/:id/cancel`、`GET /api/runs/:id/export?format=html|json&details=1`。

限制：请求体 1 MB；单集最多 100 案例；一次最多 8 模型且矩阵 ≤300；排队/运行任务最多 20；HTTP 响应体上限 2 MB；模型超时 1–120 秒。MVP 单 worker 串行执行，方便预算与取消语义。仅支持文本响应，不解释工具调用或执行输出。

错误：校验 400、未授权 401、未找到 404、队列满 409、意外错误 500（不返回内部堆栈）。供应商错误只保存状态码和通用描述，避免响应正文泄露凭证。

## 5. 非功能需求与可验证边界

- 重启可恢复历史与队列；运行中请求不自动重试，避免未知费用重复支付。
- 每次运行捕获模型与测试集参数；报告记录版本和时间。不能保证第三方同名模型版本永远不变。
- 延迟为完整响应耗时，包含网络与排队于供应商的时间；非 TTFT。P95 使用 nearest-rank。
- 预算为软限制，当前请求可能超额；未知 usage、无真实账单和供应商异步收费使硬上限不可保证。
- 提示词会发送给用户选择的远程端点；“本地优先”指工作区存储，不意味着远程评测离线。
- 不接受任意代码或正则，降低执行风险；自定义端点面向受信任管理员。允许局域网与回环以支持 Ollama；生产需自行设出网策略，不能宣称完整 SSRF 隔离。
- SQLite 为单进程设计；服务使用独占文件锁避免两个 worker 操作同一数据目录。重启遇到失效锁自动检测 PID。
- 桌面与移动浏览器可用、键盘能操作、表单具有标签；界面以英文为主，中文说明齐全。

## 6. 发布验收

全新安装可构建运行；Demo 在无 API key 情况下完成；兼容 API 与 Ollama 用本地协议模拟服务器验证请求映射；输入校验、导出转义、未知 usage、预算、取消、重启状态、配置快照、鉴权与同源保护有针对性测试。真实供应商验收需用户配置自有凭证；无凭证时不宣称已做真实联网模型验收。
