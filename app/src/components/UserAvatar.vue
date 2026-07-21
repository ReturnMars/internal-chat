<script setup lang="ts">
import { computed } from "vue";

import { avatarTone, initials } from "@/lib/format";

const props = withDefaults(
  defineProps<{
    id: string;
    name: string;
    size?: "sm" | "md" | "lg";
    online?: boolean;
    status?: "connected" | "connecting" | "failed" | "waiting" | "me" | "none";
  }>(),
  {
    size: "md",
    online: false,
    status: "none",
  },
);

const tone = computed(() => avatarTone(props.id || props.name));
const label = computed(() => initials(props.name, props.id.slice(0, 1) || "?"));

const sizeClass = computed(() => {
  if (props.size === "sm") return "size-8 text-xs";
  if (props.size === "lg") return "size-12 text-base";
  return "size-10 text-sm";
});

const dotClass = computed(() => {
  switch (props.status) {
    case "me":
    case "connected":
      return "bg-success";
    case "failed":
      return "bg-destructive";
    case "connecting":
      return "bg-warning animate-pulse";
    case "waiting":
      return "bg-muted-foreground/50";
    default:
      return props.online ? "bg-success" : "bg-muted-foreground/40";
  }
});
</script>

<template>
  <div class="relative shrink-0">
    <div
      class="grid place-items-center rounded-full font-semibold shadow-inner ring-2 ring-background"
      :class="sizeClass"
      :style="{ background: tone.bg, color: tone.fg }"
    >
      {{ label }}
    </div>
    <span
      v-if="status !== 'none'"
      class="absolute bottom-0 right-0 size-2.5 rounded-full ring-2 ring-background"
      :class="dotClass"
    />
  </div>
</template>
