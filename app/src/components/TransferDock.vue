<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ArrowDownToLine, ArrowUpFromLine, X } from "@lucide/vue";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatBytes, formatEta, formatSpeed } from "@/lib/format";

const props = defineProps<{
  mode: "send" | "receive";
  name: string;
  peerLabel: string;
  current: number;
  total: number;
  cancellable?: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
}>();

const startedAt = ref(Date.now());
const lastSample = ref({ at: Date.now(), bytes: 0 });
const speed = ref(0);

watch(
  () => [props.current, props.total, props.name, props.mode] as const,
  ([current], [prevCurrent]) => {
    if (current < prevCurrent || current === 0) {
      startedAt.value = Date.now();
      lastSample.value = { at: Date.now(), bytes: current };
      speed.value = 0;
      return;
    }
    const now = Date.now();
    const dt = (now - lastSample.value.at) / 1000;
    if (dt >= 0.35) {
      const db = current - lastSample.value.bytes;
      if (db >= 0) speed.value = db / dt;
      lastSample.value = { at: now, bytes: current };
    }
  },
);

const percent = computed(() => {
  if (!props.total) return 0;
  return Math.min(100, Math.round((props.current / props.total) * 100));
});

const remaining = computed(() => Math.max(0, props.total - props.current));
</script>

<template>
  <div
    class="pointer-events-auto fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md overflow-hidden rounded-2xl border border-border/80 bg-card/95 shadow-2xl shadow-black/10 backdrop-blur-xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:left-auto sm:w-[22rem]"
    role="status"
    aria-live="polite"
  >
    <div class="h-1 bg-muted">
      <div
        class="h-full bg-primary transition-[width] duration-300 ease-out"
        :style="{ width: `${percent}%` }"
      />
    </div>
    <div class="flex items-start gap-3 p-4">
      <div
        class="grid size-11 shrink-0 place-items-center rounded-xl"
        :class="mode === 'send' ? 'bg-primary/12 text-primary' : 'bg-sky-500/12 text-sky-700'"
      >
        <ArrowUpFromLine v-if="mode === 'send'" class="size-5" />
        <ArrowDownToLine v-else class="size-5" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-semibold">
              {{ mode === "send" ? "正在发送" : "正在接收" }}
            </p>
            <p class="mt-0.5 truncate text-xs text-muted-foreground" :title="name">
              {{ name }}
            </p>
          </div>
          <Button
            v-if="cancellable"
            variant="ghost"
            size="icon-sm"
            class="shrink-0 text-muted-foreground"
            title="取消发送"
            @click="emit('cancel')"
          >
            <X class="size-4" />
          </Button>
        </div>
        <p class="mt-1 truncate text-xs text-muted-foreground">
          {{ mode === "send" ? "发往" : "来自" }} {{ peerLabel }}
        </p>
        <Progress :model-value="percent" class="mt-3 h-1.5" />
        <div
          class="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground"
        >
          <span>{{ percent }}% · {{ formatBytes(current) }} / {{ formatBytes(total) }}</span>
          <span>{{ formatSpeed(speed) }} · {{ formatEta(remaining, speed) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
