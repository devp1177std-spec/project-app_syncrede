const fs = require('fs');
const path = require('path');
const net = require('net');
const http = require('http');
const { execFileSync } = require('child_process');

const DEFAULT_PORT = 3000;
const REPO_ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(REPO_ROOT, 'apps', 'web');
const NEXT_DIR = path.join(WEB_DIR, '.next');

function stripAnsi(input) {
  return String(input || '').replace(/\u001b\[[0-9;]*m/g, '');
}

function normalizePathForCompare(value) {
  return String(value || '')
    .replace(/\\/g, '/')
    .toLowerCase();
}

function checkPort(port, host = '127.0.0.1', timeout = 1000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (result) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(result);
      }
    };

    socket.setTimeout(timeout);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false));
    socket.on('error', () => finish(false));
    socket.connect(port, host);
  });
}

async function isPortListening(port = DEFAULT_PORT, host = 'localhost', timeout = 1000) {
  if (await checkPort(port, '127.0.0.1', timeout)) return true;
  if (await checkPort(port, '::1', timeout)) return true;
  if (host && host !== '127.0.0.1' && host !== '::1') {
    if (await checkPort(port, host, timeout)) return true;
  }
  return false;
}

function isServerResponding(port = DEFAULT_PORT, timeout = 2500) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: '/',
        timeout,
      },
      (res) => {
        res.resume();
        resolve({
          responding: true,
          statusCode: res.statusCode || null,
          error: null,
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({
        responding: false,
        statusCode: null,
        error: `Request to http://localhost:${port}/ timed out after ${timeout}ms`,
      });
    });

    req.on('error', (err) => {
      resolve({
        responding: false,
        statusCode: null,
        error: err.message,
      });
    });
  });
}

function runPowerShell(command) {
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', command],
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();
}

function getListenerPidWindows(port) {
  const safePort = Number(port);
  if (!Number.isInteger(safePort) || safePort <= 0 || safePort > 65535) {
    return null;
  }

  try {
    const output = runPowerShell(
      `$c = Get-NetTCPConnection -LocalPort ${safePort} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess; if ($c) { Write-Output $c }`
    );
    const pid = Number.parseInt(output, 10);
    if (Number.isInteger(pid) && pid > 0) return pid;
  } catch {
    // Fall through to netstat fallback
  }

  try {
    const output = execFileSync('netstat', ['-ano', '-p', 'tcp'], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines = output.split(/\r?\n/);
    for (const line of lines) {
      if (!line.includes('LISTENING')) continue;
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5) continue;
      const localAddress = parts[1];
      const pid = Number.parseInt(parts[4], 10);
      if (localAddress.endsWith(`:${safePort}`) && Number.isInteger(pid) && pid > 0) {
        return pid;
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

function getListenerPidPosix(port) {
  const safePort = Number(port);
  if (!Number.isInteger(safePort) || safePort <= 0 || safePort > 65535) {
    return null;
  }

  try {
    const output = execFileSync(
      'lsof',
      ['-nP', `-iTCP:${safePort}`, '-sTCP:LISTEN', '-t'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    ).trim();
    const firstLine = output.split(/\r?\n/)[0];
    const pid = Number.parseInt(firstLine, 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function getProcessInfo(pid) {
  const safePid = Number(pid);
  if (!Number.isInteger(safePid) || safePid <= 0) return null;

  if (process.platform === 'win32') {
    try {
      const output = runPowerShell(
        `Get-CimInstance Win32_Process -Filter "ProcessId = ${safePid}" | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress`
      );
      if (!output) return null;
      const parsed = JSON.parse(output);
      return {
        pid: parsed.ProcessId || safePid,
        parentPid: parsed.ParentProcessId || null,
        name: parsed.Name || 'unknown',
        commandLine: parsed.CommandLine || '',
      };
    } catch {
      return null;
    }
  }

  try {
    const output = execFileSync(
      'ps',
      ['-o', 'pid=,ppid=,comm=,args=', '-p', String(safePid)],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    ).trim();
    if (!output) return null;
    const match = output.match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!match) return null;
    return {
      pid: Number.parseInt(match[1], 10),
      parentPid: Number.parseInt(match[2], 10),
      name: match[3],
      commandLine: match[4],
    };
  } catch {
    return null;
  }
}

async function getPortListener(port = DEFAULT_PORT) {
  const listening = await isPortListening(port);
  const pid =
    process.platform === 'win32'
      ? getListenerPidWindows(port)
      : getListenerPidPosix(port);

  if (!listening && !pid) {
    return { listening: false, pid: null, process: null };
  }

  const procInfo = pid ? getProcessInfo(pid) : null;
  return {
    listening: true,
    pid,
    process: procInfo,
  };
}

function isNextCommandLine(commandLine, repoRoot = REPO_ROOT) {
  const cmd = normalizePathForCompare(commandLine);
  const root = normalizePathForCompare(repoRoot);
  if (!cmd || !root) return false;
  if (!cmd.includes(root)) return false;

  return (
    cmd.includes('/next/dist/server/lib/start-server.js') ||
    cmd.includes('/next/dist/bin/next') ||
    cmd.includes('scripts/dev-web.js')
  );
}

function isProjectNextProcess(procInfo, repoRoot = REPO_ROOT) {
  if (!procInfo) return false;
  if (isNextCommandLine(procInfo.commandLine, repoRoot)) return true;

  if (procInfo.parentPid) {
    const parent = getProcessInfo(procInfo.parentPid);
    if (parent && isNextCommandLine(parent.commandLine, repoRoot)) {
      return true;
    }
  }

  return false;
}

async function waitForPortRelease(port = DEFAULT_PORT, timeoutMs = 10000, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const stillListening = await isPortListening(port, 'localhost', 400);
    if (!stillListening) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return !(await isPortListening(port, 'localhost', 400));
}

async function stopProjectNextProcess(listener, options = {}) {
  const port = options.port || DEFAULT_PORT;
  const repoRoot = options.repoRoot || REPO_ROOT;

  if (!listener || !listener.pid || !listener.process) {
    return { stopped: false, reason: 'Could not verify process ownership for the listener.' };
  }

  if (!isProjectNextProcess(listener.process, repoRoot)) {
    return {
      stopped: false,
      reason: `PID ${listener.pid} (${listener.process.name}) does not belong to this project's Next.js server.`,
    };
  }

  let targetPid = listener.pid;
  if (listener.process.parentPid) {
    const parent = getProcessInfo(listener.process.parentPid);
    if (parent && isNextCommandLine(parent.commandLine, repoRoot)) {
      targetPid = parent.pid;
    }
  }

  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(targetPid), '/T', '/F'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } else {
      process.kill(targetPid, 'SIGTERM');
    }
  } catch (err) {
    // Fallback to listener.pid directly if parent already exited
    if (targetPid !== listener.pid) {
      try {
        if (process.platform === 'win32') {
          execFileSync('taskkill', ['/PID', String(listener.pid), '/T', '/F'], {
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          });
        } else {
          process.kill(listener.pid, 'SIGTERM');
        }
      } catch (innerErr) {
        return { stopped: false, reason: innerErr.message };
      }
    } else {
      return { stopped: false, reason: err.message };
    }
  }

  const released = await waitForPortRelease(port, options.timeoutMs || 10000);
  if (!released) {
    return {
      stopped: false,
      reason: `Port ${port} is still occupied after stopping PID ${targetPid}.`,
    };
  }

  return { stopped: true, targetPid };
}

function removeNextCache(nextDir = NEXT_DIR, options = {}) {
  const resolved = path.resolve(nextDir);
  const expectedResolved = path.resolve(NEXT_DIR);

  if (!options.allowCustomDir && resolved !== expectedResolved) {
    throw new Error(
      `Refusing to remove unexpected directory "${resolved}". Expected "${expectedResolved}".`
    );
  }

  const existed = fs.existsSync(resolved);
  if (!existed) {
    return { removed: false, existed: false, path: resolved };
  }

  if (options.dryRun) {
    return { removed: false, existed: true, path: resolved, dryRun: true };
  }

  fs.rmSync(resolved, { recursive: true, force: true });
  return { removed: true, existed: true, path: resolved };
}

function isReadyOutput(line) {
  return /\bReady in\b/i.test(stripAnsi(line));
}

function isCompilationErrorOutput(line) {
  const clean = stripAnsi(line);
  return (
    /\bFailed to compile\b/i.test(clean) ||
    /\bModule not found\b/i.test(clean) ||
    /\bSyntaxError:/i.test(clean) ||
    /\bType error:/i.test(clean)
  );
}

function isChunkLoadErrorOutput(line) {
  const clean = stripAnsi(line);
  return (
    /\bChunkLoadError\b/i.test(clean) ||
    /\bLoading chunk\s+.+\s+failed\b/i.test(clean)
  );
}

function formatMessage({ level, title, what, why, actions = [], diagnostics = [] }) {
  const lines = ['', `[${level}] ${title}`, `What happened: ${what}`];
  if (why) {
    lines.push(`Why this may have happened: ${why}`);
  }
  if (actions.length > 0) {
    lines.push('Recommended action:');
    actions.forEach((step, idx) => {
      lines.push(`  ${idx + 1}. ${step}`);
    });
  }
  if (diagnostics.length > 0) {
    lines.push('Diagnostics:');
    diagnostics.forEach((item) => {
      lines.push(`  - ${item}`);
    });
  }
  lines.push('');
  return lines.join('\n');
}

const messages = {
  serverStarted(port = DEFAULT_PORT) {
    return formatMessage({
      level: 'READY',
      title: 'Development server started successfully',
      what: `Next.js (@social/web) is ready at http://localhost:${port}.`,
      actions: [
        `Open http://localhost:${port} in your browser.`,
        'Keep this terminal running while developing; avoid starting a second dev server.',
      ],
    });
  },

  serverRecovered(port = DEFAULT_PORT) {
    return formatMessage({
      level: 'RECOVERED',
      title: 'Server successfully recovered',
      what: `Next.js (@social/web) completed a clean restart and is ready at http://localhost:${port}.`,
      why: 'The previous server was stopped cleanly, apps/web/.next was rebuilt fresh, and the server restarted.',
      actions: [
        `Perform a hard refresh in your browser (Ctrl + Shift + R) on http://localhost:${port}.`,
        'If a ChunkLoadError persists after this clean restart, inspect the terminal diagnostics instead of repeatedly clearing the cache.',
      ],
    });
  },

  portOccupied(port = DEFAULT_PORT) {
    return formatMessage({
      level: 'WARNING',
      title: `Port ${port} already occupied`,
      what: `Cannot start a new Next.js development server because port ${port} is already in use.`,
      why: 'Another server process is currently bound to this port.',
      actions: [
        'Verify which process owns the port before taking action (details below).',
      ],
    });
  },

  anotherInstanceRunning(port = DEFAULT_PORT, pid = null) {
    return formatMessage({
      level: 'BLOCKED',
      title: 'Another instance of this project is running',
      what: `This project's Next.js server is already running on port ${port}${pid ? ` (PID ${pid})` : ''}.`,
      why: 'Starting a second instance against the same apps/web/.next directory causes ChunkLoadError and corrupts dev chunks.',
      actions: [
        `Use the existing server at http://localhost:${port} instead of starting another one.`,
        'If you need a fresh restart with a clean cache, run: npm run dev:clean',
        'No existing process was stopped and apps/web/.next was NOT modified.',
      ],
    });
  },

  unrelatedProcess(port = DEFAULT_PORT, pid = null, name = 'unknown') {
    return formatMessage({
      level: 'ERROR',
      title: 'Port is occupied by an unrelated process',
      what: `Port ${port} is held by ${name}${pid ? ` (PID ${pid})` : ''}, which was not verified as this project's Next.js server.`,
      why: 'Another local application or service is using port 3000.',
      actions: [
        'This script will NOT automatically terminate unrelated processes.',
        `Stop the unrelated process manually or free port ${port}, then retry.`,
        'If you prefer to keep that process running, start Next.js on a different port (e.g., PORT=3001).',
      ],
    });
  },

  compilationFailed() {
    return formatMessage({
      level: 'ERROR',
      title: 'Next.js compilation failed',
      what: 'Next.js reported a compilation error while building a module or route (original error output is preserved above).',
      why: 'Usually caused by a syntax error, missing import, type error, or invalid configuration in source code.',
      actions: [
        'Fix the error shown in the original Next.js output above.',
        'Do NOT delete apps/web/.next for normal compilation or code errors.',
        'Only run `npm run dev:clean` if the error mentions corrupted chunks or persists after fixing your code.',
      ],
    });
  },

  chunkLoadErrorDetected({ port = DEFAULT_PORT, serverStatus = null, diagnostics = [] } = {}) {
    const diagList = [...diagnostics];
    if (serverStatus) {
      diagList.unshift(
        serverStatus.responding
          ? `Server http://localhost:${port} responded (HTTP ${serverStatus.statusCode}).`
          : `Server http://localhost:${port} did NOT respond (${serverStatus.error}).`
      );
    }
    return formatMessage({
      level: 'ERROR',
      title: 'ChunkLoadError detected',
      what: 'A Next.js chunk failed to load (for example: Loading chunk app/layout failed).',
      why: 'Commonly caused by a stale browser tab referencing old chunks, an interrupted compile, two dev servers sharing .next, or .next being deleted while the server was running.',
      actions: [
        `Check whether the development server is responding at http://localhost:${port}.`,
        'Check the terminal output above for any Next.js compilation errors and fix them first.',
        'Check for stale browser chunks (old tabs or cached scripts from a previous build).',
        'Perform a hard refresh in the browser: Ctrl + Shift + R.',
        'If the problem persists, stop the server and run a clean restart: npm run dev:clean',
        'If it still fails after `npm run dev:clean`, capture the diagnostic details below instead of repeatedly clearing the cache.',
      ],
      diagnostics: diagList,
    });
  },

  cleanRestartRecommended() {
    return formatMessage({
      level: 'INFO',
      title: 'Clean restart recommended',
      what: 'If chunk or layout timeouts persist after refreshing the browser, apps/web/.next may be stale or inconsistent.',
      why: 'Interrupted builds or multiple dev server instances can leave mismatched chunk manifests.',
      actions: [
        'Run `npm run dev:clean` from the repository root (or `@social/web` workspace).',
        'Never delete apps/web/.next manually while `next dev` is still running.',
      ],
    });
  },

  cacheCleanupStarted(nextDir = NEXT_DIR) {
    return formatMessage({
      level: 'INFO',
      title: 'Cache cleanup started',
      what: `Preparing to remove Next.js build cache at ${nextDir}.`,
      why: 'An intentional clean restart was requested via `npm run dev:clean` after verifying the server is stopped.',
    });
  },

  cacheCleanupCompleted(nextDir = NEXT_DIR, existed = true) {
    return formatMessage({
      level: 'OK',
      title: 'Cache cleanup completed',
      what: existed
        ? `Removed ${nextDir} cleanly.`
        : `No existing cache found at ${nextDir}; skipped deletion safely.`,
      actions: ['Proceeding to restart the Next.js development server.'],
    });
  },

  cleanRestartFailed(reason, diagnostics = []) {
    return formatMessage({
      level: 'ERROR',
      title: 'Clean restart failed',
      what: reason || 'Could not complete the clean restart workflow.',
      why: 'The existing server could not be safely stopped, port 3000 is held by an unrelated process, or Next.js failed to start.',
      actions: [
        'Review the diagnostics below.',
        'Confirm port 3000 is not held by an unrelated process.',
        'Verify your Node.js version, .env files, and any terminal compilation errors before retrying.',
      ],
      diagnostics,
    });
  },
};

module.exports = {
  DEFAULT_PORT,
  REPO_ROOT,
  WEB_DIR,
  NEXT_DIR,
  stripAnsi,
  checkPort,
  isPortListening,
  isServerResponding,
  getProcessInfo,
  getPortListener,
  isNextCommandLine,
  isProjectNextProcess,
  waitForPortRelease,
  stopProjectNextProcess,
  removeNextCache,
  isReadyOutput,
  isCompilationErrorOutput,
  isChunkLoadErrorOutput,
  formatMessage,
  messages,
};
