<template>
  <div class="m-bar">
    <div v-if="player.current" class="m-line">
      <div
        :style="{ width: `${Math.min(100, (player.progress / Math.max(player.duration, 1)) * 100)}%` }"
      />
    </div>
    <div v-if="player.current" class="m-now">
      <div class="m-open" @click="player.openFullscreen()">
        <img v-if="player.current.cover_url" :src="player.current.cover_url" alt="" />
        <div class="m-meta">
          <div class="ellipsis t-13 w-600">{{ player.current.title }}</div>
          <div class="ellipsis t-12 dim">
            <ArtistsLine :artists="player.current.artists" :limit="2" />
          </div>
        </div>
      </div>
      <button class="m-btn" aria-label="Предыдущий" @click="player.prev()">
        <Icon name="prev" :size="22" />
      </button>
      <button class="m-btn" aria-label="Пауза или играть" @click="player.toggle()">
        <Icon :name="player.isPlaying ? 'pause' : 'play'" :size="24" />
      </button>
      <button class="m-btn" aria-label="Следующий" @click="player.next(false)">
        <Icon name="next" :size="22" />
      </button>
    </div>
    <nav class="m-nav">
      <button
        v-for="item in items"
        :key="item.to"
        :class="{ on: route.path === item.to }"
        @click="router.push(item.to)"
      >
        <Icon :name="item.icon" :size="21" />
        <span>{{ item.label }}</span>
      </button>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { invoke } from "@tauri-apps/api/core";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { Notify } from "quasar";
import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ArtistsLine from "@/components/ArtistsLine.vue";
import Icon from "@/components/Icon.vue";
import { bindAndroidMedia } from "@/lib/androidMedia";
import { ensureAiArtists, isAiArtist } from "@/lib/aiTag";
import { useLibraryStore } from "@/stores/library";
import { usePanelsStore } from "@/stores/panels";
import { usePlayerStore } from "@/stores/player/index";
import { useUiStore } from "@/stores/ui/index";

const route = useRoute();
const router = useRouter();
const player = usePlayerStore();
const library = useLibraryStore();
const ui = useUiStore();
const panels = usePanelsStore();

bindAndroidMedia();

// «Назад»: закрыть то, что открыто, потом на прошлый экран,
// с главного выход только по двойному жесту
let lastBack = 0;
let backListener: { unregister: () => Promise<void> } | null = null;

function onBack() {
  if (player.showLyrics) player.toggleLyrics();
  else if (player.fullscreen) player.closeFullscreen();
  else if (panels.queueOpen) panels.queueOpen = false;
  else if (route.path !== "/") {
    if (window.history.state?.back) router.back();
    else void router.push("/");
  } else if (Date.now() - lastBack < 2000) void invoke("quit_app");
  else {
    lastBack = Date.now();
    Notify.create({ message: "Проведите ещё раз, чтобы выйти", timeout: 1800 });
  }
}

onMounted(async () => {
  backListener = await onBackButtonPress(onBack);
});
onBeforeUnmount(() => void backListener?.unregister());

// на ПК это делает PlayerBar, которого на телефоне нет:
// без bind() не обновляются позиция и состояние плеера
onMounted(() => {
  player.bind();
  void library.init();
});

const artistId = computed(() => player.current?.artists?.[0]?.id ?? null);
const isAi = computed(() => isAiArtist(artistId.value));
const skipped = new Set<string>();

watch(
  () => player.current?.id,
  () => {
    if (artistId.value) ensureAiArtists([artistId.value]);
  },
  { immediate: true },
);

watch(
  () => [player.current?.id ?? null, isAi.value] as const,
  ([id, ai]) => {
    const action = ui.settings.aiTrackAction;
    if (!id || !ai || action === "none" || skipped.has(id)) return;
    skipped.add(id);
    if (action === "dislike") void player.dislike();
    else void player.next(true);
  },
);

const items = [
  { to: "/", label: "Главное", icon: "home" },
  { to: "/search", label: "Поиск", icon: "search" },
  { to: "/wave", label: "Волна", icon: "wave" },
  { to: "/liked", label: "Любимое", icon: "heart" },
  { to: "/playlists", label: "Коллекция", icon: "library" },
];
</script>

<style scoped>
.m-line { height: 3px; background: var(--line); }
.m-line div { height: 100%; background: var(--accent, #fa2d48); }
.m-bar { padding-bottom: env(safe-area-inset-bottom, 0px); }
.m-now { display: flex; align-items: center; gap: 4px; padding: 8px 10px; }
.m-open { display: flex; flex: 1; min-width: 0; align-items: center; gap: 10px; }
.m-open img { width: 44px; height: 44px; border-radius: 8px; }
.m-meta { min-width: 0; flex: 1; }
.m-btn, .m-nav button {
  border: 0; background: transparent; color: inherit; cursor: pointer;
}
.m-btn { width: 44px; height: 44px; }
.m-nav { display: flex; border-top: 1px solid var(--line); }
.m-nav button {
  display: flex; flex: 1; flex-direction: column; align-items: center;
  gap: 2px; padding: 8px 0; font-size: 10px; opacity: 0.6;
}
.m-nav button.on { opacity: 1; color: var(--accent, #fa2d48); }
</style>
