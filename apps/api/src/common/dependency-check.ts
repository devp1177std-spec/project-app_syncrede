import * as net from 'net';

export interface ServiceTargetConfig {
  postgresPort: number;
  postgresHost: string;
  redisPort: number;
  redisHost: string;
}

export function checkPort(port: number, host = '127.0.0.1', timeout = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    socket.setTimeout(timeout);

    socket.on('connect', () => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(true);
      }
    });

    socket.on('timeout', () => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(false);
      }
    });

    socket.on('error', () => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(false);
      }
    });

    socket.connect(port, host);
  });
}

export async function isServiceAvailable(port: number, host = 'localhost', timeout = 1500): Promise<boolean> {
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLoopback) {
    const ipv4Ok = await checkPort(port, '127.0.0.1', timeout);
    if (ipv4Ok) return true;
  }
  return checkPort(port, host, timeout);
}

export function getServiceTargets(): ServiceTargetConfig {
  let postgresPort = 5433;
  let postgresHost = 'localhost';
  if (process.env.DATABASE_URL) {
    try {
      const url = new URL(process.env.DATABASE_URL.replace(/^postgresql:/, 'http:'));
      postgresPort = Number(url.port) || 5433;
      postgresHost = url.hostname || 'localhost';
    } catch {
      // fallback to defaults
    }
  }

  let redisPort = 6379;
  let redisHost = 'localhost';
  if (process.env.REDIS_URL) {
    try {
      const url = new URL(process.env.REDIS_URL.replace(/^redis:/, 'http:'));
      redisPort = Number(url.port) || 6379;
      redisHost = url.hostname || 'localhost';
    } catch {
      // fallback to defaults
    }
  }

  return { postgresPort, postgresHost, redisPort, redisHost };
}

export function getStartupGuidance({
  postgresUnavailable,
  redisUnavailable,
}: {
  postgresUnavailable: boolean;
  redisUnavailable: boolean;
}): string {
  if (postgresUnavailable && redisUnavailable) {
    return [
      `\n[ERROR] PostgreSQL and Redis are not running!`,
      `Docker Desktop may not be running or the containers are stopped.`,
      ``,
      `Steps to fix:`,
      `1. Open Docker Desktop.`,
      `2. Wait until Docker Engine is running.`,
      `3. Open a terminal in the project root.`,
      `4. Run: docker compose up -d postgres redis`,
      `5. Verify: docker compose ps`,
      `6. Restart the development server.\n`,
    ].join('\n');
  }

  if (postgresUnavailable) {
    return [
      `\n[ERROR] PostgreSQL is not running!`,
      `Docker Desktop may not be running or the PostgreSQL container is stopped.`,
      ``,
      `Steps to fix:`,
      `1. Open Docker Desktop.`,
      `2. Wait until Docker Engine is running.`,
      `3. Open a terminal in the project root.`,
      `4. Run: docker compose up -d postgres`,
      `5. Verify: docker compose ps`,
      `6. Restart the development server.\n`,
    ].join('\n');
  }

  if (redisUnavailable) {
    return [
      `\n[ERROR] Redis is not running!`,
      `Docker Desktop may not be running or the Redis container is stopped.`,
      ``,
      `Steps to fix:`,
      `1. Open Docker Desktop.`,
      `2. Wait until Docker Engine is running.`,
      `3. Open a terminal in the project root.`,
      `4. Run: docker compose up -d redis`,
      `5. Verify: docker compose ps`,
      `6. Restart the development server.\n`,
    ].join('\n');
  }

  return '';
}

export async function verifyDependencies(serviceName = 'API'): Promise<boolean> {
  const { postgresPort, postgresHost, redisPort, redisHost } = getServiceTargets();
  const isProduction = process.env.NODE_ENV === 'production';
  const maxAttempts = isProduction ? 10 : 1;
  const retryDelayMs = 2000;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const [postgresOk, redisOk] = await Promise.all([
      isServiceAvailable(postgresPort, postgresHost),
      isServiceAvailable(redisPort, redisHost),
    ]);

    if (postgresOk && redisOk) {
      return true;
    }

    if (attempt < maxAttempts) {
      console.warn(
        `[${serviceName}] Waiting for dependencies (attempt ${attempt}/${maxAttempts}): ` +
          `postgres(${postgresHost}:${postgresPort})=${postgresOk ? 'ok' : 'down'}, ` +
          `redis(${redisHost}:${redisPort})=${redisOk ? 'ok' : 'down'}`,
      );
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      continue;
    }

    if (isProduction) {
      console.error(
        `[${serviceName}] Required dependencies unavailable after ${maxAttempts} attempts: ` +
          `postgres(${postgresHost}:${postgresPort})=${postgresOk ? 'ok' : 'down'}, ` +
          `redis(${redisHost}:${redisPort})=${redisOk ? 'ok' : 'down'}. ` +
          `Check DATABASE_URL, REDIS_URL, and container health.`,
      );
    } else {
      const guidance = getStartupGuidance({
        postgresUnavailable: !postgresOk,
        redisUnavailable: !redisOk,
      });
      console.error(guidance);
    }
    return false;
  }

  return false;
}

