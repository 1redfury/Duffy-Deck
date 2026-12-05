import type { CustomPlaylist, CustomPlaylistTrack } from '../types/daphile';

function unquoteCueValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').trim();
  }
  return trimmed;
}

function inferFormatFromFileName(fileName?: string): string {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.flac')) return 'FLAC';
  if (lower.endsWith('.dsf')) return 'DSF';
  if (lower.endsWith('.dff')) return 'DFF';
  if (lower.endsWith('.wav')) return 'WAV';
  if (lower.endsWith('.aiff') || lower.endsWith('.aif')) return 'AIFF';
  if (lower.endsWith('.alac') || lower.endsWith('.m4a')) return 'ALAC';
  if (lower.endsWith('.ape')) return 'APE';
  if (lower.endsWith('.wv')) return 'WV';
  if (lower.endsWith('.mp3')) return 'MP3';
  if (lower.endsWith('.ogg')) return 'OGG';
  if (lower.endsWith('.opus')) return 'OPUS';
  return 'FLAC';
}

function parseCueTimestamp(ts: string): number {
  const parts = ts.trim().split(':');
  if (parts.length !== 3) return 0;
  const mins = Number.parseInt(parts[0], 10);
  const secs = Number.parseInt(parts[1], 10);
  const frames = Number.parseInt(parts[2], 10);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || !Number.isFinite(frames)) {
    return 0;
  }
  return Math.max(0, Math.round(mins * 60 + secs + frames / 75));
}

export function formatCueTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:00`;
}

export function parseCueSheet(content: string, fileName = 'Imported.cue'): CustomPlaylist {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);

  let discTitle = '';
  let discPerformer = '';
  let discGenre = '';
  let discYear = '';
  let currentFile = '';

  const tracks: CustomPlaylistTrack[] = [];
  let currentTrack: CustomPlaylistTrack | null = null;

  const commitTrack = () => {
    if (!currentTrack) return;
    if (!currentTrack.artist) currentTrack.artist = discPerformer || 'Unknown Artist';
    if (!currentTrack.album) currentTrack.album = discTitle || fileName.replace(/\.cue$/i, '');
    if (!currentTrack.genre && discGenre) currentTrack.genre = discGenre;
    if (!currentTrack.year && discYear) currentTrack.year = discYear;
    if (!currentTrack.format) currentTrack.format = inferFormatFromFileName(currentTrack.cueFile);
    tracks.push(currentTrack);
    currentTrack = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const remGenre = /^REM\s+GENRE\s+(.+)$/i.exec(line);
    if (remGenre) {
      const val = unquoteCueValue(remGenre[1]);
      if (currentTrack) currentTrack.genre = val;
      else discGenre = val;
      continue;
    }

    const remDate = /^REM\s+DATE\s+(.+)$/i.exec(line);
    if (remDate) {
      const val = unquoteCueValue(remDate[1]);
      const yMatch = /\b(19\d\d|20\d\d)\b/.exec(val);
      const year = yMatch ? yMatch[1] : val;
      if (currentTrack) currentTrack.year = year;
      else discYear = year;
      continue;
    }

    const fileMatch = /^FILE\s+(".*?"|\S+)(?:\s+\S+)?$/i.exec(line);
    if (fileMatch) {
      currentFile = unquoteCueValue(fileMatch[1]);
      continue;
    }

    const trackMatch = /^TRACK\s+(\d+)\s+(\S+)/i.exec(line);
    if (trackMatch) {
      commitTrack();
      const trackNum = Number.parseInt(trackMatch[1], 10) || tracks.length + 1;
      currentTrack = {
        id: `cue-${Date.now()}-${trackNum}-${Math.random().toString(36).slice(2, 6)}`,
        title: `Track ${trackNum}`,
        artist: discPerformer,
        album: discTitle,
        duration: 0,
        format: inferFormatFromFileName(currentFile),
        year: discYear || undefined,
        genre: discGenre || undefined,
        cueFile: currentFile || undefined,
        cueIndex: trackNum,
      };
      continue;
    }

    const titleMatch = /^TITLE\s+(.+)$/i.exec(line);
    if (titleMatch) {
      const val = unquoteCueValue(titleMatch[1]);
      if (currentTrack) currentTrack.title = val;
      else discTitle = val;
      continue;
    }

    const perfMatch = /^PERFORMER\s+(.+)$/i.exec(line);
    if (perfMatch) {
      const val = unquoteCueValue(perfMatch[1]);
      if (currentTrack) currentTrack.artist = val;
      else discPerformer = val;
      continue;
    }

    const index01Match = /^INDEX\s+01\s+(\d{1,3}:\d{2}:\d{2})$/i.exec(line);
    if (index01Match && currentTrack) {
      currentTrack.cueStartSec = parseCueTimestamp(index01Match[1]);
      continue;
    }
  }

  commitTrack();

  // Compute approximate track durations whenever consecutive tracks share a FILE
  for (let i = 0; i < tracks.length - 1; i++) {
    const cur = tracks[i];
    const next = tracks[i + 1];
    if (
      cur.cueStartSec !== undefined &&
      next.cueStartSec !== undefined &&
      cur.cueFile &&
      next.cueFile &&
      cur.cueFile === next.cueFile &&
      next.cueStartSec > cur.cueStartSec
    ) {
      cur.cueEndSec = next.cueStartSec;
      cur.duration = next.cueStartSec - cur.cueStartSec;
    }
  }

  const baseName = fileName.replace(/\.(cue)$/i, '').trim() || 'Imported CUE Playlist';
  const playlistName =
    discPerformer && discTitle
      ? `${discPerformer} — ${discTitle}`
      : discTitle || baseName;

  const now = Date.now();
  return {
    id: `pl-cue-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: playlistName,
    source: 'cue',
    createdAt: now,
    updatedAt: now,
    cueAlbum: discTitle || undefined,
    cuePerformer: discPerformer || undefined,
    cueGenre: discGenre || undefined,
    cueYear: discYear || undefined,
    cueRawFileName: fileName,
    tracks,
  };
}

export function parseM3uPlaylist(content: string, fileName = 'Imported.m3u'): CustomPlaylist {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const tracks: CustomPlaylistTrack[] = [];

  let pendingDuration = 0;
  let pendingArtist = '';
  let pendingTitle = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const match = /^#EXTINF:(-?\d+(?:\.\d+)?)\s*,(.*)$/.exec(line);
      if (match) {
        pendingDuration = Math.max(0, Math.round(Number(match[1]) || 0));
        const label = match[2].trim();
        const dashIdx = label.indexOf(' - ');
        if (dashIdx > 0) {
          pendingArtist = label.slice(0, dashIdx).trim();
          pendingTitle = label.slice(dashIdx + 3).trim();
        } else {
          pendingTitle = label;
          pendingArtist = '';
        }
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    const cleanFile = line.split(/[\\/]/).pop() || line;
    const baseTitle = cleanFile.replace(/\.[a-z0-9]{2,5}$/i, '');
    tracks.push({
      id: `m3u-${Date.now()}-${tracks.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
      title: pendingTitle || baseTitle,
      artist: pendingArtist || 'Playlist Entry',
      album: fileName.replace(/\.m3u8?$/i, ''),
      duration: pendingDuration,
      format: inferFormatFromFileName(line),
      url: line,
      cueFile: cleanFile,
    });

    pendingDuration = 0;
    pendingArtist = '';
    pendingTitle = '';
  }

  const now = Date.now();
  return {
    id: `pl-m3u-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: fileName.replace(/\.m3u8?$/i, '').trim() || 'Imported M3U Playlist',
    source: 'm3u',
    createdAt: now,
    updatedAt: now,
    cueRawFileName: fileName,
    tracks,
  };
}

export function exportPlaylistAsM3U(playlist: CustomPlaylist): string {
  const lines: string[] = ['#EXTM3U', `#PLAYLIST:${playlist.name}`];
  for (const t of playlist.tracks) {
    const dur = Math.round(t.duration || 0);
    const label = t.artist ? `${t.artist} - ${t.title}` : t.title;
    lines.push(`#EXTINF:${dur},${label}`);
    lines.push(t.url || t.cueFile || `${t.artist || 'Unknown'} - ${t.title}.flac`);
  }
  return `${lines.join('\n')}\n`;
}

export function exportPlaylistAsCue(playlist: CustomPlaylist): string {
  const lines: string[] = [];
  if (playlist.cueGenre) lines.push(`REM GENRE "${playlist.cueGenre}"`);
  if (playlist.cueYear) lines.push(`REM DATE ${playlist.cueYear}`);
  lines.push(`PERFORMER "${playlist.cuePerformer || 'Various Artists'}"`);
  lines.push(`TITLE "${playlist.cueAlbum || playlist.name}"`);

  let lastFile = '';
  let runningSec = 0;

  playlist.tracks.forEach((t, idx) => {
    const fileRef = t.cueFile || t.url || `${t.artist || 'Artist'} - ${t.title}.${(t.format || 'flac').toLowerCase()}`;
    const ext = inferFormatFromFileName(fileRef);
    const fileType = ext === 'MP3' ? 'MP3' : ext === 'AIFF' ? 'AIFF' : 'WAVE';
    if (fileRef !== lastFile) {
      lines.push(`FILE "${fileRef}" ${fileType}`);
      lastFile = fileRef;
      runningSec = 0;
    }
    const num = String(t.cueIndex || idx + 1).padStart(2, '0');
    lines.push(`  TRACK ${num} AUDIO`);
    lines.push(`    TITLE "${(t.title || `Track ${num}`).replace(/"/g, "'")}"`);
    lines.push(`    PERFORMER "${(t.artist || 'Unknown Artist').replace(/"/g, "'")}"`);
    const indexSec = t.cueStartSec !== undefined ? t.cueStartSec : runningSec;
    lines.push(`    INDEX 01 ${formatCueTimestamp(indexSec)}`);
    runningSec = indexSec + (t.duration || 0);
  });

  return `${lines.join('\n')}\n`;
}
