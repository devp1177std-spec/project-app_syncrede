const path = require('path');
const { spawn } = require('child_process');
const {
  DEFAULT_PORT,
  REPO_ROOT,
  NEXT_DIR,
  getPortListener,
  isPortListening,
  isProjectNextProcess,
  stopProjectNextProcess,
  removeNextCache,
  messages,
} = require('./next-dev-utils');

function parseArgs(argv) {
  let port = Number.parseInt(process.env.PORT || '', 10) || DEFAULT_PORT;
  let dryRun = false;
  let skipRestart = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--skip-restart') {
      skipRestart = true;
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        port = parsed;
      }
      i += 1;
    }
  }

  return { port, dryRun, skipRestart };
}

async function main() {
  const { port, dryRun, skipRestart } = parseArgs(process.argv.slice(2));
  const listener = await getPortListener(port);

  if (listener.listening) {
    console.log(messages.portOccupied(port));

    if (!listener.process || !isProjectNextProcess(listener.process, REPO_ROOT)) {
      console.error(
        messages.unrelatedProcess(
          port,
          listener.pid,
          listener.process ? listener.process.name : 'unknown'
        )
      );
      console.error(
        messages.cleanRestartFailed(
          `Aborted clean restart because port ${port} is held by an unrelated or unverified process.`,
          ['apps/web/.next was NOT deleted.', 'No process was terminated.']
        )
      );
      process.exit(1);
    }

    if (dryRun) {
      console.log(
        `[DRY-RUN] Verified project Next.js process on port ${port} (PID ${listener.pid}). Would stop it and wait for port ${port} to be released before clearing ${NEXT_DIR}.`
      );
    } else {
      console.log(
        `[INFO] Stopping verified project Next.js server on port ${port} (PID ${listener.pid})...`
      );
      const stopResult = await stopProjectNextProcess(listener, { port, repoRoot: REPO_ROOT });
      if (!stopResult.stopped) {
        console.error(
          messages.cleanRestartFailed(
            `Could not stop the existing Next.js server: ${stopResult.reason}`,
            ['apps/web/.next was NOT deleted to avoid corrupting a running server.']
          )
        );
        process.exit(1);
      }
      console.log(`[OK] Stopped Next.js process tree (PID ${stopResult.targetPid}); port ${port} is free.`);
    }
  } else {
    console.log(`[INFO] No running server detected on port ${port}.`);
  }

  if (!dryRun) {
    const stillListening = await isPortListening(port, 'localhost', 500);
    if (stillListening) {
      console.error(
        messages.cleanRestartFailed(
          `Port ${port} is still occupied before cache cleanup.`,
          ['apps/web/.next was NOT deleted to keep the running server safe.']
        )
      );
      process.exit(1);
    }
  }

  console.log(messages.cacheCleanupStarted(NEXT_DIR));
  let cleanupResult;
  try {
    cleanupResult = removeNextCache(NEXT_DIR, { dryRun });
  } catch (err) {
    console.error(
      messages.cleanRestartFailed(`Failed to remove Next.js cache: ${err.message}`, [
        `Target path: ${NEXT_DIR}`,
      ])
    );
    process.exit(1);
  }

  if (dryRun) {
    console.log(
      `[DRY-RUN] Cache cleanup simulated for ${cleanupResult.path} (exists: ${cleanupResult.existed}). Nothing was deleted.`
    );
    if (!skipRestart) {
      console.log(
        `[DRY-RUN] Would restart Next.js via scripts/dev-web.js --recovery${
          port !== DEFAULT_PORT ? ` --port ${port}` : ''
        }.`
      );
    }
    process.exit(0);
  }

  console.log(messages.cacheCleanupCompleted(cleanupResult.path, cleanupResult.existed));

  if (skipRestart) {
    process.exit(0);
  }

  const devWebScript = path.join(__dirname, 'dev-web.js');
  const childArgs = [devWebScript, '--recovery'];
  if (port !== DEFAULT_PORT) {
    childArgs.push('--port', String(port));
  }

  const child = spawn(process.execPath, childArgs, {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env: process.env,
  });

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };

  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('error', (err) => {
    console.error(
      messages.cleanRestartFailed(`Failed to launch dev server after cache cleanup: ${err.message}`)
    );
    process.exit(1);
  });

  child.on('exit', (code) => {
    process.exit(typeof code === 'number' ? code : 1);
  });
}

main().catch((err) => {
  console.error(messages.cleanRestartFailed(err.message));
  process.exit(1);
});
