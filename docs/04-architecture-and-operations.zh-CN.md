# 架构与操作

## 架构

React + TypeScript + Vite 构建单页应用，Express 提供同源 API 和静态文件，Node 24 内置 SQLite 负责持久化。Node SQLite API 仍可能输出 experimental 提示；运行环境固定 Node 24，版本升级先跑测试。

```mermaid
flowchart LR
  Browser[React 工作区] --> API[Express API]
  API --> DB[(SQLite WAL)]
  API --> Queue[串行 Worker]
  Queue --> DB
  Queue --> Demo[确定性演示]
  Queue --> Compat[OpenAI 兼容 API]
  Queue --> Ollama[Ollama 原生]
  DB --> Export[静态 HTML / JSON]
```

模型和测试集以 JSON 实体保存；运行创建时在 JSON 序列化边界完成快照。Worker 每次单元状态变更持久化。任务端点使用 Zod 严格校验，未知字段拒绝。输出规则从不执行代码。

## 常用操作

默认项目 `/data/prooflane`；默认数据库 `/data/prooflane/.runtime/prooflane.sqlite`。实际监听地址由 `PROOFLANE_HOST`/`PROOFLANE_PORT` 决定。后台启动和 systemd 两种方式见 README，不能同时启动。

systemd：`systemctl status prooflane` 查看；`journalctl -u prooflane -n 80 --no-pager` 日志；`systemctl restart prooflane` 重启并读取 `.env`；`systemctl disable --now prooflane` 停止并取消自启。

远程浏览推荐 SSH 转发：`ssh -L 4141:127.0.0.1:4141 user@host`，再打开本机 `http://127.0.0.1:4141`。这样无需公开服务端口。

## 任务语义

一次任务为测试案例 × 模型。单进程串行发送，延迟从发送前到完整响应后计时。取消会中断 fetch 并立即写入取消状态，但远程供应商可能已接收并计费。到软预算或已有未知费用时跳过后续单元。队列任务可持久化；启动时 running 状态转为 interrupted，不自动重发。关机时 active 请求中断，下次启动恢复标记。

通过率分母为所有计划单元，未完成/取消不是成功。P50/P95 只使用已测得延迟，包含供应商错误延迟；采用 nearest-rank。成本为用户价格 × 供应商 token 统计；Demo token 为模拟字符近似值。展示已知小计，不把未知成本当作免费。

取消或中断时，已发出的真实模型请求在没有 usage 的情况下保留未知费用；尚未发送的单元费用为零。供应商取消请求后仍可能计费，需以其账单为准。

## 备份、恢复与升级

最简一致备份：先停服务，将 `.runtime` 内数据库、`-wal`、`-shm` 作为整体复制到权限为 700 的备份目录，或停止后使用 SQLite 备份工具。不要只在运行时复制 `.sqlite` 主文件。不要把备份和 `.env` 提交到 Git。

恢复：停服务 → 备份当前目录 → 恢复数据库文件组 → 启动 → 检查历史。锁文件记录 PID，过期 PID 可自动识别；不要在服务运行时删除锁文件。数据库没有公开删除历史 API，长期运行应定期做离线归档。本版本不支持多进程共享数据目录。

升级：先备份，`npm ci && npm run check`，然后重启。回滚至已有 Git 提交后重新安装、构建；出现数据库格式升级时须使用相应版本备份。本 MVP 只有初始化表，不承诺未来无迁移。

## API 示例

```bash
curl http://127.0.0.1:4141/api/models
curl -X POST http://127.0.0.1:4141/api/runs \
  -H 'Content-Type: application/json' \
  -d '{"suiteId":"suite-starter","modelIds":["demo-precise","demo-quick"],"budgetUsd":null}'
```

有管理 token 时加 Authorization Bearer。详见需求规格 API 清单。HTML 默认仅指标；完整 JSON 主动导出后包含全部提示和输出，但去掉 baseUrl 与密钥环境变量名。

## 安全边界

默认回环、Host 白名单、同 Origin、跨站拒绝、管理 token 恒定时间比较、CSP、响应体大小和超时限制。自定义端点允许 LAN，适合可信单用户，不应直接开放为匿名多租户服务。当前 DNS 检查无法完整防御 DNS rebinding。供应商 HTTP 错误正文不入库，防止凭证意外泄漏；用户模型输出本身仍可能包含隐私，需要分享前检查。
