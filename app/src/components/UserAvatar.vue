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

const dotClass = computed(() => {
  switch (props.status) {
    case "me":
    case "connected":
      return "bg-success";
    case "failed":
      return "bg-destructive";
    case "connecting":
      return "bg-warning";
    case "waiting":
      return "bg-muted-foreground/40";
    default:
      return "bg-muted-foreground/40";
  }
});
</script>

<template>
  <div class="relative inline-flex shrink-0">
    <div
      class="grid place-items-center rounded-full font-medium leading-none"
      :class="sizeClass"
      :style="{ background: tone.bg, color: tone.fg }"
    >
      {{ label }}
    </div>
    <span
      v-if="status !== 'none'"
      class="absolute -bottom-px -right-px size-2 rounded-full ring-2 ring-card"
      :class="dotClass"
    />
  </div>
</template>
