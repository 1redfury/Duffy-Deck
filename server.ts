import { execFile, spawn } from 'child_process';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import {
  buildLmsPluginArchive,
  buildRadioParadisePluginArchive,
  buildSmartLibraryPluginArchive,
} from './scripts/lmsPluginZip.mjs';

const execFileAsync = promisify(execFile);

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const REQUEST_TIMEOUT_MS = 10000;
const HEAVY_RPC_TIMEOUT_MS = 45000;
const MAX_RPC_TIMEOUT_MS = 60000;
const HEAVY_RPC_VERBS = new Set([
  'albums',
  'titles',
  'artists',
  'genres',
  'playlists',
  'musicfolder',
  'rescan',
  'wipecache',
  'songinfo',
]);

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata',
  '100.100.100.200',
  '0.0.0.0',
  '::',
  '[::]',
]);

function isPrivateLanHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h.endsWith('.local') || h === 'localhost' || h === '127.0.0.1') return true;
  if (h.startsWith('192.168.') || h.startsWith('10.')) return true;
  const match172 = /^172\.(\d{1,3})\./.exec(h);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function validateTargetBaseUrl(rawUrl: unknown): URL {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('Target Daphile host URL is required.');
  }

  let candidate = rawUrl.trim();
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `http://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid Daphile host URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// endpoints are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Provide credentials in the username/password fields rather than the URL.');
  }

  const hostLower = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(hostLower) || hostLower.startsWith('169.254.') || hostLower.startsWith('fe80:')) {
    throw new Error('Target host address is not permitted.');
  }

  return parsed;
}

function formatReachabilityError(error: unknown, base: URL): string {
  const rawMessage = error instanceof Error ? error.message : 'Unable to reach Daphile host.';
  const isNetworkOrTimeout =
    rawMessage.toLowerCase().includes('timeout') ||
    rawMessage.toLowerCase().includes('aborted') ||
    rawMessage.toLowerCase().includes('fetch failed') ||
    rawMessage.toLowerCase().includes('econnrefused') ||
    rawMessage.toLowerCase().includes('ehostunreach');

  if (isNetworkOrTimeout && isPrivateLanHostname(base.hostname)) {
    return `Cannot reach private LAN address ${base.hostname} from this cloud server. Use Local LAN Bridge mode on your computer, expose Daphile via an HTTPS tunnel (Tailscale Funnel / Cloudflare), or run PhileDeck locally on your LAN.`;
  }

  return rawMessage;
}

function buildAuthHeaders(username?: unknown, password?: unknown): Record<string, string> {
  if (typeof username === 'string' && username.length > 0) {
    const pass = typeof password === 'string' ? password : '';
    const encoded = Buffer.from(`${username}:${pass}`, 'utf8').toString('base64');
    return { Authorization: `Basic ${encoded}` };
  }
  return {};
}

async function probeDaphileRpc(
  base: URL,
  username?: unknown,
  password?: unknown,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<{ latencyMs: number; result: Record<string, unknown>; status?: number }> {
  const rpcUrl = new URL('/jsonrpc.js', base);
  const startedAt = Date.now();
  const response = await fetch(rpcUrl.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(username, password),
    },
    body: JSON.stringify({
      id: 1,
      method: 'slim.request',
      params: ['', ['serverstatus', 0, 20]],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const latencyMs = Date.now() - startedAt;
  if (!response.ok) {
    return { latencyMs, result: {}, status: response.status };
  }
  const data = await response.json();
  return { latencyMs, result: (data?.result ?? data) as Record<string, unknown> };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'philedeck-relay' });
  });

  // Export clean source archive (allowlisted source files only, never .env or node_modules)
  app.get('/api/export/source.tar.gz', (_req, res) => {
    const projectRoot = fs.existsSync(path.resolve(__dirname, 'package.json'))
      ? __dirname
      : path.resolve(__dirname, '..');

    const allowlist = [
      'index.html',
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'metadata.json',
      'server.ts',
      '.env.example',
      '.gitignore',
      'capacitor.config.json',
      'PACKAGING.md',
      'public',
      'src',
      'electron',
      'packaging',
      'scripts',
    ].filter((entry) => fs.existsSync(path.join(projectRoot, entry)));

    if (allowlist.length === 0) {
      return res.status(404).json({ ok: false, error: 'Source files not found.' });
    }

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="philedeck-source.tar.gz"');
    res.setHeader('Cache-Control', 'no-store');

    const tarProc = spawn(
      'tar',
      ['--transform=s,^,philedeck/,', '-czf', '-', ...allowlist],
      { cwd: projectRoot }
    );

    tarProc.stdout.pipe(res);
    tarProc.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: 'Archive generation failed.' });
      }
    });
    tarProc.on('close', (code) => {
      if (code !== 0 && !res.writableEnded) {
        res.end();
      }
    });
  });

  // Export installable Daphile / LMS Skin Plugin ZIP archive
  app.get('/api/export/PhileDeck-plugin.zip', async (_req, res) => {
    try {
      const projectRoot = fs.existsSync(path.resolve(__dirname, 'package.json'))
        ? __dirname
        : path.resolve(__dirname, '..');
      const distDir = path.join(projectRoot, 'dist');

      if (
        process.env.NODE_ENV !== 'production' ||
        !fs.existsSync(path.join(distDir, 'index.html')) ||
        !fs.existsSync(path.join(distDir, 'legacy.html'))
      ) {
        const viteBin = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
        if (fs.existsSync(viteBin)) {
          await execFileAsync(process.execPath, [viteBin, 'build'], { cwd: projectRoot });
        } else {
          await execFileAsync('npm', ['run', 'build'], { cwd: projectRoot });
        }
      }

      const { zipBuffer } = buildLmsPluginArchive(projectRoot, distDir);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="PhileDeck-plugin.zip"');
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      return res.send(zipBuffer);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to build Daphile LMS plugin archive.';
      return res.status(500).json({ ok: false, error: message });
    }
  });

  // Export installable Radio Paradise Stream Selector LMS Plugin ZIP archive
  app.get('/api/export/RadioParadiseStreams-plugin.zip', (_req, res) => {
    try {
      const projectRoot = fs.existsSync(path.resolve(__dirname, 'package.json'))
        ? __dirname
        : path.resolve(__dirname, '..');
      const { zipBuffer } = buildRadioParadisePluginArchive(projectRoot);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="RadioParadiseStreams-plugin.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      return res.send(zipBuffer);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to build Radio Paradise LMS plugin archive.';
      return res.status(500).json({ ok: false, error: message });
    }
  });

  // Export installable Smart Library Indexer & Tag Studio LMS Plugin ZIP archive
  app.get('/api/export/SmartLibraryIndexer-plugin.zip', (_req, res) => {
    try {
      const projectRoot = fs.existsSync(path.resolve(__dirname, 'package.json'))
        ? __dirname
        : path.resolve(__dirname, '..');
      const { zipBuffer } = buildSmartLibraryPluginArchive(projectRoot);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="SmartLibraryIndexer-plugin.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      return res.send(zipBuffer);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to build Smart Library Indexer LMS plugin archive.';
      return res.status(500).json({ ok: false, error: message });
    }
  });

  // Test connectivity and discover Daphile / LMS server status & players
  app.post('/api/daphile/test', async (req, res) => {
    let base: URL;
    try {
      const { hostUrl, username, password } = req.body ?? {};
      base = validateTargetBaseUrl(hostUrl);

      // If no port was specified, probe both the base URL (80/443) and LMS port 9000
      const candidates: URL[] = [base];
      if (!base.port && base.protocol === 'http:') {
        const port9000 = new URL(base.toString());
        port9000.port = '9000';
        candidates.push(port9000);
      }

      let lastError: unknown = null;
      let lastStatus: number | undefined;
      let lastLatency: number | undefined;

      for (const candidate of candidates) {
        try {
          const probe = await probeDaphileRpc(
            candidate,
            username,
            password,
            candidates.length > 1 ? 4500 : REQUEST_TIMEOUT_MS
          );
          if (!probe.status) {
            return res.json({
              ok: true,
              latencyMs: probe.latencyMs,
              resolvedUrl: candidate.origin,
              result: probe.result,
            });
          }
          lastStatus = probe.status;
          lastLatency = probe.latencyMs;
        } catch (err) {
          lastError = err;
        }
      }

      if (lastStatus) {
        return res.status(lastStatus).json({
          ok: false,
          error: `Daphile responded with HTTP ${lastStatus}`,
          latencyMs: lastLatency,
        });
      }

      return res.status(502).json({
        ok: false,
        error: formatReachabilityError(lastError, base),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to reach Daphile host.';
      return res.status(400).json({ ok: false, error: message });
    }
  });

  // Forward JSON-RPC slim.request commands to a self-hosted Daphile/LMS server
  app.post('/api/daphile/rpc', async (req, res) => {
    let commandVerb = 'rpc';
    let effectiveTimeoutMs = REQUEST_TIMEOUT_MS;
    try {
      const { hostUrl, username, password, playerId, command, timeoutMs } = req.body ?? {};
      const base = validateTargetBaseUrl(hostUrl);

      if (typeof playerId !== 'string' || !Array.isArray(command) || command.length === 0) {
        return res.status(400).json({ ok: false, error: 'Invalid RPC payload: playerId and command array required.' });
      }

      const sanitizedCommand = command.map((item) => {
        if (typeof item === 'string' || typeof item === 'number') {
          return item;
        }
        throw new Error('Command arguments must be strings or numbers.');
      });

      commandVerb =
        typeof sanitizedCommand[0] === 'string' ? sanitizedCommand[0].toLowerCase() : 'rpc';
      const defaultTimeout = HEAVY_RPC_VERBS.has(commandVerb)
        ? HEAVY_RPC_TIMEOUT_MS
        : REQUEST_TIMEOUT_MS;
      const requestedTimeout =
        typeof timeoutMs === 'number' && Number.isFinite(timeoutMs)
          ? Math.min(Math.max(Math.round(timeoutMs), 3000), MAX_RPC_TIMEOUT_MS)
          : defaultTimeout;
      effectiveTimeoutMs = Math.max(defaultTimeout, requestedTimeout);

      const rpcUrl = new URL('/jsonrpc.js', base);
      const response = await fetch(rpcUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(username, password),
        },
        body: JSON.stringify({
          id: 1,
          method: 'slim.request',
          params: [playerId, sanitizedCommand],
        }),
        signal: AbortSignal.timeout(effectiveTimeoutMs),
      });

      if (!response.ok) {
        return res.status(response.status).json({
          ok: false,
          error: `Daphile JSON-RPC returned HTTP ${response.status}`,
        });
      }

      const data = await response.json();
      if (data?.error) {
        return res.status(502).json({ ok: false, error: data.error.message || 'LMS RPC error' });
      }

      return res.json({ ok: true, result: data?.result ?? {} });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'RPC relay request failed.';
      const isTimeout =
        (error instanceof Error && error.name === 'TimeoutError') ||
        rawMessage.toLowerCase().includes('timeout') ||
        rawMessage.toLowerCase().includes('aborted');
      const message = isTimeout
        ? `Timed out after ${Math.round(effectiveTimeoutMs / 1000)}s waiting for Daphile "${commandVerb}" response.`
        : rawMessage;
      return res.status(502).json({ ok: false, error: message });
    }
  });

  // Stream album artwork from Daphile safely without browser CORS or mixed-content blocks
  app.get('/api/daphile/artwork', async (req, res) => {
    try {
      const hostUrl = req.query.hostUrl;
      const artPath = req.query.path;
      const base = validateTargetBaseUrl(hostUrl);

      if (typeof artPath !== 'string' || !artPath.trim()) {
        return res.status(400).send('Artwork path is required.');
      }

      // Constrain to LMS artwork paths only
      const trimmed = artPath.trim();
      let targetArtUrl: URL;
      if (trimmed.startsWith('/')) {
        targetArtUrl = new URL(trimmed, base);
      } else if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const externalArt = validateTargetBaseUrl(trimmed);
        if (externalArt.origin !== base.origin) {
          return res.status(403).send('Artwork must originate from the configured Daphile host.');
        }
        targetArtUrl = externalArt;
      } else {
        targetArtUrl = new URL(`/music/${encodeURIComponent(trimmed)}/cover_500x500_o.jpg`, base);
      }

      const response = await fetch(targetArtUrl.toString(), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        return res.status(response.status).send('Artwork not found');
      }

      const contentType = response.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        return res.status(415).send('Unsupported artwork media type');
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(buffer);
    } catch {
      return res.status(404).send('Artwork unavailable');
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const rootDist = path.resolve(__dirname, 'dist');
    const parentDist = path.resolve(__dirname, '../dist');
    const distDir = process.env.PHILEDECK_DIST_DIR || (fs.existsSync(rootDist) ? rootDist : parentDist);
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const bindHost = process.env.HOST || '0.0.0.0';
  httpServer.listen(PORT, bindHost, () => {
    console.log(`PhileDeck server listening on http://${bindHost}:${PORT}`);
  });
}

startServer();
