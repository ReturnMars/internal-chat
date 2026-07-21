<script setup lang="ts">
import { computed } from "vue";

import UserAvatar from "@/components/UserAvatar.vue";
import type { PublicUser } from "@/lib/protocol";

const props = defineProps<{
  users: PublicUser[];
  meId: string;
  peerStates: Record<string, RTCPeerConnectionState | "disconnected">;
  nickname?: string;
}>();

const others = computed(() => props.users.filter((user) => user.id !== props.meId));
const connectedCount = computed(
  () => others.value.filter((user) => props.peerStates[user.id] === "connected").length,
);
const connectionFailed = computed(() =>
  others.value.some((user) => props.peerStates[user.id] === "failed"),
);

function peerStatus(id: string): "connected" | "connecting" | "failed" | "waiting" {
  const state = props.peerStates[id];
  if (state === "connected") return "connected";
  if (state === "failed") return "failed";
  if (state === "connecting" || state === "new" || state === "checking") return "connecting";
  return "waiting";
}

function stateLabel(id: string) {
  switch (peerStatus(id)) {
    case "connected":
      return "就绪";
    case "failed":
      return "失败";
    case "connecting":
      return "连接中";
    default:
      return "等待";
  }
}

function stateColor(id: string) {
  switch (peerStatus(id)) {
    case "connected":
      return "text-success";
    case "failed":
      return "text-destructive";
    case "connecting":
      return "text-warning";
    default:
      return "text-muted-foreground";
  }
}

/** Primary line: nickname if set, else short id. Local always "本机". */
function primaryName(user: PublicUser) {
  if (user.id === props.meId) return "本机";
  return user.nickname || user.id.slice(0, 8);
}

/** Secondary line under name. Avoid repeating the primary text. */
function secondaryLine(user: PublicUser) {
  if (user.id === props.meId) {
    const nick = props.nickname || user.nickname;
    return nick || "未设置昵称";
  }
  const status = stateLabel(user.id);
  if (user.nickname) return `${status} · ${user.id.slice(0, 8)}`;
  return status;
}
</script>

<template>
  <aside
    class="flex h-full w-[min(100vw,260px)] shrink-0 flex-col border-l border-sidebar-border bg-sidebar text-sidebar-foreground lg:w-[260px]"
  >
    <div
      class="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-sidebar-border px-4"
    >
      <div class="min-w-0">
        <h2 class="text-[13px] font-medium leading-5">设备</h2>
        <p class="text-[11px] leading-4 text-muted-foreground">WebRTC 直传 · 不经服务端</p>
      </div>
      <span class="font-mono-ui shrink-0 text-muted-foreground tabular-nums">
        {{ connectedCount }}/{{ others.length }}
      </span>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto overflow-x-visible py-1 scrollbar-thin">
      <div
        v-for="user in users"
        :key="user.id"
        class="flex h-14 items-center gap-2.5 overflow-visible px-3 hover:bg-sidebar-accent"
      >
        <UserAvatar
          :id="user.id"
          :name="primaryName(user)"
          size="sm"
          :status="user.id === meId ? 'me' : peerStatus(user.id)"
        />
        <div class="min-w-0 flex-1">
          <p class="truncate text-[13px] font-medium leading-5">
            {{ primaryName(user) }}
          </p>
          <p
            class="truncate text-[12px] leading-4"
            :class="user.id === meId ? 'text-muted-foreground' : stateColor(user.id)"
          >
            {{ secondaryLine(user) }}
          </p>
        </div>
      </div>

      <div v-if="others.length === 0" class="px-4 py-6 text-[12px] leading-5 text-muted-foreground">
        等待其他设备加入。同网打开本页，或分享房间链接。
      </div>

      <div
        v-else-if="connectedCount === 0"
        class="mx-3 my-2 px-2 py-2 text-[12px] leading-5 text-muted-foreground"
      >
        {{ connectionFailed ? "无法建立 P2P 直连，请更换网络后重试" : "对方在线，正在建立通道…" }}
      </div>
    </div>
  </aside>
</template>
