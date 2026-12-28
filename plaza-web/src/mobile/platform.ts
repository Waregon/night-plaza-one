import { ref, watch } from 'vue';
import { definePlatform } from '@app/platform/index.ts';
import { usePlayerPlayback } from '@app/composables/player/usePlayerPlayback.ts';
import { useNowPlayingStatus } from '@app/composables/player/useNowPlayingStatus.ts';
import { useSleepTimer } from '@app/composables/useSleepTimer.ts';
import { useAppSettings } from '@app/composables/useAppSettings.ts';
import { useBackgrounds } from '@app/composables/useBackgrounds.ts';
import { getThemeMetaColor } from '@app/utils/themes.ts';
import { useWindows } from '@app/composables/useWindows.ts';
import { useAuth } from '@app/composables/useAuth.ts';
import { setApiAdapter } from '@app/api/index.ts';
import {
  BackgroundType,
  PlayerState,
  type StatusResource,
  type UserLoginForm,
  type UserLoginResource,
} from '@app/types';
import { Native } from '@mobile/bridge/native.ts';
import { createLocalApiAdapter } from '@mobile/local/localApiAdapter.ts';
import { localStore, tracksMatch, type TrackMetadataInput } from '@mobile/local/localStore.ts';

const PUBLIC_STATUS_URL = 'https://api.plaza.one/v2/status';

const hostVersion = ref('');
const isFullscreen = ref(false);

const { state } = usePlayerPlayback();
const { setStatus, song: currentSong } = useNowPlayingStatus();
const { sleepTime } = useSleepTimer();
const { theme, language, lowQuality } = useAppSettings();
const { activeImage, backgroundType, isAnimationMode } = useBackgrounds();

function syncBackgroundNative(): void {
  const image = activeImage.value;
  if (backgroundType.value === BackgroundType.ANIMATION && !image) {
    Native.setBackground('solid');
    return;
  }

  // Static pictures render in the webview layer so tiling and transparent patterns work
  if (!isAnimationMode.value || !image) {
    Native.setBackground('solid');
    return;
  }

  Native.setBackground(image);
}

async function fetchPublicStatus(): Promise<StatusResource | null> {
  try {
    const res = await fetch(PUBLIC_STATUS_URL, { method: 'GET', credentials: 'omit' });
    if (!res.ok) return null;
    const data = (await res.json()) as StatusResource;
    return data?.song?.title ? data : null;
  } catch {
    return null;
  }
}

async function enrichFromPublicStatus(expectedArtist: string, expectedTitle: string, localSongId: string): Promise<void> {
  const status = await fetchPublicStatus();
  if (!status) return;

  if (!tracksMatch(expectedArtist, expectedTitle, status.song.artist, status.song.title)) {
    return;
  }

  const enriched = localStore.enrichTrackMetadata(localSongId, {
    album: status.song.album,
    length: status.song.length,
    artwork_src: status.song.artwork_src,
    artwork_sm_src: status.song.artwork_sm_src,
    preview_src: status.song.preview_src,
  });

  if (!enriched || currentSong.id !== localSongId) {
    return;
  }

  const localReaction = localStore.getSongReaction(localSongId);
  const now = Math.floor(Date.now() / 1000);
  const delay = Math.max(0, now - (status.updated_at || now));
  const position = status.song.length > 0 ? Math.min(status.position + delay, status.song.length) : 0;

  setStatus({
    song: enriched,
    listeners: status.listeners || 1,
    reactions: localReaction > 0 ? 1 : 0,
    position,
    updated_at: now,
  });
}

async function seedInitialStatusFromPublic(): Promise<void> {
  const status = await fetchPublicStatus();
  if (!status || currentSong.id !== 'stream-live') {
    return;
  }

  const { song } = localStore.recordPlayedTrack({
    artist: status.song.artist,
    title: status.song.title,
    album: status.song.album,
    length: status.song.length,
    artwork_src: status.song.artwork_src,
    artwork_sm_src: status.song.artwork_sm_src,
    preview_src: status.song.preview_src,
  });
  const localReaction = localStore.getSongReaction(song.id);
  const now = Math.floor(Date.now() / 1000);
  const delay = Math.max(0, now - (status.updated_at || now));
  const position = song.length > 0 ? Math.min(status.position + delay, song.length) : 0;

  setStatus({
    song,
    listeners: status.listeners || 1,
    reactions: localReaction > 0 ? 1 : 0,
    position,
    updated_at: now,
  });
}

function applyMetadata(input: TrackMetadataInput): void {
  if (!input?.title && !input?.artist) {
    return;
  }

  const { song } = localStore.recordPlayedTrack(input);
  const localReaction = localStore.getSongReaction(song.id);

  setStatus({
    song,
    listeners: 1,
    reactions: localReaction > 0 ? 1 : 0,
    position: 0,
    updated_at: Math.floor(Date.now() / 1000),
  });

  // Best-effort read-only enrichment for cover art, album, length, and 30s preview
  void enrichFromPublicStatus(song.artist, song.title, song.id);
}

function restoreLocalProfile(): void {
  const { user } = useAuth();
  user.value = localStore.getUser();
}

export default definePlatform({
  features: {
    visualizer: false,
    volume: false,
    hls: false,
    rememberMe: false,
    orientationOnlyResize: true,
    windowResize: false,
    localProfile: true,
  },
  hostVersion,
  audio: {
    play(): void {
      state.value = PlayerState.LOADING;
      sleepTime.value = 0;
      Native.playAudio();
    },
    stop(): void {
      Native.stopAudio();
      sleepTime.value = 0;
      state.value = PlayerState.IDLE;
    },
  },
  auth: {
    async login(_form: UserLoginForm): Promise<UserLoginResource> {
      const user = localStore.getUser();
      useAuth().user.value = user;
      return { data: user, token: 'local-mode' };
    },
    async restoreSession(): Promise<void> {
      restoreLocalProfile();
    },
    clearSession(): void {
      // Single-user local mode keeps the local profile active
      restoreLocalProfile();
    },
  },
  fullscreen: {
    supported: true,
    isFullscreen,
    toggle(): void {
      isFullscreen.value = !isFullscreen.value;
      Native.toggleFullscreen();
    },
  },
  install(): void {
    // Route API calls through local storage (with public read-only backgrounds/metadata)
    setApiAdapter(createLocalApiAdapter());

    // Seed local profile immediately so user/favorites windows are always available
    restoreLocalProfile();

    // Seed an immediate placeholder status so startup leaves Win.LOADING without a remote socket
    setStatus({
      song: localStore.getStreamPlaceholderSong(),
      listeners: 1,
      reactions: 0,
      position: 0,
      updated_at: Math.floor(Date.now() / 1000),
    });

    // Populate live cover/title/progress right away when online
    void seedInitialStatusFromPublic();

    Native.getAppVersion()
      .then(version => {
        hostVersion.value = version;
      })
      .catch(() => {});

    window.addEventListener('player:playing', ((e: CustomEvent) => {
      state.value = e.detail ? PlayerState.PLAYING : PlayerState.IDLE;
    }) as EventListener);

    window.addEventListener('player:buffering', (() => {
      state.value = PlayerState.LOADING;
    }) as EventListener);

    window.addEventListener('player:sleeptime', ((e: CustomEvent) => {
      sleepTime.value = e.detail;
    }) as EventListener);

    window.addEventListener('player:metadata', ((e: CustomEvent<TrackMetadataInput>) => {
      if (e.detail) {
        applyMetadata(e.detail);
      }
    }) as EventListener);

    watch(sleepTime, t => {
      Native.setSleepTimer(t);
    });

    watch(
      theme,
      value => {
        const color = getThemeMetaColor(value);
        if (color) {
          Native.setThemeColor(color);
        }
      },
      { immediate: true },
    );

    watch(lowQuality, value => {
      Native.setAudioQuality(value);
    });

    watch(language, value => {
      if (value) {
        Native.setLanguage(value);
      }
    });

    watch([activeImage, backgroundType], syncBackgroundNative, { immediate: true });

    window.addEventListener('app:start', syncBackgroundNative);

    const { openWindow, closeWindow } = useWindows();

    window.addEventListener('window:open', ((e: CustomEvent) => {
      openWindow(e.detail);
    }) as EventListener);

    window.addEventListener('window:close', ((e: CustomEvent) => {
      closeWindow(e.detail);
    }) as EventListener);
  },
});
