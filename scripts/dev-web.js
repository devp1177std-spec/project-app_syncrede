const path = require('path');
const { spawn } = require('child_process');
const {
  DEFAULT_PORT,
  REPO_ROOT,
  WEB_DIR,
  getPortListener,
  isProjectNextProcess,
  isServerResponding,
  isReadyOutput,
  isCompilationErrorOutput,
  isChunkLoadErrorOutput,
  messages,
} = require('./next-dev-utils');

function parseArgs(argv) {
  let port = Number.parseInt(process.env.PORT || '', 10) || DEFAULT_PORT;
  let recovery = false;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--recovery') {
      recovery = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        port = parsed;
      }
      i += 1;
    }
  }

  return { port, recovery, dryRun };
}

function attachLineWatcher(stream, targetStream, onLine) {
  let buffer = '';
  stream.on('data', (chunk) => {
    targetStream.write(chunk);
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      onLine(line);
    }
  });
  stream.on('end', () => {
    if (buffer) {
      onLine(buffer);
      buffer = '';
    }
  });
}

async function main() {
  const { port, recovery, dryRun } = parseArgs(process.argv.slice(2));
  const listener = await getPortListener(port);

  if (listener.listening) {
    console.error(messages.portOccupied(port));
    if (listener.process && isProjectNextProcess(listener.process, REPO_ROOT)) {
      console.error(messages.anotherInstanceRunning(port, listener.pid));
    } else {
      console.error(
        messages.unrelatedProcess(
          port,
          listener.pid,
          listener.process ? listener.process.name : 'unknown'
        )
      );
    }
    process.exit(1);
  }

  let nextBin;
  try {
    nextBin = require.resolve('next/dist/bin/next', { paths: [WEB_DIR, REPO_ROOT] });
  } catch (err) {
    console.error(
      messages.cleanRestartFailed('Could not locate Next.js CLI binary.', [err.message])
    );
    process.exit(1);
  }

  const nextArgs = ['dev'];
  if (port !== DEFAULT_PORT) {
    nextArgs.push('-p', String(port));
  }

  if (dryRun) {
    console.log(
      `[DRY-RUN] Port ${port} is free. Would spawn: ${process.execPath} ${path.relative(
        REPO_ROOT,
        nextBin
      )} ${nextArgs.join(' ')} (cwd: ${path.relative(REPO_ROOT, WEB_DIR)})`
    );
    process.exit(0);
  }

  const child = spawn(process.execPath, [nextBin, ...nextArgs], {
    cwd: WEB_DIR,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR || '1' },
  });

  let readyAnnounced = false;
  let lastCompileNoticeAt = 0;
  let lastChunkNoticeAt = 0;
  let compileTimer = null;
  let chunkTimer = null;
  let shuttingDown = false;

  const scheduleCompileNotice = () => {
    if (Date.now() - lastCompileNoticeAt < 4000) return;
    if (compileTimer) clearTimeout(compileTimer);
    compileTimer = setTimeout(() => {
      lastCompileNoticeAt = Date.now();
      console.error(messages.compilationFailed());
      compileTimer = null;
    }, 350);
  };

  const scheduleChunkNotice = (line) => {
    if (Date.now() - lastChunkNoticeAt < 8000) return;
    if (chunkTimer) clearTimeout(chunkTimer);
    chunkTimer = setTimeout(async () => {
      lastChunkNoticeAt = Date.now();
      const serverStatus = await isServerResponding(port);
      console.error(
        messages.chunkLoadErrorDetected({
          port,
          serverStatus,
          diagnostics: [
            `Matched output: ${line.trim()}`,
            `Node.js: ${process.version}`,
            `App directory: ${WEB_DIR}`,
          ],
        })
      );
      chunkTimer = null;
    }, 300);
  };

  const handleLine = (line) => {
    if (!readyAnnounced && isReadyOutput(line)) {
      readyAnnounced = true;
      console.log(
        recovery ? messages.serverRecovered(port) : messages.serverStarted(port)
      );
      return;
    }

    if (isChunkLoadErrorOutput(line)) {
      scheduleChunkNotice(line);
      return;
    }

    if (isCompilationErrorOutput(line)) {
      scheduleCompileNotice();
    }
  };

  attachLineWatcher(child.stdout, process.stdout, handleLine);
  attachLineWatcher(child.stderr, process.stderr, handleLine);

  const forwardSignal = (signal) => {
    shuttingDown = true;
    if (!child.killed) {
      child.kill(signal);
    }
  };

  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('error', (err) => {
    console.error(
      messages.cleanRestartFailed(`Failed to start Next.js development server: ${err.message}`)
    );
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    if (compileTimer) clearTimeout(compileTimer);
    if (chunkTimer) clearTimeout(chunkTimer);

    if (recovery && !readyAnnounced && !shuttingDown) {
      console.error(
        messages.cleanRestartFailed(
          `Next.js exited before becoming ready (exit code: ${code ?? 'null'}, signal: ${signal ?? 'none'}).`
        )
      );
    }

    if (typeof code === 'number') {
      process.exit(code);
    }
    process.exit(shuttingDown ? 0 : 1);
  });
}

main().catch((err) => {
  console.error(messages.cleanRestartFailed(err.message));
  process.exit(1);
});
