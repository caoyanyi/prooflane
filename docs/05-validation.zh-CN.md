# MVP 交付验证记录

日期：2026-12-24。环境：Linux、Node v24.22.2、npm 12.2.1。项目 `/data/prooflane`，v0.1.0。本记录描述实际运行的检查，不代表外部用户验收或市场验证。

## 已通过

| 检查 | 结果与证据 |
| --- | --- |
| 类型检查 | 浏览器与服务端 TypeScript 均通过 |
| 单元/集成测试 | `npm test`，12 项通过，0 失败 |
| 生产构建 | TypeScript 服务编译 + Vite 客户端构建通过；不依赖外部字体或 CDN |
| 浏览器流程 | Playwright Chromium，2 项通过；实际创建模型、错误校验、创建测试集、评测、展开输出、下载 HTML、刷新后读取历史 |
| 响应式 | 1440px 桌面与 390px 手机截图；手机页面无整体水平溢出（矩阵在自身容器滚动） |
| UI 网络依赖 | 浏览器流程中无外部网络请求 |
| 后台检查 | `scripts/check-background.sh` 立即返回，由独立后台进程完成，`.runtime/check.status` 为 `passed` |
| 服务部署 | systemd `prooflane.service` 已 active/running 且 enabled；`/api/health` 返回 ok、0.1.0 |
| 实际进程重启 | 创建一个 active 和一个 queued 任务后重启服务；active 被标记 interrupted 且没有重放，queued 自动继续，6/6 通过 |
| 工作区权限 | 实际 `.runtime` 目录权限为 0700 |
| Git | 本地 main 分阶段提交；MVP 本地验收后，所有者提供 GitHub 仓库，已配置 origin 为 `git@github.com:caoyanyi/prooflane.git` |
| 生产依赖审计 | `npm audit --omit=dev --audit-level=high` 报告 0 vulnerabilities；仅代表本次依赖数据库结果 |

单元/集成覆盖：规则语义与分位数；拒绝原始密钥字段、重复案例和非法 URL；快照隔离；数据库重开恢复；取消不被 worker 覆盖；取消/中断的已发送请求保留未知费用、未发送单元费用为零；报告转义及默认隐藏内容；API 管理鉴权、Host/Origin、内容类型；CRUD/导出/删除后的历史保留；OpenAI/Ollama 请求映射；禁止重定向和常见元数据目标；软预算/未知 usage；供应商错误正文不入库与响应大小限制。

## 验证限制

- 没有接入用户付费模型凭证；真实云服务、实际账单和本地 Ollama 实例的端到端测试尚待用户配置。两个协议已经通过本地 HTTP 模拟服务验证，不能等同已验证所有供应商实现。
- Demo 输出为原创确定性样本，token 为模拟字符近似值；截图中的通过率与延迟不能用于真实模型能力比较。
- Docker：已尝试 `docker build -t prooflane:0.1.0 .`，但外部 Node 基础镜像的一层下载长期停滞，约 2 分钟只由 4.19 MB 增至 5.24 MB / 28.25 MB，已终止该验证进程。Dockerfile/Compose 已交付，镜像构建与容器启动尚未通过验收；Node 直接运行与 systemd 部署已验证。原始日志 `.runtime/docker-build.log`。上述测试结果来自本地执行，不能据此推断 GitHub Actions 的执行状态；远程结果请查看仓库 Actions 页面。
- 没有做多用户并发、长周期负载或第三方安全审计；单进程 SQLite 与可信管理员是当前边界。
- 市场访谈、留存和 Star 指标均尚未验证，路线图中的指标为目标值。

## 复验

```bash
cd /data/prooflane
npm run check
npm run test:e2e
systemctl is-active prooflane
curl http://127.0.0.1:4141/api/health
```

运行日志在 `.runtime/check.log`、`.runtime/e2e.log` 和 journal；实际重启结果保存在 `.runtime/restart-verification.json`，这些工作区文件不纳入 Git。桌面预览为 `docs/preview.png`；移动截图为 `test-results/mobile.png`（不纳入 Git）。
