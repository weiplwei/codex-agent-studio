import { bootStudioServer, HostLivenessGuard } from './index.js';

const hostBound = process.argv.includes('--host-bound') || process.env.STUDIO_HOST_BOUND === '1';

bootStudioServer({ hostBound })
  .then(({ serverHandle, config, shutdown }) => {
    console.log(
      `🏡 AI Agent Studio (Codex Edition) listening on http://${serverHandle.host}:${serverHandle.port}${hostBound ? ' [host-bound]' : ''}`,
    );
    console.log(`📂 Codex sessions (read only): ${config.codexSessionsDir}`);

    let shuttingDown = false;
    let guard: HostLivenessGuard | null = null;

    const shutdownOnce = async (reason: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      guard?.stop();
      console.log(`👋 Shutting down AI Agent Studio (${reason})...`);
      const forceTimer = setTimeout(() => process.exit(0), 2000);
      forceTimer.unref?.();
      try {
        await shutdown();
      } finally {
        clearTimeout(forceTimer);
        process.exit(0);
      }
    };

    if (hostBound) {
      const lsAddr = process.env.STUDIO_WATCH_LS_ADDRESS;
      const ppidRaw = process.env.STUDIO_WATCH_PPID;
      const parentPid = ppidRaw ? Number.parseInt(ppidRaw, 10) : undefined;
      guard = new HostLivenessGuard({
        lsAddress: lsAddr,
        parentPid,
        intervalMs: parentPid && !lsAddr ? 1000 : undefined,
        onExit: (reason) => {
          void shutdownOnce(reason);
        },
      });
      guard.start();
    }

    process.on('SIGINT', () => {
      void shutdownOnce('SIGINT');
    });
    process.on('SIGTERM', () => {
      void shutdownOnce('SIGTERM');
    });
  })
  .catch(async (err: NodeJS.ErrnoException) => {
    if (err?.code === 'EADDRINUSE') {
      // Another Studio instance already owns the port; check health and exit cleanly if healthy
      try {
        const port = process.env.STUDIO_PORT || '4319';
        const resp = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (resp.ok && (await resp.json() as { edition?: string }).edition === 'codex') {
          process.exit(0);
        }
      } catch {
        // fall through to error log
      }
    }
    console.error('Failed to start AI Agent Studio server:', err);
    process.exit(1);
  });
