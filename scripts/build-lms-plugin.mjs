import { execSync } from 'node:child_process';
import fs from 'node:fs';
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
const outDir = path.join(projectRoot, 'release-lms');

if (!process.argv.includes('--skip-build')) {
  console.log('Building PhileDeck web assets for Daphile LMS skin...');
  execSync('npm run build', { cwd: projectRoot, stdio: 'inherit' });
}

fs.mkdirSync(outDir, { recursive: true });
const { zipBuffer, sha1, fileCount, version } = buildLmsPluginArchive(projectRoot);
const rp = buildRadioParadisePluginArchive(projectRoot);
const smart = buildSmartLibraryPluginArchive(projectRoot);

const zipPath = path.join(outDir, 'PhileDeck-plugin.zip');
const rpZipPath = path.join(outDir, 'RadioParadiseStreams-plugin.zip');
const smartZipPath = path.join(outDir, 'SmartLibraryIndexer-plugin.zip');
const repoPath = path.join(outDir, 'repo.xml');

fs.writeFileSync(zipPath, zipBuffer);
fs.writeFileSync(rpZipPath, rp.zipBuffer);
fs.writeFileSync(smartZipPath, smart.zipBuffer);
fs.writeFileSync(
  repoPath,
  buildRepoXml({
    zipUrl: 'http://127.0.0.1:8095/PhileDeck-plugin.zip',
    sha1,
    version,
    rpPlugin: {
      zipUrl: 'http://127.0.0.1:8095/RadioParadiseStreams-plugin.zip',
      sha1: rp.sha1,
      version: rp.version,
    },
    smartLibraryPlugin: {
      zipUrl: 'http://127.0.0.1:8095/SmartLibraryIndexer-plugin.zip',
      sha1: smart.sha1,
      version: smart.version,
    },
  }),
  'utf8'
);

console.log(`Built ${zipPath} (${fileCount} files, ${(zipBuffer.length / 1024).toFixed(1)} KB, v${version})`);
console.log(`Built ${rpZipPath} (${rp.fileCount} files, ${(rp.zipBuffer.length / 1024).toFixed(1)} KB, v${rp.version})`);
console.log(`Built ${smartZipPath} (${smart.fileCount} files, ${(smart.zipBuffer.length / 1024).toFixed(1)} KB, v${smart.version})`);
console.log(`Generated repository manifest ${repoPath}`);
console.log('Next: run "npm run serve:lms-plugin" to install/update directly into Daphile.');
