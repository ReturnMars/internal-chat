<script setup lang="ts">
import { computed } from "vue";
import { Link2, Smartphone, WifiOff } from "@lucide/vue";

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

function displayName(user: PublicUser) {
  if (user.id === props.meId) return props.nickname || user.nickname || "当前设备";
  return user.nickname || user.id.slice(0, 8);
}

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
      return "可发送";
    case "failed":
      return "连接失败";
    case "connecting":
      return "建立通道中";
    default:
      return "等待连接";
  }
}

function stateBadge(id: string) {
  switch (peerStatus(id)) {
    case "connected":
      return "bg-success/15 text-success";
    case "failed":
      return "bg-destructive/10 text-destructive";
    case "connecting":
      return "bg-warning/20 text-warning-foreground";
    default:
      return "bg-muted text-muted-foreground";
  }
}
</script>

<template>
  <aside
    class="flex h-full w-[min(100vw,20rem)] shrink-0 flex-col border-l border-sidebar-border bg-sidebar/95 text-sidebar-foreground shadow-xl backdrop-blur-md lg:w-80 lg:shadow-none"
  >
    <div class="border-b border-sidebar-border px-5 py-5">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 class="text-sm font-semibold tracking-tight">在线设备</h2>
          <p class="mt-1 text-xs leading-5 text-muted-foreground">
            文件只会发给你勾选的设备；文字会广播给所有已连接设备。
          </p>
        </div>
        <span
          class="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
        >
          <Link2 class="size-3" />
          {{ connectedCount }}/{{ others.length }}
        </span>
      </div>
    </div>

    <div class="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 scrollbar-thin">
      <div
        v-for="user in users"
        :key="user.id"
        class="group flex items-center gap-3 rounded-2xl border border-transparent px-3 py-3 transition-colors"
        :class="
          user.id === meId
            ? 'border-primary/15 bg-primary/5'
            : peerStatus(user.id) === 'connected'
              ? 'bg-sidebar-accent/70 hover:bg-sidebar-accent'
              : 'hover:bg-sidebar-accent/50'
        "
      >
        <UserAvatar
          :id="user.id"
          :name="displayName(user)"
          :status="user.id === meId ? 'me' : peerStatus(user.id)"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <p class="truncate text-sm font-medium">
              {{ displayName(user) }}
            </p>
            <span
              v-if="user.id === meId"
              class="shrink-0 rounded-md bg-primary/12 px-1.5 py-0.5 text-[10px] font-medium text-primary"
            >
              我
            </span>
          </div>
          <div class="mt-1 flex items-center gap-1.5">
            <span
              class="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium"
              :class="user.id === meId ? 'bg-success/15 text-success' : stateBadge(user.id)"
            >
              {{ user.id === meId ? "本机" : stateLabel(user.id) }}
            </span>
            <span v-if="user.id !== meId" class="truncate text-[11px] text-muted-foreground">
              {{ user.id.slice(0, 8) }}
            </span>
          </div>
        </div>
      </div>

      <div
        v-if="others.length === 0"
        class="mx-1 mt-4 rounded-2xl border border-dashed border-sidebar-border bg-sidebar-accent/40 px-4 py-10 text-center"
      >
        <div
          class="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-background text-muted-foreground shadow-sm"
        >
          <Smartphone class="size-5" />
        </div>
        <p class="text-sm font-medium">等待其他设备加入</p>
        <p class="mt-1.5 text-xs leading-5 text-muted-foreground">
          在同一网络打开本页面，或分享房间链接给对方。
        </p>
      </div>

      <div
        v-else-if="connectedCount === 0"
        class="mx-1 rounded-2xl border border-warning/30 bg-warning/10 px-3 py-3 text-xs leading-5 text-warning-foreground"
      >
        <div class="mb-1 flex items-center gap-1.5 font-medium">
          <WifiOff class="size-3.5" />
          尚未建立点对点通道
        </div>
        对方已在线，正在协商 WebRTC 连接。通常几秒内即可发送。
      </div>
    </div>

    <div
      class="border-t border-sidebar-border px-4 py-3 text-[11px] leading-4 text-muted-foreground"
    >
      内容经 WebRTC 点对点传输，默认不经过服务端存储。
    </div>
  </aside>
</template>
