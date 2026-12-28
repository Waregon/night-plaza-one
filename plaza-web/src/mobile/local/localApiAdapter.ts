import { AxiosHeaders, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { RatingsRange } from '@app/types';
import { localStore } from '@mobile/local/localStore.ts';
import { useNowPlayingStatus } from '@app/composables/player/useNowPlayingStatus.ts';

function parseBody<T>(data: unknown): T {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as T;
    } catch {
      return {} as T;
    }
  }
  return (data ?? {}) as T;
}

function normalizePath(url?: string): string {
  if (!url) return '';
  return url.replace(/^\/+/, '').split('?')[0] ?? '';
}

function makeResponse(
  config: InternalAxiosRequestConfig,
  data: unknown,
  status = 200,
): AxiosResponse {
  return {
    data,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new AxiosHeaders(),
    config,
    request: {},
  };
}

async function dispatchLocalRequest(config: InternalAxiosRequestConfig): Promise<unknown> {
  const method = (config.method ?? 'get').toLowerCase();
  const path = normalizePath(config.url);
  const params = (config.params ?? {}) as Record<string, unknown>;
  const body = parseBody<Record<string, unknown>>(config.data);

  // Auth (single-user local mode)
  if (path === 'v2/auth/login' || path === 'v2/auth/token') {
    return { data: localStore.getUser(), token: 'local-mode' };
  }
  if (path === 'v2/auth/logout' || path === 'v2/auth/reset-password' || path === 'v2/auth/confirm-password') {
    return { result: 'ok' };
  }

  // User profile & stats
  if (path === 'v2/users/me' && method === 'get') {
    const { song } = useNowPlayingStatus();
    return {
      data: localStore.getUser(),
      current_reaction: localStore.getSongReaction(song.id),
    };
  }
  if (path === 'v2/users/me' && method === 'put') {
    const updated = localStore.updateUsername(String(body.username ?? ''));
    return {
      data: updated,
      current_reaction: null,
    };
  }
  if (path === 'v2/users/me' && method === 'delete') {
    return { result: 'ok' };
  }
  if (path === 'v2/users/me/stats' && method === 'get') {
    return localStore.getUserStats();
  }
  if (path === 'v2/users/me/password' && method === 'put') {
    return { result: 'ok' };
  }
  if (path === 'v2/users' && method === 'post') {
    return localStore.getUser();
  }

  // Favorites
  if (path === 'v2/users/me/favorites' && method === 'get') {
    return localStore.getFavoritesCollection(Number(params.page ?? 1));
  }
  if (path === 'v2/users/me/favorites' && method === 'post') {
    return localStore.addFavorite(String(body.song_id ?? ''));
  }
  if (path === 'v2/users/me/favorites' && method === 'delete') {
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    return localStore.deleteFavorites(ids);
  }
  const deleteFavMatch = path.match(/^v2\/users\/me\/favorites\/(\d+)$/);
  if (deleteFavMatch && method === 'delete') {
    return localStore.deleteFavorite(Number(deleteFavMatch[1]));
  }
  if (path === 'v2/users/me/favorites/export' && method === 'post') {
    return localStore.exportFavoritesCsv();
  }

  // Reactions (per-song local persistence)
  if (path === 'v2/reactions' && method === 'post') {
    const { song } = useNowPlayingStatus();
    const score = Number(body.reaction ?? 0);
    const localCount = localStore.setSongReaction(song.id, score);
    return { reactions: localCount };
  }

  // History
  if (path === 'v2/history' && method === 'get') {
    return localStore.getHistoryCollection(Number(params.page ?? 1));
  }

  // Ratings (personal local ranking)
  const ratingsMatch = path.match(/^v2\/ratings\/(overtime|weekly|monthly)$/);
  if (ratingsMatch && method === 'get') {
    return localStore.getRatingsCollection(
      Number(params.page ?? 1),
      ratingsMatch[1] as RatingsRange,
    );
  }

  // Song details
  const songMatch = path.match(/^v2\/songs\/(.+)$/);
  if (songMatch && method === 'get') {
    return localStore.getSongResource(decodeURIComponent(songMatch[1]!));
  }

  // News
  if (path === 'v2/news' && method === 'get') {
    return localStore.getNewsCollection(Number(params.page ?? 1));
  }
  if (path === 'v2/news/latest' && method === 'get') {
    return localStore.getLatestNews();
  }

  // Backgrounds (public animated backgrounds list with localStorage + bundled fallback)
  if (path === 'v2/backgrounds' && method === 'get') {
    return await localStore.fetchBackgrounds();
  }

  console.warn('[localApiAdapter] Unhandled request:', method.toUpperCase(), path);
  return {};
}

export function createLocalApiAdapter(): AxiosAdapter {
  return async config => {
    const result = await dispatchLocalRequest(config);
    return makeResponse(config, result, 200);
  };
}
