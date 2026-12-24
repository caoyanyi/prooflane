# Prooflane

**用自己的测试，证明哪个模型适合自己的应用。**

本地优先的模型评测与对比工作台。支持自定义 OpenAI 兼容 API、Ollama、规则断言、历史记录、费用和延迟统计，以及可分享的静态报告。

[English](README.md) · [需求设计](docs/02-requirements.zh-CN.md) · [后续版本规划](docs/03-roadmap.zh-CN.md)

![评测界面；图中 Demo 数据为模拟结果](docs/preview.png)

## 立即使用

需要 Node.js 24+。

```bash
npm ci
npm run build
npm start
```

打开 `http://127.0.0.1:4141`，选中 Demo 模型和入门测试集，点击 **Run evaluation**。Demo 不调用网络、不消耗额度，输出为明确标记的模拟样本，不能作为模型真实性能宣传。

接入自己的模型：进入 **Models → Add model**，选择 OpenAI compatible 或 Ollama；填写准确模型名和 Base URL。兼容 API 通常包含 `/v1`，Ollama 使用服务根地址（默认 `http://127.0.0.1:11434`）。

密钥：复制 `.env.example` 为 `.env`，设置自己的 API key 并重启服务。模型表单只填写变量名，如 `MY_MODEL_API_KEY`，不填写原始密钥。输入/输出单价需自行按供应商当前价格设置；缺失 token 用量会显示未知。远程评测会将提示词发送到所选端点。

## 当前功能

- 模型连接增删改：协议、模型名、地址、密钥变量名、温度、输出上限、超时及价格。
- JSON 测试集编辑、导入导出；contains、equals、json、json_keys 规则。
- 持久化队列、进度、取消；运行捕获模型和案例快照；历史结果不被后续编辑改变。
- 对比矩阵、逐项输出和错误、规则判定、token、P50/P95 完整响应延迟和已知费用。
- 默认仅指标 HTML；用户主动选择后可导出完整 HTML/JSON。分享前检查隐私。
- 软预算在下一请求前停止；当前请求可能超支。服务重启不重放运行中的计费请求，排队任务可继续。

## 后台运行

当前环境已使用 systemd 时：

```bash
systemctl status prooflane
journalctl -u prooflane -f
systemctl restart prooflane
```

未安装 systemd 服务时，可用 `bash scripts/service.sh start` 脱离 shell 运行；`bash scripts/service.sh stop` 停止。两种启动方式不要同时使用。系统自启安装脚本为 `scripts/install-systemd.sh`，详细权限与路径说明见英文 README。

远程访问可建立 SSH 转发：

```bash
ssh -L 4141:127.0.0.1:4141 user@server
```

然后在自己电脑打开 `http://127.0.0.1:4141`。如果本机端口已占用，可将命令左侧端口改为 4145，再访问本机 4145。

## 项目文档

- [调研与产品战略](docs/01-research-and-strategy.zh-CN.md)：GitHub 样本证据、竞品、用户、差异化、增长验证与风险。
- [MVP 需求与优先级](docs/02-requirements.zh-CN.md)：所有 P0/P1 功能、数据模型、API 和验收。
- [开发及版本路线](docs/03-roadmap.zh-CN.md)：v0.2 回归与 CLI、v0.3 原生协议与任务包、v0.4 团队与持续评测。
- [架构与操作](docs/04-architecture-and-operations.zh-CN.md)：备份恢复、安全边界与常用操作。
- [验证记录](docs/05-validation.zh-CN.md)：自动化测试和实际启动结果。
- [两个月自动 TDD 迭代](docs/06-autonomous-iterations.zh-CN.md)：每天 09:00/16:00 限时开发、每 3 天目标发布、RED/GREEN 门禁、状态和停止命令。

这是 MIT 开源的单用户 MVP；无遥测和自动公开上传，不保证 Star 增长。详细能力边界和 Docker 用法见 [英文 README](README.md)。代码仓库：[caoyanyi/prooflane](https://github.com/caoyanyi/prooflane)。
