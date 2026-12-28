import {
  type BackgroundCollection,
  type BackgroundImage,
  type History,
  type HistoryCollection,
  type News,
  type NewsCollection,
  type Rating,
  type RatingsCollection,
  RatingsRange,
  type Song,
  type SongResource,
  type User,
  type UserFavoritesCollection,
  type UserStatsResource,
} from '@app/types';
import backgroundsFallback from '@mobile/local/backgroundsFallback.json';

const KEYS = {
  profile: 'npo_profile',
  songs: 'npo_songs',
  history: 'npo_history',
  favorites: 'npo_favorites',
  nextFavoriteId: 'npo_next_favorite_id',
  reactions: 'npo_reactions',
  backgroundsCache: 'npo_backgrounds_cache',
} as const;

const HISTORY_LIMIT = 500;
const PAGE_SIZE = 25;
const STREAM_PLACEHOLDER_ID = 'stream-live';
const PUBLIC_BACKGROUNDS_URL = 'https://api.plaza.one/v2/backgrounds';

export interface StoredSongRecord {
  song: Song;
  first_played_at: number;
  last_played_at: number;
  play_count: number;
}

export interface StoredHistoryEntry {
  played_at: number;
  song_id: string;
}

export interface StoredFavoriteEntry {
  id: number;
  song_id: string;
  created_at: number;
}

export interface StoredReactionEntry {
  rate: number;
  updated_at: number;
}

export interface TrackMetadataInput {
  id?: string;
  artist: string;
  title: string;
  album?: string;
  length?: number;
  artwork_src?: string;
  artwork_sm_src?: string;
  preview_src?: string;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Failed to persist local key "${key}"`, err);
  }
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 33) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeSongId(artist: string, title: string): string {
  const key = `${normalizeText(artist)}::${normalizeText(title)}`;
  return `id3-${hashString(key)}`;
}

export function tracksMatch(aArtist: string, aTitle: string, bArtist: string, bTitle: string): boolean {
  return (
    normalizeText(aArtist) === normalizeText(bArtist) &&
    normalizeText(aTitle) === normalizeText(bTitle)
  );
}

function getEmptySong(id = STREAM_PLACEHOLDER_ID): Song {
  return {
    id,
    artist: 'Nightwave Plaza',
    album: '',
    title: 'Tap Play to listen',
    length: 0,
    artwork_src: '',
    artwork_sm_src: '',
    preview_src: '',
  };
}

function paginate<T>(items: T[], pageInput: number, perPage = PAGE_SIZE) {
  const total = items.length;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const currentPage = Math.min(Math.max(1, Number(pageInput) || 1), lastPage);
  const start = (currentPage - 1) * perPage;
  const data = items.slice(start, start + perPage);

  return {
    data,
    meta: {
      current_page: currentPage,
      from: total === 0 ? 0 : start + 1,
      last_page: lastPage,
      path: '',
      per_page: perPage,
      to: total === 0 ? 0 : start + data.length,
      total,
    },
  };
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const LOCAL_NEWS_ITEMS: News[] = [
  {
    id: 0,
    author: 'Night Plaza One',
    created_at: nowSeconds(),
    text: '<p><strong>Night Plaza One</strong> is running in local mode.</p><p>Your profile, favorites, play history, and track reactions are stored directly on this device.</p><p>Animated backgrounds and live track info are fetched read-only when online.</p>',
  },
];

let lastExportBlobUrl: string | null = null;

function getFallbackBackgrounds(): BackgroundImage[] {
  const data = (backgroundsFallback as { data?: BackgroundImage[] })?.data;
  return Array.isArray(data) ? data : [];
}

export const localStore = {
  getStreamPlaceholderSong(): Song {
    return getEmptySong(STREAM_PLACEHOLDER_ID);
  },

  async fetchBackgrounds(): Promise<BackgroundCollection> {
    try {
      const response = await fetch(PUBLIC_BACKGROUNDS_URL, {
        method: 'GET',
        credentials: 'omit',
      });
      if (response.ok) {
        const json = (await response.json()) as BackgroundCollection;
        if (Array.isArray(json?.data) && json.data.length > 0) {
          writeJson(KEYS.backgroundsCache, json.data);
          return { data: json.data };
        }
      }
    } catch {
      // Offline or unreachable — fall back to cached or bundled list
    }

    const cached = readJson<BackgroundImage[]>(KEYS.backgroundsCache, []);
    if (cached.length > 0) {
      return { data: cached };
    }

    return { data: getFallbackBackgrounds() };
  },

  getUser(): User {
    const existing = readJson<User | null>(KEYS.profile, null);
    if (existing && existing.username) {
      return existing;
    }

    const created: User = {
      id: 1,
      username: 'Listener',
      email: '',
      created_at: nowSeconds(),
    };
    writeJson(KEYS.profile, created);
    return created;
  },

  updateUsername(username: string): User {
    const user = this.getUser();
    const cleaned = username.trim();
    const updated: User = {
      ...user,
      username: cleaned || user.username,
    };
    writeJson(KEYS.profile, updated);
    return updated;
  },

  getSongsMap(): Record<string, StoredSongRecord> {
    return readJson<Record<string, StoredSongRecord>>(KEYS.songs, {});
  },

  saveSongsMap(map: Record<string, StoredSongRecord>): void {
    writeJson(KEYS.songs, map);
  },

  getHistoryEntries(): StoredHistoryEntry[] {
    return readJson<StoredHistoryEntry[]>(KEYS.history, []);
  },

  saveHistoryEntries(entries: StoredHistoryEntry[]): void {
    writeJson(KEYS.history, entries);
  },

  getFavoriteEntries(): StoredFavoriteEntry[] {
    return readJson<StoredFavoriteEntry[]>(KEYS.favorites, []);
  },

  saveFavoriteEntries(entries: StoredFavoriteEntry[]): void {
    writeJson(KEYS.favorites, entries);
  },

  getReactionsMap(): Record<string, StoredReactionEntry> {
    return readJson<Record<string, StoredReactionEntry>>(KEYS.reactions, {});
  },

  saveReactionsMap(map: Record<string, StoredReactionEntry>): void {
    writeJson(KEYS.reactions, map);
  },

  getSongReaction(songId: string): number {
    if (!songId) return 0;
    const map = this.getReactionsMap();
    return map[songId]?.rate ?? 0;
  },

  setSongReaction(songId: string, rate: number): number {
    const normalized = rate === 1 || rate === 2 ? rate : 0;
    if (!songId || songId === STREAM_PLACEHOLDER_ID) {
      return 0;
    }

    const map = this.getReactionsMap();
    if (normalized === 0) {
      delete map[songId];
    } else {
      map[songId] = { rate: normalized, updated_at: nowSeconds() };
    }
    this.saveReactionsMap(map);
    return normalized > 0 ? 1 : 0;
  },

  /**
   * Records a track received from native ID3 metadata or public status.
   * Deduplicates consecutive stream reconnects when the latest history entry matches.
   */
  recordPlayedTrack(input: TrackMetadataInput): { song: Song; isNewHistoryEntry: boolean } {
    const artist = input.artist.trim() || 'Unknown Artist';
    const title = input.title.trim() || 'Unknown Title';
    const songId = input.id?.trim() || computeSongId(artist, title);
    const ts = nowSeconds();

    const songsMap = this.getSongsMap();
    const existing = songsMap[songId];

    const song: Song = {
      id: songId,
      artist,
      title,
      album: input.album || existing?.song.album || '',
      length: input.length || existing?.song.length || 0,
      artwork_src: input.artwork_src || existing?.song.artwork_src || '',
      artwork_sm_src: input.artwork_sm_src || existing?.song.artwork_sm_src || '',
      preview_src: input.preview_src || existing?.song.preview_src || '',
    };

    const history = this.getHistoryEntries();
    const latest = history[0];
    const isReconnectDuplicate = latest?.song_id === songId;

    songsMap[songId] = {
      song,
      first_played_at: existing?.first_played_at ?? ts,
      last_played_at: ts,
      play_count: existing
        ? existing.play_count + (isReconnectDuplicate ? 0 : 1)
        : 1,
    };
    this.saveSongsMap(songsMap);

    if (!isReconnectDuplicate) {
      history.unshift({ played_at: ts, song_id: songId });
      if (history.length > HISTORY_LIMIT) {
        history.length = HISTORY_LIMIT;
      }
      this.saveHistoryEntries(history);
    }

    return { song, isNewHistoryEntry: !isReconnectDuplicate };
  },

  /**
   * Enriches an already-recorded local song record with album/duration/artwork/preview
   * without changing its deterministic songId or duplicating history.
   */
  enrichTrackMetadata(
    songId: string,
    extra: Partial<Pick<Song, 'album' | 'length' | 'artwork_src' | 'artwork_sm_src' | 'preview_src'>>,
  ): Song | null {
    if (!songId || songId === STREAM_PLACEHOLDER_ID) {
      return null;
    }

    const songsMap = this.getSongsMap();
    const existing = songsMap[songId];
    if (!existing) {
      return null;
    }

    const updatedSong: Song = {
      ...existing.song,
      album: extra.album || existing.song.album,
      length: extra.length || existing.song.length,
      artwork_src: extra.artwork_src || existing.song.artwork_src,
      artwork_sm_src: extra.artwork_sm_src || existing.song.artwork_sm_src,
      preview_src: extra.preview_src || existing.song.preview_src,
    };

    songsMap[songId] = {
      ...existing,
      song: updatedSong,
    };
    this.saveSongsMap(songsMap);
    return updatedSong;
  },

  getUserStats(): UserStatsResource {
    const reactionsMap = this.getReactionsMap();
    const reactionsCount = Object.values(reactionsMap).filter(r => r.rate > 0).length;
    const favoritesCount = this.getFavoriteEntries().length;

    return {
      data: {
        reactions: reactionsCount,
        favorites: favoritesCount,
      },
      current_reaction: null,
    };
  },

  getSongResource(songId: string): SongResource {
    const songsMap = this.getSongsMap();
    const record = songsMap[songId];
    const song = record?.song ?? getEmptySong(songId);
    const reactionRate = this.getSongReaction(songId);
    const favorite = this.getFavoriteEntries().find(f => f.song_id === songId) ?? null;

    return {
      data: song,
      stats: {
        likes: reactionRate > 0 ? '1' : '0',
        first_played_at: record?.first_played_at ?? null,
      },
      current_user: {
        favorite_id: favorite?.id ?? null,
      },
    };
  },

  getHistoryCollection(page: number): HistoryCollection {
    const songsMap = this.getSongsMap();
    const entries = this.getHistoryEntries();
    const resolved: History[] = entries
      .map(entry => {
        const song = songsMap[entry.song_id]?.song;
        if (!song) return null;
        return { played_at: entry.played_at, song };
      })
      .filter((item): item is History => item !== null);

    const paginated = paginate(resolved, page);
    const now = nowSeconds();
    const fromDate = resolved.length > 0 ? resolved[resolved.length - 1]!.played_at : now;
    const toDate = resolved.length > 0 ? resolved[0]!.played_at : now;

    return {
      ...paginated,
      date_range: {
        from_date: fromDate,
        to_date: toDate,
      },
    };
  },

  getFavoritesCollection(page: number): UserFavoritesCollection {
    const songsMap = this.getSongsMap();
    const entries = this.getFavoriteEntries();
    const resolved = entries
      .map(entry => {
        const song = songsMap[entry.song_id]?.song;
        if (!song) return null;
        return {
          id: entry.id,
          song,
          created_at: entry.created_at,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return paginate(resolved, page);
  },

  addFavorite(songId: string): { result: string } {
    if (!songId || songId === STREAM_PLACEHOLDER_ID) {
      return { result: 'ok' };
    }

    const entries = this.getFavoriteEntries();
    if (entries.some(f => f.song_id === songId)) {
      return { result: 'ok' };
    }

    const nextId = readJson<number>(KEYS.nextFavoriteId, 1);
    entries.unshift({
      id: nextId,
      song_id: songId,
      created_at: nowSeconds(),
    });
    writeJson(KEYS.nextFavoriteId, nextId + 1);
    this.saveFavoriteEntries(entries);
    return { result: 'ok' };
  },

  deleteFavorite(id: number): { result: string } {
    const entries = this.getFavoriteEntries().filter(f => f.id !== id);
    this.saveFavoriteEntries(entries);
    return { result: 'ok' };
  },

  deleteFavorites(ids: number[]): { result: string } {
    const removeSet = new Set(ids);
    const entries = this.getFavoriteEntries().filter(f => !removeSet.has(f.id));
    this.saveFavoriteEntries(entries);
    return { result: 'ok' };
  },

  exportFavoritesCsv(): { link: string } {
    const songsMap = this.getSongsMap();
    const entries = this.getFavoriteEntries();
    const lines = ['Artist,Title,Album,Added At'];

    for (const entry of entries) {
      const song = songsMap[entry.song_id]?.song;
      if (!song) continue;
      const addedIso = new Date(entry.created_at * 1000).toISOString();
      lines.push(
        [
          escapeCsvCell(song.artist),
          escapeCsvCell(song.title),
          escapeCsvCell(song.album),
          escapeCsvCell(addedIso),
        ].join(','),
      );
    }

    const csv = `\uFEFF${lines.join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    if (lastExportBlobUrl) {
      URL.revokeObjectURL(lastExportBlobUrl);
    }
    lastExportBlobUrl = URL.createObjectURL(blob);
    return { link: lastExportBlobUrl };
  },

  getRatingsCollection(page: number, range: RatingsRange): RatingsCollection {
    const songsMap = this.getSongsMap();
    const reactionsMap = this.getReactionsMap();
    const history = this.getHistoryEntries();
    const now = nowSeconds();

    let cutoff = 0;
    if (range === RatingsRange.WEEKLY) {
      cutoff = now - 7 * 24 * 60 * 60;
    } else if (range === RatingsRange.MONTHLY) {
      cutoff = now - 30 * 24 * 60 * 60;
    }

    const playCounts = new Map<string, number>();
    for (const entry of history) {
      if (cutoff > 0 && entry.played_at < cutoff) continue;
      playCounts.set(entry.song_id, (playCounts.get(entry.song_id) ?? 0) + 1);
    }

    const ratedIds = new Set<string>([...Object.keys(reactionsMap), ...playCounts.keys()]);
    const items: Rating[] = [];

    for (const songId of ratedIds) {
      const record = songsMap[songId];
      if (!record) continue;

      const reactionEntry = reactionsMap[songId];
      const hasReactionInRange =
        Boolean(reactionEntry && reactionEntry.rate > 0) &&
        (cutoff === 0 || (reactionEntry?.updated_at ?? 0) >= cutoff);
      const playsInRange = playCounts.get(songId) ?? 0;

      if (!hasReactionInRange && playsInRange === 0) continue;

      const score = (hasReactionInRange ? reactionEntry!.rate : 0) + playsInRange;
      items.push({
        song: record.song,
        likes: score,
      });
    }

    items.sort((a, b) => b.likes - a.likes || a.song.artist.localeCompare(b.song.artist));
    return paginate(items, page);
  },

  getNewsCollection(page: number): NewsCollection {
    return paginate(LOCAL_NEWS_ITEMS, page, 1);
  },

  getLatestNews(): { data: News } {
    return { data: LOCAL_NEWS_ITEMS[0]! };
  },
};
