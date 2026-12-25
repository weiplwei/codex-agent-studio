# Codex Studio

Codex Studio is a standalone desktop companion based on [AI Agent Studio](https://github.com/weiplwei/ai-agent-studio). It runs without Antigravity or its plugin. The [Chinese guide](README.md) covers the workspace, roles and controls.

On Windows, install Codex Desktop and Node.js 20.11 or later with npm. [Download the ZIP](https://github.com/weiplwei/codex-agent-studio/archive/refs/heads/main.zip) and extract it to a permanent folder, or run `git clone https://github.com/weiplwei/codex-agent-studio.git`. Open PowerShell in the folder containing `package.json`.

Run `npm run studio:install` to build the studio and install or update the marked section in your Codex user instructions. On the first turn of a new interactive desktop conversation, the main agent skips an already open preview or runs the launcher directly and opens the right panel through `open_in_codex`. This depends on the agent following the instructions and the panel tool being available. The instructions and initial tool calls still use context. Automatic startup does not load the skill. Use `$codex-studio` to reopen the preview manually.

A hidden thread may queue the preview. The managed server exits with the desktop app. Standalone servers retain their own lifetime. Run `npm run studio:uninstall` to remove the integration, or `npm run test:desktop` to check the lifecycle using a temporary process.

For standalone mode, run `scripts\start.bat` to install missing dependencies, build and open [the studio](http://127.0.0.1:4319/). Use `scripts\stop.bat` to stop the managed process. For a foreground server, use Node.js 20.11 or newer and run `npm ci`, `npm run build`, then `npm start`.

The studio reads recent rollout files from `$CODEX_HOME/sessions` or `~/.codex/sessions`. Set `STUDIO_CODEX_SESSIONS_DIR` to override the directory. It displays roles, tool activity, models and token accounting when recorded. Task drafts stay local. Start or cancel work and handle permission requests in Codex. Demo and live events are separate. Clothing and scene preferences are shared.

Click the active count at the top to see who's working, or open **项目监控** in the dock to see recent sessions grouped with their subagents. Search by project, employee, role, model or thread ID. **本组活动** shows recent events for the whole group, including members hidden by the search or active filter. The monitor lists up to 50 threads and uses the latest 120 events in the selected workspace. If the live connection drops, the panel polls the local server while it reconnects.

The character artwork carries the original [CrossPet attribution and non-commercial share-alike terms](THIRD_PARTY_NOTICES.md). The [scene notes](docs/SCENE.md) describe the separate background art.
