export type RadioParadiseFormatId =
  | 'flacm'
  | 'flac'
  | 'aac320'
  | 'mp3192'
  | 'aac128'
  | 'aac64';

export type RadioParadiseChannelId =
  | 'main'
  | 'mellow'
  | 'rock'
  | 'global'
  | 'radio2050'
  | 'serenity';

export interface RadioParadiseFormatOption {
  id: RadioParadiseFormatId;
  label: string;
  shortLabel: string;
  badge: string;
  note: string;
}

export interface RadioParadiseChannel {
  id: RadioParadiseChannelId;
  name: string;
  prefix: string;
  description: string;
  hasAac64: boolean;
}

export const RADIO_PARADISE_ICON_URL = 'https://radioparadise.com/favicon-96x96.png';
export const RADIO_PARADISE_STREAM_LINKS_URL = 'https://radioparadise.com/listen/stream-links';

export const RADIO_PARADISE_FORMATS: RadioParadiseFormatOption[] = [
  {
    id: 'flacm',
    label: 'FLAC + Metadata',
    shortLabel: 'FLAC + Metadata',
    badge: 'Lossless · Track Tags',
    note: '16-bit/44.1kHz FLAC stream with inline artist, title, and album metadata.',
  },
  {
    id: 'flac',
    label: 'FLAC (No Metadata)',
    shortLabel: 'FLAC Pure',
    badge: 'Lossless · Raw',
    note: 'Pure FLAC stream without inline metadata—recommended if a DAC buffers on track changes.',
  },
  {
    id: 'aac320',
    label: 'AAC 320 kbps',
    shortLabel: 'AAC 320',
    badge: 'High Bitrate · Metadata',
    note: '320 kbps AAC broadcast with inline track metadata and lower bandwidth usage.',
  },
  {
    id: 'mp3192',
    label: 'MP3 192 kbps',
    shortLabel: 'MP3 192',
    badge: 'Legacy Compatible',
    note: '192 kbps MP3 stream for maximum hardware and network compatibility.',
  },
  {
    id: 'aac128',
    label: 'AAC 128 kbps',
    shortLabel: 'AAC 128',
    badge: 'Balanced',
    note: '128 kbps AAC stream for constrained connections.',
  },
  {
    id: 'aac64',
    label: 'AAC 64 kbps',
    shortLabel: 'AAC 64',
    badge: 'Low Bandwidth',
    note: '64 kbps HE-AAC stream (available on Main, Mellow, Rock, and Global mixes).',
  },
];

export const RADIO_PARADISE_CHANNELS: RadioParadiseChannel[] = [
  {
    id: 'main',
    name: 'Main Mix',
    prefix: '',
    description: 'Eclectic modern & classic rock, indie, world, and electronic.',
    hasAac64: true,
  },
  {
    id: 'mellow',
    name: 'Mellow Mix',
    prefix: 'mellow',
    description: 'Laid-back acoustic, ambient folk, and softer eclectic tracks.',
    hasAac64: true,
  },
  {
    id: 'rock',
    name: 'Rock Mix',
    prefix: 'rock',
    description: 'Heavier, guitar-driven classic, indie, and progressive rock.',
    hasAac64: true,
  },
  {
    id: 'global',
    name: 'Global Mix',
    prefix: 'global',
    description: 'World music, Afro-beat, Latin, Celtic, and cross-cultural grooves.',
    hasAac64: true,
  },
  {
    id: 'radio2050',
    name: 'Radio 2050',
    prefix: 'radio2050',
    description: 'Forward-leaning indie, electronic, and atmospheric selections.',
    hasAac64: false,
  },
  {
    id: 'serenity',
    name: 'Serenity',
    prefix: 'serenity',
    description: 'Spacious ambient, instrumental, and meditative soundscapes.',
    hasAac64: false,
  },
];

export function resolveRadioParadiseStream(
  channelId: RadioParadiseChannelId,
  formatId: RadioParadiseFormatId
): {
  channel: RadioParadiseChannel;
  format: RadioParadiseFormatOption;
  url: string;
  stationTitle: string;
} {
  const channel =
    RADIO_PARADISE_CHANNELS.find((c) => c.id === channelId) ?? RADIO_PARADISE_CHANNELS[0];

  const effectiveFormatId: RadioParadiseFormatId =
    formatId === 'aac64' && !channel.hasAac64 ? 'flacm' : formatId;

  const format =
    RADIO_PARADISE_FORMATS.find((f) => f.id === effectiveFormatId) ?? RADIO_PARADISE_FORMATS[0];

  let pathSegment: string;
  if (!channel.prefix) {
    switch (format.id) {
      case 'flacm':
        pathSegment = 'flacm';
        break;
      case 'flac':
        pathSegment = 'flac';
        break;
      case 'aac320':
        pathSegment = 'aac-320';
        break;
      case 'mp3192':
        pathSegment = 'mp3-192';
        break;
      case 'aac128':
        pathSegment = 'aac-128';
        break;
      case 'aac64':
        pathSegment = 'aac-64';
        break;
    }
  } else {
    switch (format.id) {
      case 'flacm':
        pathSegment = `${channel.prefix}-flacm`;
        break;
      case 'flac':
        pathSegment = `${channel.prefix}-flac`;
        break;
      case 'aac320':
        pathSegment = `${channel.prefix}-320`;
        break;
      case 'mp3192':
        pathSegment = `${channel.prefix}-192`;
        break;
      case 'aac128':
        pathSegment = `${channel.prefix}-128`;
        break;
      case 'aac64':
        pathSegment = `${channel.prefix}-64`;
        break;
    }
  }

  return {
    channel,
    format,
    url: `http://stream.radioparadise.com/${pathSegment}`,
    stationTitle: `Radio Paradise ${channel.name} (${format.shortLabel})`,
  };
}
