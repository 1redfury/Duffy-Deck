import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLmsPluginArchive,
  buildRadioParadisePluginArchive,
  buildRepoXml,
  buildSmartLibraryPluginArchive,
} from './lmsPluginZip.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const releaseDir = path.join(projectRoot, 'release-lms');
const zipPath = path.join(releaseDir, 'PhileDeck-plugin.zip');
const rpZipPath = path.join(releaseDir, 'RadioParadiseStreams-plugin.zip');
const smartZipPath = path.join(releaseDir, 'SmartLibraryIndexer-plugin.zip');

const PORT = Number(process.argv[2] || process.env.PORT || 8095);

function getLanIpv4Addresses() {
  const ifaces = os.networkInterfaces();
  const addrs = [];
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) {
        addrs.push(info.address);
      }
    }
  }
  return addrs;
}

function readPluginVersion(relInstallPath, fallback = '1.4.3') {
  try {
    const xml = fs.readFileSync(path.join(projectRoot, relInstallPath), 'utf8');
    const m = /<version>([^<]+)<\/version>/i.exec(xml);
    return m ? m[1].trim() : fallback;
  } catch {
    return fallback;
  }
}

function loadOrBuildPluginZip() {
  if (fs.existsSync(zipPath)) {
    const zipBuffer = fs.readFileSync(zipPath);
    const sha1 = crypto.createHash('sha1').update(zipBuffer).digest('hex');
    return {
      zipBuffer,
      sha1,
      version: readPluginVersion('packaging/lms-plugin/install.xml', '1.4.3'),
    };
  }
  return buildLmsPluginArchive(projectRoot);
}

function loadOrBuildRpPluginZip() {
  if (fs.existsSync(rpZipPath)) {
    const zipBuffer = fs.readFileSync(rpZipPath);
    const sha1 = crypto.createHash('sha1').update(zipBuffer).digest('hex');
    return {
      zipBuffer,
      sha1,
      version: readPluginVersion('packaging/lms-plugin-radioparadise/install.xml', '1.0.2'),
    };
  }
  return buildRadioParadisePluginArchive(projectRoot);
}

function loadOrBuildSmartLibraryZip() {
  if (fs.existsSync(smartZipPath)) {
    const zipBuffer = fs.readFileSync(smartZipPath);
    const sha1 = crypto.createHash('sha1').update(zipBuffer).digest('hex');
    return {
      zipBuffer,
      sha1,
      version: readPluginVersion('packaging/lms-plugin-smartlibrary/install.xml', '1.0.0'),
    };
  }
  return buildSmartLibraryPluginArchive(projectRoot);
}

const { zipBuffer, sha1, version } = loadOrBuildPluginZip();
const rp = loadOrBuildRpPluginZip();
const smart = loadOrBuildSmartLibraryZip();

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const hostHeader = req.headers.host || `${getLanIpv4Addresses()[0] || '127.0.0.1'}:${PORT}`;
  console.log(`[lms-repo] ${req.method} ${req.url} (from ${req.socket.remoteAddress})`);

  if (reqUrl.pathname === '/repo.xml' || reqUrl.pathname === '/') {
    const xml = buildRepoXml({
      zipUrl: `http://${hostHeader}/PhileDeck-plugin.zip`,
      sha1,
      version,
      rpPlugin: {
        zipUrl: `http://${hostHeader}/RadioParadiseStreams-plugin.zip`,
        sha1: rp.sha1,
        version: rp.version,
      },
      smartLibraryPlugin: {
        zipUrl: `http://${hostHeader}/SmartLibraryIndexer-plugin.zip`,
        sha1: smart.sha1,
        version: smart.version,
      },
    });
    res.writeHead(200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(xml);
    return;
  }

  if (reqUrl.pathname === '/PhileDeck-plugin.zip') {
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': String(zipBuffer.length),
      'Content-Disposition': 'attachment; filename="PhileDeck-plugin.zip"',
      'Cache-Control': 'no-store',
    });
    res.end(zipBuffer);
    return;
  }

  if (reqUrl.pathname === '/RadioParadiseStreams-plugin.zip') {
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': String(rp.zipBuffer.length),
      'Content-Disposition': 'attachment; filename="RadioParadiseStreams-plugin.zip"',
      'Cache-Control': 'no-store',
    });
    res.end(rp.zipBuffer);
    return;
  }

  if (reqUrl.pathname === '/SmartLibraryIndexer-plugin.zip') {
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': String(smart.zipBuffer.length),
      'Content-Disposition': 'attachment; filename="SmartLibraryIndexer-plugin.zip"',
      'Cache-Control': 'no-store',
    });
    res.end(smart.zipBuffer);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found. Use /repo.xml, /PhileDeck-plugin.zip, /RadioParadiseStreams-plugin.zip, or /SmartLibraryIndexer-plugin.zip');
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIpv4Addresses();
  const primaryIp = ips[0] || '127.0.0.1';
  console.log('');
  console.log(`Duffy Deck Daphile/LMS Repository Server is running!`);
  console.log(`  - PhileDeck v${version}: ${(zipBuffer.length / 1024).toFixed(1)} KB | SHA-1: ${sha1}`);
  console.log(`  - RadioParadiseStreams v${rp.version}: ${(rp.zipBuffer.length / 1024).toFixed(1)} KB | SHA-1: ${rp.sha1}`);
  console.log(`  - SmartLibraryIndexer v${smart.version}: ${(smart.zipBuffer.length / 1024).toFixed(1)} KB | SHA-1: ${smart.sha1}`);
  console.log('');
  console.log('Paste this Repository URL into Daphile -> Settings -> Media Server -> Advanced (LMS :9000) -> Plugins -> Additional Repositories:');
  console.log(`  http://${primaryIp}:${PORT}/repo.xml?v=${version}`);
  if (ips.length > 1) {
    for (const extra of ips.slice(1)) {
      console.log(`  (alternate interface: http://${extra}:${PORT}/repo.xml?v=${version})`);
    }
  }
  console.log('');
  console.log('Once installed and LMS restarts, stop this server (Ctrl+C).');
  console.log('');
});
