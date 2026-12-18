# Codex Studio

This local edition adapts [AI Agent Studio](https://github.com/weiplwei/ai-agent-studio) to Codex. The [Chinese guide](README.md) covers the workspace, roles and controls.

On Windows, run `npm run studio:install` to install the user-level `$codex-studio` skill and a marked section in your Codex user instructions. Interactive desktop tasks use the skill to start the local server and open a right-side preview through `open_in_codex`. This requires the main agent to follow the instructions and have the panel tool available. A hidden thread may queue the preview. The managed server exits with the desktop app. Standalone servers retain their own lifetime. Run `npm run studio:uninstall` to remove the integration, or `npm run test:desktop` to check the lifecycle using a temporary process.

For standalone mode, run `scripts\start.bat` to install missing dependencies, build and open [the studio](http://127.0.0.1:4319/). Use `scripts\stop.bat` to stop the managed process. For a foreground server, use Node.js 20.11 or newer and run `npm ci`, `npm run build`, then `npm start`.

The studio reads recent rollout files from `$CODEX_HOME/sessions` or `~/.codex/sessions`. Set `STUDIO_CODEX_SESSIONS_DIR` to override the directory. It displays roles, tool activity, models and token accounting when recorded. Task drafts stay local. Start or cancel work and handle permission requests in Codex. Demo and live events are separate. Clothing and scene preferences are shared.

The character artwork carries the original [CrossPet attribution and non-commercial share-alike terms](THIRD_PARTY_NOTICES.md). The [scene notes](docs/SCENE.md) describe the separate background art.
