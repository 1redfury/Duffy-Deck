import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Pure-Node ZIP archive builder (DEFLATE + CRC32) compatible with LMS Archive::Zip & macOS/Linux unzip.
 * @param {Array<{ name: string; data: Buffer; mtime?: Date }>} entries
 * @returns {Buffer}
 */
export function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawBuf = entry.data;
    const checksum = crc32(rawBuf);
    const { dosTime, dosDate } = toDosDateTime(entry.mtime || new Date());

    let method = 0;
    let payload = rawBuf;
    if (rawBuf.length > 0) {
      const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
      if (deflated.length < rawBuf.length) {
        method = 8;
        payload = deflated;
      }
    }

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // UNIX + 2.0
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function collectFilesRecursively(baseDir, prefixInZip = '') {
  const results = [];
  if (!fs.existsSync(baseDir)) return results;

  const items = fs.readdirSync(baseDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    if (item.name === '.DS_Store') continue;
    const fullPath = path.join(baseDir, item.name);
    const zipPath = prefixInZip ? `${prefixInZip}/${item.name}` : item.name;
    if (item.isDirectory()) {
      results.push(...collectFilesRecursively(fullPath, zipPath));
    } else if (item.isFile()) {
      const stat = fs.statSync(fullPath);
      results.push({
        name: zipPath,
        data: fs.readFileSync(fullPath),
        mtime: stat.mtime,
      });
    }
  }
  return results;
}

function injectLmsSkinMarker(htmlBuffer) {
  const html = htmlBuffer.toString('utf8');
  if (html.includes('__PHILEDECK_LMS_SKIN__')) {
    return htmlBuffer;
  }
  const marker =
    '    <meta name="philedeck-lms-skin" content="true" />\n    <script>window.__PHILEDECK_LMS_SKIN__=true;</script>\n';
  if (html.includes('</head>')) {
    return Buffer.from(html.replace('</head>', `${marker}  </head>`), 'utf8');
  }
  return Buffer.from(`${marker}${html}`, 'utf8');
}

export function buildLmsPluginArchive(projectRoot, distDirOverride) {
  const templateDir = path.join(projectRoot, 'packaging', 'lms-plugin');
  const distDir = distDirOverride || path.join(projectRoot, 'dist');

  if (!fs.existsSync(path.join(templateDir, 'install.xml'))) {
    throw new Error('LMS plugin templates not found under packaging/lms-plugin/.');
  }
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('Frontend build (dist/index.html) not found. Run npm run build first.');
  }

  const entryMap = new Map();

  for (const entry of collectFilesRecursively(templateDir)) {
    entryMap.set(entry.name, entry);
  }

  for (const entry of collectFilesRecursively(distDir, 'HTML/PhileDeck')) {
    if (entry.name === 'HTML/PhileDeck/index.html') {
      entry.data = injectLmsSkinMarker(entry.data);
    } else if (entry.name === 'HTML/PhileDeck/legacy.html') {
      const markedLegacy = injectLmsSkinMarker(entry.data);
      entry.data = markedLegacy;
      entryMap.set('HTML/EN/plugins/PhileDeck/legacy.html', {
        name: 'HTML/EN/plugins/PhileDeck/legacy.html',
        data: markedLegacy,
        mtime: entry.mtime,
      });
    }
    entryMap.set(entry.name, entry);
  }

  const entries = Array.from(entryMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  const zipBuffer = createZipBuffer(entries);
  const sha1 = crypto.createHash('sha1').update(zipBuffer).digest('hex');

  const installXml = fs.readFileSync(path.join(templateDir, 'install.xml'), 'utf8');
  const versionMatch = /<version>([^<]+)<\/version>/i.exec(installXml);
  const version = versionMatch ? versionMatch[1].trim() : '1.1.0';

  return {
    zipBuffer,
    sha1,
    fileCount: entries.length,
    version,
  };
}

export function buildRadioParadisePluginArchive(projectRoot) {
  const templateDir = path.join(projectRoot, 'packaging', 'lms-plugin-radioparadise');

  if (!fs.existsSync(path.join(templateDir, 'install.xml'))) {
    throw new Error('Radio Paradise LMS plugin templates not found under packaging/lms-plugin-radioparadise/.');
  }

  const entries = collectFilesRecursively(templateDir).sort((a, b) => a.name.localeCompare(b.name));
  const zipBuffer = createZipBuffer(entries);
  const sha1 = crypto.createHash('sha1').update(zipBuffer).digest('hex');

  const installXml = fs.readFileSync(path.join(templateDir, 'install.xml'), 'utf8');
  const versionMatch = /<version>([^<]+)<\/version>/i.exec(installXml);
  const version = versionMatch ? versionMatch[1].trim() : '1.0.2';

  return {
    zipBuffer,
    sha1,
    fileCount: entries.length,
    version,
  };
}

export function buildSmartLibraryPluginArchive(projectRoot) {
  const templateDir = path.join(projectRoot, 'packaging', 'lms-plugin-smartlibrary');

  if (!fs.existsSync(path.join(templateDir, 'install.xml'))) {
    throw new Error('Smart Library Indexer LMS plugin templates not found under packaging/lms-plugin-smartlibrary/.');
  }

  const entries = collectFilesRecursively(templateDir).sort((a, b) => a.name.localeCompare(b.name));
  const zipBuffer = createZipBuffer(entries);
  const sha1 = crypto.createHash('sha1').update(zipBuffer).digest('hex');

  const installXml = fs.readFileSync(path.join(templateDir, 'install.xml'), 'utf8');
  const versionMatch = /<version>([^<]+)<\/version>/i.exec(installXml);
  const version = versionMatch ? versionMatch[1].trim() : '1.0.0';

  return {
    zipBuffer,
    sha1,
    fileCount: entries.length,
    version,
  };
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildRepoXml({ zipUrl, sha1, version = '1.4.3', rpPlugin, smartLibraryPlugin }) {
  const rpEntry = rpPlugin
    ? `
    <plugin name="RadioParadiseStreams" version="${escapeXml(rpPlugin.version || '1.0.2')}" minTarget="7.9" maxTarget="*">
      <title lang="EN">Radio Paradise (Stream Links)</title>
      <desc lang="EN">Select Radio Paradise channels (Main, Mellow, Rock, Global, Radio 2050, Serenity) and stream formats including FLAC + Metadata, lossless FLAC, AAC 320, and MP3 192.</desc>
      <url>${escapeXml(rpPlugin.zipUrl)}</url>
      <sha>${escapeXml(rpPlugin.sha1)}</sha>
      <creator>Duffy Deck</creator>
    </plugin>`
    : '';

  const smartEntry = smartLibraryPlugin
    ? `
    <plugin name="SmartLibraryIndexer" version="${escapeXml(smartLibraryPlugin.version || '1.0.0')}" minTarget="7.9" maxTarget="*">
      <title lang="EN">Smart Library Indexer &amp; Tag Studio</title>
      <desc lang="EN">Standalone folder-aware audio indexer, RW tag editor, smart NAS pre-check, nightly scheduler, and MP4 confirmation console on port 9088.</desc>
      <url>${escapeXml(smartLibraryPlugin.zipUrl)}</url>
      <sha>${escapeXml(smartLibraryPlugin.sha1)}</sha>
      <creator>Duffy Deck</creator>
    </plugin>`
    : '';

  return `<?xml version="1.0"?>
<extensions>
  <details>
    <title lang="EN">Duffy Deck Daphile Repository</title>
  </details>
  <plugins>
    <plugin name="PhileDeck" version="${escapeXml(version)}" minTarget="7.9" maxTarget="*">
      <title lang="EN">Duffy Deck Studio Skin</title>
      <desc lang="EN">Audiophile bit-perfect control deck and modern web interface for Daphile / Lyrion Music Server.</desc>
      <url>${escapeXml(zipUrl)}</url>
      <sha>${escapeXml(sha1)}</sha>
      <creator>Duffy Deck</creator>
    </plugin>${rpEntry}${smartEntry}
  </plugins>
</extensions>
`;
}
