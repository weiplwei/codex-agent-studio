# Codex 工作室 · 星愿浮岛

在 Codex 桌面端右侧查看主线程与子 Agent 的工作状态。场景与换装均在本地运行，不会为了显示状态调用模型。

星愿浮岛源自 [AI Agent Studio 反重力版](https://github.com/weiplwei/ai-agent-studio)，可以独立安装和更新，无需安装反重力或它的插件。 · [English](README.en.md)

![星愿浮岛主楼](packages/web/public/scenes/starhouse.png)

| 天台花园 | B1 潮玩会所 | B2 星梦宿舍 |
| --- | --- | --- |
| ![天台夜景](packages/web/public/scenes/roof-night.png) | ![会所夜景](packages/web/public/scenes/club-night.png) | ![宿舍夜景](packages/web/public/scenes/dorm-night.png) |

## Windows 快速安装

准备好 Codex 桌面端、[Node.js](https://nodejs.org/) 20.11 或更高版本和 npm，确保 PowerShell 可以运行本机脚本。

1. [下载星愿浮岛 ZIP](https://github.com/weiplwei/codex-agent-studio/archive/refs/heads/main.zip)，解压到准备长期存放的目录。
2. 在含有 `package.json` 的目录打开 PowerShell，运行 `npm run studio:install`。首次安装会下载依赖并构建工作室。
3. 在 Codex 新对话中开始任务，工作室会在右侧打开。

也可以用 Git 完成下载安装。

```powershell
git clone https://github.com/weiplwei/codex-agent-studio.git
cd codex-agent-studio
npm run studio:install
```

## 在 Codex 右侧自动打开

Windows 桌面版的自动打开指令只适用于交互式主对话首轮。若页面已打开，就跳过。否则主 Agent 直接运行本地启动器，检查服务、首页、脚本和样式，成功后通过 `open_in_codex` 打开右侧预览。所有本地项目共用一个工作室，子 Agent 和无人值守任务不会另开面板。

- 自动打开不加载工作室技能，但全局指令和首轮工具调用仍占用上下文。是否执行取决于主 Agent 和桌面端提供的工具。后台对话的打开请求可能排队。关闭后需要重新打开、启动失败或旧对话没有加载新指令时，可输入 `$codex-studio` 手动恢复。
- 彻底退出 Codex 时，自动启动的服务会一起停止。关闭标签或结束一轮任务不会影响其他对话。若已有手动启动的独立服务，启动器会复用它，仍由原启动者停止。
- 安装器写入 `~/.agents/skills/codex-studio/SKILL.md`，在 Codex 用户指令文件中追加带标记的一小段，并在修改前保留同目录备份。不会更改 hooks、审批设置或反重力插件。移动本仓库后重新执行安装命令。执行 `npm run studio:uninstall` 移除自动启动指令和 Skill，保留工作室数据。可用 `npm run test:desktop` 在临时端口测试宿主退出和重启。

## 手动独立启动

Windows 双击根目录的 **启动工作室.bat**。首次启动会检查 Node.js 20.11 以上版本和 npm，缺少依赖时按锁文件安装并构建。浏览器入口为 [127.0.0.1:4319](http://127.0.0.1:4319/)。关闭浏览器后监听仍在后台运行，双击 **停止工作室.bat** 结束由启动器管理的服务。

```powershell
.\scripts\start.ps1 -NoBrowser
.\scripts\stop.ps1
```

自定义端口时为两个命令传同一个 `-Port`。也可以运行 `npm ci`、`npm run build`、`npm start` 前台启动，按 Ctrl+C 结束。修改代码后需要重新构建并重启服务。

## 在楼里逛逛

- **实况** 默认显示全部项目。左上角选择工作区，点击角色看真实模型、分工、用量、工具状态和上下级关系。灰白名牌表示待命，绿色表示绑定中的实况员工，演示采用橙色。一个员工只绑定一个线程，超出岗位数的并发线程使用额外角色。
- **楼层** 可定位到 1F、2F 或 3F。拖动平移、滚轮或右下角按钮缩放，底栏右端按钮居中。右上角的场景设置可切换昼夜、天气、动效、声音和原版等距视角。
- **自动降低刷新频率** 工作室连续 5 秒没有操作时，场景动效按约 15 帧/秒播放。移动鼠标、点击、滚动或按键会立即恢复正常刷新。页面隐藏时暂停动画，任务状态仍继续同步。
- **空闲时光** 在天台赏花看星星，去 B1 打乒乓球、打台球、电竞对战或健身，在 B2 午睡、换装或查看收藏柜。点击「一起来玩」召集空闲员工，拖到房间或楼层按钮可指定停留五分钟。接到任务会立即归队。
- **抓摸鱼** 点击空闲角色，选择摸头、跳舞、敲打鞭策、上司督促或延长休息。互动只影响场景和当前浏览器的休闲纪念章。可在用户图片目录的 `AI Agent` 文件夹放置自己的动图，也可用 `STUDIO_STICKER_DIR` 指定目录。[命名示例](docs/SCENE.md) 里列出了匹配方式。没有动图时会用立绘演出。
- **员工与换装** 打开衣橱。选择员工后点击服装缩略图立即应用，也可以跨角色选择立绘。衣橱与员工档案在切换场景和重启后保留。两种模式共用装扮偏好，演示事件不进入真实记录。
- **项目监控** 展示近期会话、活动时间线和项目。选定工作区后可在 Git 页签按需查看工作树。**任务板** 可以保存本地任务并复制提示词。请回到 Codex 发起任务、审批或中止运行。
- **演示** 在独立的模拟工作室中预览分工和状态。点击「实况」回到本机数据。GPT 空闲时也会休息，点击总指挥桌上的去向牌可以找到 GPT。主线程接到任务后，GPT 自动返回总指挥室。

## 员工分工

| 楼层 | 员工 | 对应岗位 |
| --- | --- | --- |
| 3F | GPT、Gemini、Grok | 主线程总指挥、架构、检索研究 |
| 2F | 豆包、Claude、DeepSeek、Kimi | 创意设计、软件开发、后端与算法、文档 |
| 1F | 千问、GLM、MiniMax | 测试、审查、构建部署 |

角色是员工形象。主线程由 GPT 代表，子线程按 `agent_role` 及任务路径中的岗位关键词匹配。例如 `architect` 对应 Gemini，`explorer` 对应 Grok，`tester` 对应千问，`reviewer` 对应 GLM。模型与推理档位以实际日志为准，工作室不修改 Codex 的选模和分派。

## 数据范围

- 仅在本机回环地址提供服务。默认从 `CODEX_HOME/sessions`（未设置时为 `~/.codex/sessions`）只读增量获取最近 40 份 rollout 日志，按文件修改时间筛选。通常每 1.5 秒检查一次，旧日期文件夹里的续聊最长约 15 秒重新发现。可用 `STUDIO_CODEX_SESSIONS_DIR` 指定其他会话目录。
- 本地日志格式会随客户端变化。工作室根据明确的轮次、角色、工具与累计用量字段显示状态。超过 180 秒没有可识别更新的运行记录标为状态未知并释放员工，长工具返回后可恢复。监控显示每条线程最近一轮的状态和该线程累计用量，不代表账号账单。未上报的信息保留未知。
- 不把聊天正文、私有推理、命令正文或输出转发到浏览器。项目路径、线程标识、角色、模型和用量可在本机查看。任务板中主动输入的内容、员工偏好、项目和服务启动后的活动记录存入 `data/codex/`。Git 页签与本地导出可能包含文件名、代码和路径，分享前请检查。
- 不用安装原项目的反重力插件，不占用原版 4318 端口。手动独立启动不会写入 Codex 配置。

## 开发与授权

```powershell
npm ci
npm run build
npm run typecheck
npm test
```

原项目代码许可见 [LICENSE](LICENSE)。[CrossPet 原始立绘、换装及署名](THIRD_PARTY_NOTICES.md) 采用 CC BY-NC-SA 4.0，仅限非商业使用。另见[昼夜场景与美术记录](docs/SCENE.md)。
