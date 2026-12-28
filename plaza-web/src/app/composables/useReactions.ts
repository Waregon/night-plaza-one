import { computed, ref, watch } from 'vue';
import { useNowPlayingStatus } from '@app/composables/player/useNowPlayingStatus.ts';
import { useLocalStorage } from '@vueuse/core';

interface UserReaction {
  rate: number;
  songId: string | null;
}

interface StoredReactionEntry {
  rate: number;
  updated_at: number;
}

const reaction = useLocalStorage<UserReaction>('user_reaction', {
  rate: 0,
  songId: null,
});

const reactionsMap = useLocalStorage<Record<string, StoredReactionEntry>>('npo_reactions', {});
const initialized = ref(false);

export function useReactions() {
  const { song } = useNowPlayingStatus();

  const syncFromMap = (songId: string): void => {
    if (!songId) return;
    const storedRate = reactionsMap.value[songId]?.rate ?? 0;
    reaction.value.rate = storedRate;
    reaction.value.songId = songId;
  };

  if (!initialized.value) {
    initialized.value = true;
    watch(
      () => song.id,
      id => {
        if (id) {
          syncFromMap(id);
        }
      },
      { immediate: true },
    );
  }

  const isCurrent = computed(() => reaction.value.songId === song.id);

  const setReaction = (newReaction: number): void => {
    const normalized = newReaction === 1 || newReaction === 2 ? newReaction : 0;
    reaction.value.rate = normalized;
    reaction.value.songId = song.id;

    if (!song.id || song.id === 'stream-live') {
      return;
    }

    const nextMap = { ...reactionsMap.value };
    if (normalized === 0) {
      delete nextMap[song.id];
    } else {
      nextMap[song.id] = {
        rate: normalized,
        updated_at: Math.floor(Date.now() / 1000),
      };
    }
    reactionsMap.value = nextMap;
  };

  const resetReaction = (): void => {
    reaction.value.rate = 0;
    reaction.value.songId = null;
  };

  return {
    isCurrent,
    reaction,
    setReaction,
    resetReaction,
  };
}
