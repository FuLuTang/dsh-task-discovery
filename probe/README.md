# dsh-task-discovery-probe（阶段 0 探针）

只在本机临时安装的宿主侧小插件，用来实测 `docs/PLAN.md` 第 13 节的 10 个 API 不确定点。纯 JS、不构建、没有前端半。测完请卸载。

## 安装后发生什么

- apply 时**不跑任何探针**，只写 `/tmp/td-probe/ready.json`：时间、applyId、DSH 版本、包目录、已有/缺失的宿主服务、Config 是否成功导出。
- 之后每 2 秒检查 `/tmp/td-probe/request.json`；存在就读入、删除、按顺序执行。正在跑时不会读新请求（文件留着，跑完再处理）。

## 触发

```bash
mkdir -p /tmp/td-probe
cat > /tmp/td-probe/request.json <<'EOF'
{ "probes": "all", "model": { "provider": "deepseek", "model": "deepseek-chat" } }
EOF
```

- `probes`：`"all"` 或名字数组，如 `["side-session", "approval-quiet"]`。**`"all"` 不含 `config-volatile`**（它会通过 `configEditor` 写入 profile 的 `cordis.patch.yml` 中本行的覆盖），要测必须显式点名。
- `model`：可选，`{provider, model, reasoningEffort?}`；不给则用 `agentDefaultModel.currentSelection()`。只有 `side-session` 会真正调模型（两轮，提示词各一句；若压缩没返回 null 会再多一次摘要调用）。`preset-register` 只把它写进摘要模型配置。
- `timeoutMs`：可选，每个探针的总超时，默认 120000（范围 5000–600000）。

## 读结果

- `/tmp/td-probe/results.json`：`{ [探针名]: { ok, startedAt, finishedAt, steps: [{name, ok, detail}], conclusion, error?, residue?, notes? } }`。每个探针结束立刻原子写入。探针开始时先写一条“运行中…”占位，若一直停在这里说明插件中途被卸载/重启。
- `/tmp/td-probe/log.txt`：过程日志（逐步 ✓/✗）。
- `notes` 是“记录实际值”的条目（同时也以 `记录：…` 的形式出现在 steps 里）。
- `sse-route.hits`：浏览器访问路由后由处理器追加。
- `config-volatile.restartDetected`：若改配置导致插件重启，新 apply 会写上这一项。

## 各探针验证什么

| 探针 | 验证 | 调模型 | 留下的东西 |
|---|---|---|---|
| `side-session` | `ctx.agents.create` + `origin:'side'` 无 parentSession；挂 `minimal` 预设；`setSandboxMode`+`setApprovalPolicy` 设只读+never；followup 一轮取 `turn/end` 与回答；`serviceFor(agent,'compaction').compactNow` 的返回值；`sessionController.list` 里的 origin；dispose → `ctx.agents.resume`（setup 重跑、历史在）再跑一轮 | 2 轮 | 会话日志 |
| `preset-register` | `agentPresets.register({id:'td-probe-minimal', plugins:[tool-fs 只读, tool-web 只 fetch, compaction-basic 带摘要模型]})`；用它建 agent 列工具名；是否出现在 `list()`；注销 | 否 | 空白 side 会话日志 |
| `tool-registry` | `sessionController.create` 主会话 + 对照会话；`AgentToolRegistry`+`agent/created` 挂工具和 `systemPrompt.context`；(a) 主会话有 (b) 对照没有 (c) 用 `ctx.agents.create` 建的普通会话 dispose 后经 `resolveAgent` 冷恢复仍有 | 否 | 3 个空白会话，冷恢复/控制器建的 agent 常驻到宿主重启 |
| `storage-domain` | 从 bundle 动态 import `dsh-storage-domain`/`zod`/`dsh-home-paths`；`defineDomain('td-probe')`（预期因连字符被拒）与 `td_probe`；open/put/update/global/读回/`domain/changed`/close；落盘位置；删自己的文件 | 否 | 无 |
| `config-volatile` | Config 里 `probeNumber`（volatile 数字）、`probeModel`（volatile 对象）；`configEditor.edit` 后同一引用 `.get()` 读到新值、收到 `loader/volatile-update`、插件未重启；最后改回原值 | 否 | profile 补丁里本行的 config 覆盖 |
| `sandbox-spawn` | `sandbox.confine` + `subprocess.spawn`，workspace-write 根为 `/tmp/td-probe/state`：stdin、显式 env、凭据变量剥除、stderr 截断、工作区内外写入（宿主侧核实）、2 秒超时取消；后端 argv0 与 enforcement | 否 | `/tmp/td-probe/state/ok.txt` |
| `model-list` | `sessionController.modelCatalog()` 前 20 项；`llm.isModelInCatalog` 区分真假模型 | 否 | 无 |
| `client-nav` | 读源码结论（前端 `pluginNavigation.openBundle`、`uiWorkspace.openSession`），不执行 | 否 | 无 |
| `sse-route` | `webServer.register` 前缀 `/td-probe`；`/td-probe/ping` JSON、`/td-probe/stream` SSE（3 条）；路由保持到卸载 | 否 | 路由（卸载即消失） |
| `approval-quiet` | 同一 side 会话上对比 `approval.setPolicy` 与 `setApprovalPolicy` 追加的事件 | 否 | 空白 side 会话日志（含 A 做法注入的通知） |

所有探针会话 id 以 `session-tdprobe-` 开头，工作目录 `/tmp/td-probe/ws`。DSH 没有删除会话日志的 API，这些日志会留在 `~/.dsh` 的会话存储里（见各结果的 `residue`）。

## 浏览器手动验证 SSE

先跑 `sse-route`，再在已登录的 DSH 页面同源打开 `http://127.0.0.1:3080/td-probe/ping` 与 `http://127.0.0.1:3080/td-probe/stream`（默认 `auth: 'required'`，未登录会得到 503/401）。

## 卸载后的手动清理

- `rm -rf /tmp/td-probe`
- 若跑过 `config-volatile`：profile `cordis.patch.yml` 中 `dsh-task-discovery-probe` 行的 config 覆盖可删。
