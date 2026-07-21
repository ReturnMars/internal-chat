<script setup lang="ts">
import { computed } from "vue";
import { UserRound } from "@lucide/vue";

import type { PublicUser } from "@/lib/protocol";

const props = defineProps<{
  users: PublicUser[];
  meId: string;
  peerStates: Record<string, RTCPeerConnectionState | "disconnected">;
}>();

const others = computed(() => props.users.filter((user) => user.id !== props.meId));

function stateLabel(id: string) {
  const state = props.peerStates[id];
  if (state === "connected") return "已连接";
  if (state === "failed") return "连接失败";
  if (state === "connecting" || state === "new") return "连接中";
  return "等待连接";
}

function stateClass(id: string) {
  const state = props.peerStates[id];
  if (state === "connected") return "bg-emerald-500";
  if (state === "failed") return "bg-destructive";
  return "bg-amber-400";
}
</script>

<template>
  <aside class="flex h-full w-72 shrink-0 flex-col border-l bg-sidebar text-sidebar-foreground">
    <div class="border-b px-5 py-4">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold">在线设备</h2>
        <span class="rounded-full bg-sidebar-accent px-2 py-0.5 text-xs text-muted-foreground">
          {{ users.length }}
        </span>
      </div>
      <p class="mt-1 text-xs text-muted-foreground">文件只会发给你选中的设备</p>
    </div>

    <div class="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
      <div
        v-for="user in users"
        :key="user.id"
        class="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-sidebar-accent"
      >
        <div
          class="relative grid size-9 shrink-0 place-items-center rounded-full bg-sidebar-accent"
        >
          <UserRound class="size-4" />
          <span
            class="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-sidebar"
            :class="user.id === meId ? 'bg-emerald-500' : stateClass(user.id)"
          />
        </div>
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm font-medium">
            {{ user.nickname || user.id.slice(0, 8) }}
            <span v-if="user.id === meId" class="font-normal text-muted-foreground">（我）</span>
          </div>
          <div class="text-xs text-muted-foreground">
            {{ user.id === meId ? "当前设备" : stateLabel(user.id) }}
          </div>
        </div>
      </div>

      <div v-if="others.length === 0" class="px-3 py-10 text-center text-sm text-muted-foreground">
        暂无其他设备
      </div>
    </div>
  </aside>
</template>
