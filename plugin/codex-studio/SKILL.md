---
name: codex-studio
description: 仅当用户明确要求打开或恢复 Codex 工作室面板时使用。
---

<!-- ai-agent-studio:managed-skill -->
# Codex 工作室

仅响应用户明确的打开或恢复请求。限 Windows 桌面端有 `open_in_codex` 工具的交互式主对话。不要发送提示词、项目内容或凭据给启动器。

1. 在 PowerShell 运行以下命令，等待退出码 0。启动器会检查进程身份、服务和网页。启动失败就跳过面板，继续用户原任务，不要自行安装依赖、提权、关闭其他进程或切换端口。

   ```powershell
   powershell.exe -NoProfile -File '__STUDIO_START_PS1__' -CodexDesktop
   ```

2. 成功后立即调用 `mcp__codex_app__open_in_codex`，参数如下。省略线程和标签 ID，让当前对话复用同址预览。返回 queued 表示等待当前对话可见，无需重试。不要弹外部浏览器。

   ```json
   {"placement":"right","target":{"type":"browser","url":"http://127.0.0.1:4319/"}}
   ```

3. 继续用户任务。不要在回合结束时停止服务。自动启动的实例会随桌面应用退出。若启动器提示 independently managed，说明已复用手动启动或其他宿主管理的实例，保留原生命周期。若用户正在排查空白页，请用内置浏览器检查同址标签，若停在旧连接错误页则重新加载，确认出现「实时同步」或「轮询同步」再报告。
