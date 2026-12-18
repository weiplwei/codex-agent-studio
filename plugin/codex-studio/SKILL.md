---
name: codex-studio
description: 在 Windows Codex 桌面端的主对话开始用户任务时启动或复用本机工作室，在当前对话右侧打开实况。也用于用户要求打开或恢复工作室。跳过子 Agent、无人值守任务、纯 CLI、用户要求关闭或不打开的情况。
---

<!-- ai-agent-studio:managed-skill -->
# Codex 工作室

每轮最多执行一次。仅用于有 `open_in_codex` 工具的交互式主对话。不要发送提示词、项目内容或凭据给启动器。

1. 在 PowerShell 运行以下命令，等待退出码 0。启动器会检查进程身份、服务和网页。启动失败就跳过面板，继续用户原任务，不要自行安装依赖、提权、关闭其他进程或切换端口。

   ```powershell
   powershell.exe -NoProfile -File '__STUDIO_START_PS1__' -CodexDesktop
   ```

2. 成功后立即调用 `mcp__codex_app__open_in_codex`，参数如下。省略线程和标签 ID，让当前对话复用同址预览。返回 queued 表示等待当前对话可见，无需重试。不要弹外部浏览器。

   ```json
   {"placement":"right","target":{"type":"browser","url":"http://127.0.0.1:4319/"}}
   ```

3. 继续用户任务。不要在回合结束时停止服务。自动启动的实例会随桌面应用退出。若启动器提示 independently managed，说明已复用手动启动或其他宿主管理的实例，保留原生命周期。若用户正在排查空白页，请用内置浏览器检查同址标签，若停在旧连接错误页则重新加载，确认出现「实时同步」或「轮询同步」再报告。
