<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { AlertTriangle, RefreshCw, Users, X } from "@lucide/vue";

import logoUrl from "@/assets/logo.svg";
import ChatTranscript from "@/components/ChatTranscript.vue";
import MessageComposer from "@/components/MessageComposer.vue";
import OnlineUsers from "@/components/OnlineUsers.vue";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { usePeers } from "@/composables/usePeers";
import { useSignaling } from "@/composables/useSignaling";
import { roomIdFromPath } from "@/lib/routing";
import { formatBytes } from "@/lib/format";

const signaling = useSignaling();
const {
  peerStates,
  connectedIds,
  messages,
  transferError,
  fileBusy,
  sendText,
  sendFile,
  cancelTransfer,
  acceptIncoming,
  rejectIncoming,
  close: closePeers,
} = usePeers(signaling);

const message = ref("");
const nickname = ref(localStorage.getItem("internal-chat:nickname") ?? "");
const nicknameDraft = ref(nickname.value);
const nicknameOpen = ref(false);
const password = ref("");
const roomPasswordOpen = ref(false);
const passwordError = ref(false);
const usersOpen = ref(false);
const dragging = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const pendingFile = ref<File | null>(null);
const recipientDialogOpen = ref(false);
const selectedRecipientIds = ref<string[]>([]);
const uiError = ref<string | null>(null);
const webRtcSupported = "RTCPeerConnection" in window;

const roomId = roomIdFromPath(window.location.pathname, import.meta.env.BASE_URL);

const statusLabel = computed(() => {
  if (!webRtcSupported) return "不支持 WebRTC";
  if (signaling.status.value === "connected") return "已连接";
  if (signaling.status.value === "connecting" || signaling.status.value === "authenticating") {
    return "连接中";
  }
  return "已断开";
});

const connectedUsers = computed(() =>
  signaling.users.value.filter(
    (user) => user.id !== signaling.meId.value && connectedIds.value.includes(user.id),
  ),
);

const readyCount = computed(() => connectedUsers.value.length);

const statusTone = computed(() => {
  if (!webRtcSupported || signaling.status.value === "disconnected") return "danger" as const;
  if (signaling.status.value === "connected" && readyCount.value > 0) return "ok" as const;
  if (signaling.status.value === "connected") return "idle" as const;
  return "pending" as const;
});

const statusDot = computed(() => {
  if (statusTone.value === "danger") return "bg-destructive";
  if (statusTone.value === "ok") return "bg-primary";
  if (statusTone.value === "idle") return "bg-muted-foreground/50";
  return "bg-warning";
});

function displayName(id: string) {
  const user = signaling.users.value.find((candidate) => candidate.id === id);
  return user?.nickname || id.slice(0, 8);
}

function connect() {
  if (!webRtcSupported) return;
  passwordError.value = false;
  signaling.connect(roomId, roomId ? password.value : "");
  roomPasswordOpen.value = false;
}

function retry() {
  if (roomId) roomPasswordOpen.value = true;
  else connect();
}

function submitMessage() {
  if (!message.value.trim() || connectedIds.value.length === 0) return;
  sendText(message.value);
  message.value = "";
}

function saveNickname() {
  const value = [...nicknameDraft.value.trim()].slice(0, 10).join("");
  if (!value) return;
  nickname.value = value;
  localStorage.setItem("internal-chat:nickname", value);
  signaling.setNickname(value);
  nicknameOpen.value = false;
}

function openNickname() {
  nicknameDraft.value = nickname.value;
  nicknameOpen.value = true;
}

function chooseFile(file: File | undefined) {
  if (!file) return;
  uiError.value = null;
  if (connectedUsers.value.length === 0) {
    uiError.value = "无就绪设备";
    return;
  }
  pendingFile.value = file;
  selectedRecipientIds.value = connectedUsers.value.map((user) => user.id);
  if (connectedUsers.value.length === 1) void confirmFileSend();
  else recipientDialogOpen.value = true;
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  chooseFile(input.files?.item(0) ?? undefined);
  input.value = "";
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  chooseFile(event.dataTransfer?.files.item(0) ?? undefined);
}

function onPaste(event: ClipboardEvent) {
  const image = Array.from(event.clipboardData?.items ?? []).find((item) =>
    item.type.startsWith("image/"),
  );
  const blob = image?.getAsFile();
  if (!blob) return;
  event.preventDefault();
  chooseFile(new File([blob], `剪贴板图片-${Date.now()}.png`, { type: blob.type || "image/png" }));
}

function toggleRecipient(id: string, selected: boolean) {
  if (selected) selectedRecipientIds.value = [...new Set([...selectedRecipientIds.value, id])];
  else
    selectedRecipientIds.value = selectedRecipientIds.value.filter((candidate) => candidate !== id);
}

function selectAllRecipients() {
  selectedRecipientIds.value = connectedUsers.value.map((user) => user.id);
}

async function confirmFileSend() {
  const file = pendingFile.value;
  if (!file || selectedRecipientIds.value.length === 0) return;
  recipientDialogOpen.value = false;
  try {
    await sendFile(file, selectedRecipientIds.value);
    pendingFile.value = null;
  } catch {
    uiError.value = transferError.value || "发送失败";
  }
}

/** Resend a finished file message so newly joined peers can receive it. */
async function resendMessage(messageId: string) {
  if (fileBusy.value) {
    uiError.value = "当前有传输进行中，请稍后再发";
    return;
  }
  const item = messages.value.find((candidate) => candidate.id === messageId);
  if (!item || item.kind !== "file" || !item.own || !item.url) {
    uiError.value = "无法再次发送该文件";
    return;
  }
  try {
    const response = await fetch(item.url);
    const blob = await response.blob();
    const file = new File([blob], item.name, {
      type: item.mime || blob.type || "application/octet-stream",
    });
    chooseFile(file);
  } catch {
    uiError.value = "读取文件失败，无法再次发送";
  }
}

watch(signaling.status, (status) => {
  if (status === "connected" && nickname.value) signaling.setNickname(nickname.value);
});

watch(signaling.errorCode, (code) => {
  if (code === "room_auth_failed") {
    passwordError.value = true;
    roomPasswordOpen.value = true;
  } else if (code) {
    uiError.value = "连接失败";
  }
});

onMounted(() => {
  if (roomId) roomPasswordOpen.value = true;
  else connect();
});

onBeforeUnmount(() => {
  closePeers();
  signaling.close();
});
</script>

<template>
  <main
    class="relative flex h-dvh min-h-[32rem] overflow-hidden bg-card"
    @dragenter.prevent="dragging = true"
    @dragover.prevent
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <section class="flex min-w-0 flex-1 flex-col bg-card">
      <!-- Single-row 48px toolbar -->
      <header class="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4 sm:px-5">
        <div class="flex min-w-0 flex-1 items-center gap-3">
          <div class="flex shrink-0 items-center gap-2">
            <img :src="logoUrl" alt="" class="size-5 shrink-0" width="20" height="20" />
            <h1 class="text-[13px] font-medium leading-5 tracking-tight text-ink">发个东西</h1>
          </div>
          <span class="hidden h-3 w-px shrink-0 bg-border sm:block" aria-hidden="true" />
          <div class="flex min-w-0 items-center gap-2 text-[12px] leading-4 text-muted-foreground">
            <span class="inline-flex items-center gap-1.5">
              <span
                class="shrink-0 rounded-full"
                :class="statusTone === 'ok' ? 'brand-dot' : ['size-1.5', statusDot]"
              />
              <span class="tabular-nums">{{ statusLabel }}</span>
            </span>
            <span v-if="readyCount > 0" class="tabular-nums">· {{ readyCount }} 台就绪</span>
            <span
              v-if="roomId"
              class="font-mono-ui hidden max-w-[12rem] truncate sm:inline"
              :title="roomId"
            >
              · {{ roomId }}
            </span>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1">
          <Button
            v-if="signaling.status.value === 'disconnected' && webRtcSupported"
            variant="outline"
            size="sm"
            class="h-8 px-2.5 text-[12px]"
            @click="retry"
          >
            <RefreshCw class="size-3.5" />
            重连
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-8 max-w-[9rem] px-2.5 text-[12px] font-normal"
            :class="nickname ? 'text-foreground' : 'text-muted-foreground'"
            :title="nickname || '设置昵称'"
            @click="openNickname"
          >
            <span class="truncate">{{ nickname || "设置昵称" }}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            class="relative size-8 lg:hidden"
            title="设备"
            @click="usersOpen = true"
          >
            <Users class="size-4" />
            <span
              v-if="readyCount > 0"
              class="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-success"
            />
          </Button>
        </div>
      </header>

      <div
        v-if="!webRtcSupported"
        class="flex h-9 items-center justify-center gap-2 border-b border-border bg-muted px-4 text-[12px] leading-4 text-destructive"
      >
        <AlertTriangle class="size-3.5 shrink-0" />
        当前浏览器不支持 WebRTC
      </div>
      <button
        v-if="uiError"
        type="button"
        class="flex h-9 w-full items-center justify-center gap-2 border-b border-border bg-muted px-4 text-[12px] leading-4 text-foreground hover:bg-accent"
        @click="uiError = null"
      >
        <AlertTriangle class="size-3.5 shrink-0 text-warning" />
        <span>{{ uiError }}</span>
        <X class="size-3.5 shrink-0 text-muted-foreground" />
      </button>

      <ChatTranscript
        :messages="messages"
        :display-name="displayName"
        :ready-count="readyCount"
        :can-resend="!fileBusy && readyCount > 0"
        @accept="acceptIncoming"
        @reject="rejectIncoming"
        @cancel="cancelTransfer"
        @resend="resendMessage"
      />

      <input ref="fileInput" type="file" class="hidden" @change="onFileChange" />

      <MessageComposer
        v-model="message"
        :disabled="signaling.status.value !== 'connected'"
        :can-send="connectedIds.length > 0"
        :can-attach="!fileBusy"
        :ready-count="readyCount"
        @send="submitMessage"
        @attach="fileInput?.click()"
        @paste="onPaste"
      />
    </section>

    <div
      class="fixed inset-0 z-30 bg-black/20 transition-opacity duration-200 lg:hidden"
      :class="usersOpen ? 'opacity-100' : 'pointer-events-none opacity-0'"
      @click="usersOpen = false"
    />
    <div
      class="fixed inset-y-0 right-0 z-40 transition-transform duration-200 ease-out lg:static lg:z-auto lg:translate-x-0"
      :class="usersOpen ? 'translate-x-0' : 'translate-x-full'"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        class="absolute right-2 top-2 z-10 size-8 lg:hidden"
        title="关闭"
        @click="usersOpen = false"
      >
        <X class="size-4" />
      </Button>
      <OnlineUsers
        :users="signaling.users.value"
        :me-id="signaling.meId.value"
        :peer-states="peerStates"
        :nickname="nickname"
      />
    </div>

    <div
      v-if="dragging"
      class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-card/90"
    >
      <div
        class="flex h-36 w-[min(100%-2rem,20rem)] items-center justify-center border border-dashed border-foreground/20"
      >
        <div class="text-center">
          <p class="text-[14px] font-medium leading-5">释放以发送</p>
          <p class="mt-1 text-[12px] leading-4 text-muted-foreground">
            {{ readyCount > 0 ? `${readyCount} 台就绪` : "需要就绪设备" }}
          </p>
        </div>
      </div>
    </div>
  </main>

  <Dialog
    :open="roomPasswordOpen"
    @update:open="(open) => (!open && !roomId ? (roomPasswordOpen = false) : undefined)"
  >
    <DialogContent class="gap-4 rounded-lg sm:max-w-sm" :show-close-button="!roomId">
      <DialogHeader class="gap-1.5 space-y-0">
        <DialogTitle class="text-[15px] font-medium leading-[22px]">进入房间</DialogTitle>
        <DialogDescription class="text-[13px] leading-5">
          <span class="font-mono-ui">{{ roomId }}</span>
          — 密码仅用于本次连接，不会保存在浏览器。
        </DialogDescription>
      </DialogHeader>
      <Input
        v-model="password"
        type="password"
        autocomplete="current-password"
        placeholder="房间密码"
        class="h-9 rounded-md text-[13px]"
        @keyup.enter="connect"
      />
      <p v-if="passwordError" class="text-[12px] leading-4 text-destructive">
        密码错误或房间不存在
      </p>
      <DialogFooter>
        <Button class="h-8 text-[13px]" :disabled="!password" @click="connect">进入</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog v-model:open="nicknameOpen">
    <DialogContent class="gap-4 rounded-lg sm:max-w-sm">
      <DialogHeader class="gap-1.5 space-y-0">
        <DialogTitle class="text-[15px] font-medium leading-[22px]">设备昵称</DialogTitle>
        <DialogDescription class="text-[13px] leading-5"
          >最多 10 个字符，便于对方识别。</DialogDescription
        >
      </DialogHeader>
      <Input
        v-model="nicknameDraft"
        maxlength="10"
        placeholder="例如 MacBook"
        class="h-9 rounded-md text-[13px]"
        @keyup.enter="saveNickname"
      />
      <DialogFooter class="gap-2">
        <Button variant="outline" class="h-8 text-[13px]" @click="nicknameOpen = false"
          >取消</Button
        >
        <Button class="h-8 text-[13px]" :disabled="!nicknameDraft.trim()" @click="saveNickname"
          >保存</Button
        >
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog v-model:open="recipientDialogOpen">
    <DialogContent class="gap-3 rounded-lg sm:max-w-sm sm:gap-4">
      <DialogHeader class="gap-1.5 space-y-0 pr-6 text-left">
        <DialogTitle class="text-[15px] font-medium leading-[22px]">选择接收设备</DialogTitle>
        <DialogDescription class="min-w-0 break-all text-[13px] leading-5 text-muted-foreground">
          {{ pendingFile?.name }}
          <span v-if="pendingFile" class="whitespace-nowrap">
            · {{ formatBytes(pendingFile.size) }}</span
          >
        </DialogDescription>
      </DialogHeader>
      <div
        class="flex h-5 items-center justify-between gap-2 text-[12px] leading-4 text-muted-foreground"
      >
        <span class="tabular-nums"
          >{{ selectedRecipientIds.length }} / {{ connectedUsers.length }}</span
        >
        <button
          type="button"
          class="shrink-0 text-primary hover:underline"
          @click="selectAllRecipients"
        >
          全选
        </button>
      </div>
      <div
        class="max-h-[min(16rem,40vh)] min-w-0 space-y-1 overflow-y-auto overflow-x-hidden scrollbar-thin"
      >
        <label
          v-for="user in connectedUsers"
          :key="user.id"
          class="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-md border border-transparent px-2 hover:bg-muted has-[[data-state=checked]]:border-border has-[[data-state=checked]]:bg-muted"
        >
          <Checkbox
            :model-value="selectedRecipientIds.includes(user.id)"
            @update:model-value="toggleRecipient(user.id, $event === true)"
          />
          <span class="min-w-0 flex-1 truncate text-[13px] font-medium leading-5">
            {{ user.nickname || user.id.slice(0, 8) }}
          </span>
        </label>
      </div>
      <!-- col-reverse: primary (发送) appears above 取消 on mobile; row: 取消 then 发送 on desktop -->
      <DialogFooter class="gap-2">
        <Button
          variant="outline"
          class="h-10 w-full text-[13px] sm:h-8 sm:w-auto"
          @click="recipientDialogOpen = false"
        >
          取消
        </Button>
        <Button
          class="h-10 w-full text-[13px] sm:h-8 sm:w-auto"
          :disabled="selectedRecipientIds.length === 0"
          @click="confirmFileSend"
        >
          发送 ({{ selectedRecipientIds.length }})
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
