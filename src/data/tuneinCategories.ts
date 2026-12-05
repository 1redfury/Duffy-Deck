export type TuneInCategoryId =
  | 'my_presets'
  | 'vradio'
  | 'radiofg'
  | 'radiorecord'
  | 'local'
  | 'music'
  | 'sports'
  | 'news'
  | 'talk'
  | 'location'
  | 'language'
  | 'podcasts'
  | 'search_tunein'
  | 'tunein_url';

export interface TuneInStation {
  id: string;
  name: string;
  url: string;
  category: TuneInCategoryId;
  genre: string;
  formatLabel: string;
  description: string;
  iconUrl?: string;
  location?: string;
  language?: string;
}

export interface TuneInFolderCategory {
  id: TuneInCategoryId;
  title: string;
  description: string;
  iconName: string;
  group: 'provider' | 'tunein';
}

export const TUNEIN_CATEGORIES: TuneInFolderCategory[] = [
  // Integrated Radio Providers
  {
    id: 'vradio',
    title: 'VRadio (30,000+)',
    description: 'akouradio.com global radio directory with search & favorites',
    iconName: 'Globe',
    group: 'provider',
  },
  {
    id: 'radiofg',
    title: 'Radio FG',
    description: '64 official House, Dance, Techno & Chic channels (radiofg.com)',
    iconName: 'Music',
    group: 'provider',
  },
  {
    id: 'radiorecord',
    title: 'Radio Record',
    description: '117 official EDM, Trance, Deep & Club channels (radiorecord.ru)',
    iconName: 'Radio',
    group: 'provider',
  },
  // Daphile TuneIn Menu Structure
  {
    id: 'my_presets',
    title: 'My Presets',
    description: 'Your saved favorite TuneIn, VRadio, FG & Record presets',
    iconName: 'Heart',
    group: 'tunein',
  },
  {
    id: 'local',
    title: 'Local Radio',
    description: 'Regional broadcasts and local FM/DAB+ streams',
    iconName: 'MapPin',
    group: 'tunein',
  },
  {
    id: 'music',
    title: 'Music',
    description: 'Curated genres: jazz, classical, electronic, rock & ambient',
    iconName: 'Music',
    group: 'tunein',
  },
  {
    id: 'sports',
    title: 'Sports',
    description: 'Live sports commentary, matches, and athletic updates',
    iconName: 'Trophy',
    group: 'tunein',
  },
  {
    id: 'news',
    title: 'News',
    description: '24/7 global news networks and world reports',
    iconName: 'Newspaper',
    group: 'tunein',
  },
  {
    id: 'talk',
    title: 'Talk',
    description: 'Interviews, debate, comedy, and conversation shows',
    iconName: 'MessageSquare',
    group: 'tunein',
  },
  {
    id: 'location',
    title: 'By Location',
    description: 'Browse radio stations grouped by country and city',
    iconName: 'Compass',
    group: 'tunein',
  },
  {
    id: 'language',
    title: 'By Language',
    description: 'Stations in Romanian, English, French, German, Russian, etc.',
    iconName: 'Languages',
    group: 'tunein',
  },
  {
    id: 'podcasts',
    title: 'Podcasts',
    description: 'On-demand talk audio and radio podcast feeds',
    iconName: 'Mic',
    group: 'tunein',
  },
  {
    id: 'search_tunein',
    title: 'Search TuneIn',
    description: 'Search 35,000+ global stations, Radio FG & Radio Record',
    iconName: 'Search',
    group: 'tunein',
  },
  {
    id: 'tunein_url',
    title: 'Tune In URL',
    description: 'Play or save any direct MP3, AAC, FLAC, or PLS/M3U stream URL',
    iconName: 'Link',
    group: 'tunein',
  },
];
