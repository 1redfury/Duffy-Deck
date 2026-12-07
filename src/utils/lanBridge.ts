export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:3090';
export const DEFAULT_BRIDGE_HTTPS_URL = 'https://127.0.0.1:3091';

export function normalizeDaphileUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export function isPrivateLanHost(rawUrl: string): boolean {
  try {
    const normalized = normalizeDaphileUrl(rawUrl);
    if (!normalized) return false;
    const { hostname } = new URL(normalized);
    const h = hostname.toLowerCase();
    if (h.endsWith('.local') || h === 'localhost' || h === '127.0.0.1') return true;
    if (h.startsWith('192.168.') || h.startsWith('10.')) return true;
    const m = /^172\.(\d{1,3})\./.exec(h);
    if (m) {
      const second = Number(m[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return Boolean(w.Capacitor?.isNativePlatform?.());
}

export function isElectronApp(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.userAgent.toLowerCase().includes('electron');
}

export function isLmsSkinHosted(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { __PHILEDECK_LMS_SKIN__?: boolean };
  if (w.__PHILEDECK_LMS_SKIN__) return true;
  if (
    typeof document !== 'undefined' &&
    document.querySelector('meta[name="philedeck-lms-skin"][content="true"]')
  ) {
    return true;
  }
  const p = window.location.pathname.toLowerCase();
  return (
    p.startsWith('/philedeck') ||
    p.startsWith('/plugins/philedeck') ||
    p.startsWith('/duffydeck')
  );
}

export function isRemoteCloudOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  if (isCapacitorNative() || isElectronApp() || isLmsSkinHosted()) return false;
  const host = window.location.hostname.toLowerCase();
  return host !== 'localhost' && host !== '127.0.0.1' && !host.endsWith('.local');
}

export function generateLanBridgeScript(defaultTarget = 'http://192.168.0.251'): string {
  const normalizedTarget = normalizeDaphileUrl(defaultTarget) || 'http://192.168.0.251';
  return `#!/usr/bin/env node
// PhileDeck Local LAN Bridge
// HTTP  on http://127.0.0.1:3090
// HTTPS on https://127.0.0.1:3091 (for Firefox HTTPS-Only Mode)
// Usage: node philedeck-lan-bridge.mjs [daphile_ip_or_url] [http_port]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { URL } from 'node:url';

const rawTarget = process.argv[2] || '${normalizedTarget}';
const normalizedTarget = /^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\//.test(rawTarget)
  ? rawTarget.replace(/\\/+$/, '')
  : 'http://' + rawTarget.replace(/\\/+$/, '');

const TARGET_BASE = new URL(normalizedTarget);
const HTTP_PORT = Number(process.argv[3] || 3090);
const HTTPS_PORT = HTTP_PORT + 1;

function getCorsHeaders(req) {
  const origin = req.headers.origin || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Daphile-Target',
    'Access-Control-Allow-Private-Network': 'true',
  };
}

function sendJson(req, res, statusCode, payload) {
  const headers = {
    ...getCorsHeaders(req),
    'Content-Type': 'application/json',
  };
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

function forwardRequest(req, res, targetUrl, bodyBuffer) {
  const client = targetUrl.protocol === 'https:' ? https : http;
  const outHeaders = { ...req.headers, host: targetUrl.host };
  delete outHeaders.origin;
  delete outHeaders.referer;
  delete outHeaders['x-daphile-target'];

  const proxyReq = client.request(
    targetUrl,
    {
      method: req.method,
      headers: outHeaders,
      rejectUnauthorized: false,
      timeout: 45000,
    },
    (proxyRes) => {
      const respHeaders = { ...proxyRes.headers };
      delete respHeaders['access-control-allow-origin'];
      delete respHeaders['access-control-allow-methods'];
      delete respHeaders['access-control-allow-headers'];
      delete respHeaders['access-control-allow-private-network'];
      delete respHeaders['x-frame-options'];

      res.writeHead(proxyRes.statusCode || 502, {
        ...respHeaders,
        ...getCorsHeaders(req),
      });
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('Timed out reaching Daphile at ' + targetUrl.origin));
  });

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(req, res, 502, { ok: false, error: err.message });
    }
  });

  if (bodyBuffer && bodyBuffer.length > 0) {
    proxyReq.write(bodyBuffer);
  }
  proxyReq.end();
}

function handleHttpRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, getCorsHeaders(req));
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', 'http://127.0.0.1:' + HTTP_PORT);
  console.log('[bridge]', req.method, reqUrl.pathname);

  if (reqUrl.pathname === '/' || reqUrl.pathname === '/health') {
    sendJson(req, res, 200, {
      ok: true,
      service: 'philedeck-lan-bridge',
      target: TARGET_BASE.origin,
      message: 'Bridge is active. Return to Duffy Deck and click Test Connection.',
    });
    return;
  }

  const isAllowedPath =
    reqUrl.pathname === '/jsonrpc.js' ||
    reqUrl.pathname.startsWith('/music/') ||
    reqUrl.pathname.startsWith('/imageproxy/') ||
    reqUrl.pathname.startsWith('/html/') ||
    reqUrl.pathname.startsWith('/plugins/');

  if (!isAllowedPath) {
    sendJson(req, res, 403, { ok: false, error: 'Unsupported endpoint' });
    return;
  }

  const overrideParam = reqUrl.searchParams.get('target') || req.headers['x-daphile-target'];
  reqUrl.searchParams.delete('target');

  let base = TARGET_BASE;
  if (typeof overrideParam === 'string' && overrideParam.trim()) {
    const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\//.test(overrideParam.trim())
      ? overrideParam.trim()
      : 'http://' + overrideParam.trim();
    base = new URL(candidate);
  }

  const searchStr = reqUrl.searchParams.toString();
  const targetUrl = new URL(reqUrl.pathname + (searchStr ? '?' + searchStr : ''), base);
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    forwardRequest(req, res, targetUrl, body);
  });
}

function loadOrCreateLocalCert() {
  try {
    const dir = os.tmpdir();
    const keyPath = path.join(dir, 'philedeck-bridge-key.pem');
    const certPath = path.join(dir, 'philedeck-bridge-cert.pem');
    if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          keyPath,
          '-out',
          certPath,
          '-days',
          '365',
          '-subj',
          '/CN=127.0.0.1',
          '-addext',
          'subjectAltName=IP:127.0.0.1,DNS:localhost',
        ],
        { stdio: 'ignore' }
      );
    }
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  } catch {
    return null;
  }
}

const httpServer = http.createServer(handleHttpRequest);
httpServer.listen(HTTP_PORT, '127.0.0.1', () => {
  console.log('PhileDeck LAN Bridge (HTTP)  listening on http://127.0.0.1:' + HTTP_PORT);
  console.log('Forwarding Daphile requests to ' + TARGET_BASE.origin);
});

const tlsCreds = loadOrCreateLocalCert();
if (tlsCreds) {
  const httpsServer = https.createServer(tlsCreds, handleHttpRequest);
  httpsServer.listen(HTTPS_PORT, '127.0.0.1', () => {
    console.log('PhileDeck LAN Bridge (HTTPS) listening on https://127.0.0.1:' + HTTPS_PORT);
  });
}
`;
}
