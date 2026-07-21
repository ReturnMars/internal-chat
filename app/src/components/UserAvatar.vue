<script setup lang="ts">
import { computed } from "vue";

import { avatarTone, initials } from "@/lib/format";

const props = withDefaults(
  defineProps<{
    id: string;
    name: string;
    size?: "sm" | "md" | "lg";
    status?: "connected" | "connecting" | "failed" | "waiting" | "me" | "none";
  }>(),
  {
    size: "md",
    status: "none",
  },
);

const tone = computed(() => avatarTone(props.id || props.name));
const label = computed(() => initials(props.name, props.id.slice(0, 1) || "?"));

const sizeClass = computed(() => {
  if (props.size === "sm") return "size-7 text-[11px]";
  if (props.size === "lg") return "size-10 text-[13px]";
  return "size-8 text-[12px]";
});

const isReady = computed(() => props.status === "me" || props.status === "connected");

const staticDotClass = computed(() => {
  switch (props.status) {
    case "failed":
      return "bg-destructive";
    case "connecting":
      return "bg-warning animate-pulse";
    case "waiting":
      return "bg-muted-foreground/40";
    default:
      return "bg-muted-foreground/40";
  }
});
</script>

<template>
  <!-- overflow-visible so ready-badge ping is not clipped by the avatar box -->
  <div class="relative inline-flex shrink-0 overflow-visible">
    <div
      class="grid place-items-center rounded-full font-medium leading-none"
      :class="sizeClass"
      :style="{ background: tone.bg, color: tone.fg }"
    >
      {{ label }}
    </div>

    <!-- Ready: brand pulse badge (no Tailwind ring — ring uses box-shadow and kills the glow) -->
    <span
      v-if="isReady"
      class="status-badge-ready absolute -bottom-0.5 -right-0.5"
      title="就绪"
      aria-label="就绪"
    />

    <span
      v-else-if="status !== 'none'"
      class="absolute -bottom-0.5 -right-0.5 size-2 rounded-full border-2 border-sidebar"
      :class="staticDotClass"
    />
  </div>
</template>
