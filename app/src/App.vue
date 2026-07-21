<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  AlertTriangle,
  KeyRound,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from "@lucide/vue";

import ChatTranscript from "@/components/ChatTranscript.vue";
import MessageComposer from "@/components/MessageComposer.vue";
import OnlineUsers from "@/components/OnlineUsers.vue";
import TransferDock from "@/components/TransferDock.vue";
import UserAvatar from "@/components/UserAvatar.vue";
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
import { formatBytes } from "@/lib/format";

const signaling = useSignaling();
const {
  peerStates,
  connectedIds,
  messages,
  incomingOffer,
  incomingProgress,
  transfer,
  transferError,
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

const roomId = (() => {
  const segment = window.location.pathname.split("/").filter(Boolean)[0];
  if (!segment) return null;
  try {
    return decodeURIComponent(segment).slice(0, 32) || null;
  } catch {
    return null;
  }
})();

const statusLabel = computed(() => {
  if (!webRtcSupported) return "浏览器不支持 WebRTC";
  if (signaling.status.value === "connected") return "信令已连接";
  if (signaling.status.value === "connecting" || signaling.status.value === "authenticating") {
    return "正在连接";
  }
  return "连接已断开";
});

const connectedUsers = computed(() =>
  signaling.users.value.filter(
    (user) => user.id !== signaling.meId.value && connectedIds.value.includes(user.id),
  ),
);

const readyCount = computed(() => connectedUsers.value.length);

const statusTone = computed(() => {
  if (!webRtcSupported || signaling.status.value === "disconnected") {
    return "danger" as const;
  }
  if (signaling.status.value === "connected" && readyCount.value > 0) return "ok" as const;
  if (signaling.status.value === "connected") return "idle" as const;
  return "pending" as const;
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
    uiError.value = "还没有已连接的接收设备，请等右侧设备显示「可发送」后再试。";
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
    uiError.value = transferError.value || "文件发送失败";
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
    uiError.value = "连接失败，请检查网络或服务状态";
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
    class="relative flex h-dvh min-h-[32rem] overflow-hidden"
    @dragenter.prevent="dragging = true"
    @dragover.prevent
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <section class="flex min-w-0 flex-1 flex-col">
      <!-- Header -->
      <header
        class="flex h-[4.25rem] shrink-0 items-center gap-3 border-b border-border/70 bg-card/75 px-3 backdrop-blur-xl sm:px-5"
      >
        <div class="flex min-w-0 flex-1 items-center gap-3">
          <div
            class="grid size-10 shrink-0 place-items-center rounded-2xl bg-primary text-sm font-bold text-primary-foreground shadow-md shadow-primary/25"
          >
            发
          </div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="truncate text-base font-semibold tracking-tight">发个东西</h1>
              <span
                v-if="roomId"
                class="hidden max-w-[10rem] truncate rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground sm:inline"
                :title="roomId"
              >
                房间 {{ roomId }}
              </span>
            </div>
            <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
                :class="{
                  'bg-success/12 text-success': statusTone === 'ok',
                  'bg-primary/10 text-primary': statusTone === 'idle',
                  'bg-warning/20 text-warning-foreground': statusTone === 'pending',
                  'bg-destructive/10 text-destructive': statusTone === 'danger',
                }"
              >
                <Wifi v-if="signaling.status.value === 'connected'" class="size-3" />
                <WifiOff v-else class="size-3" />
                {{ statusLabel }}
              </span>
              <span v-if="readyCount > 0" class="text-success"> · {{ readyCount }} 台可发送</span>
              <span v-else-if="signaling.status.value === 'connected'" class="hidden sm:inline">
                · 等待设备
              </span>
            </div>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            v-if="signaling.status.value === 'disconnected' && webRtcSupported"
            variant="outline"
            size="sm"
            class="hidden sm:inline-flex"
            @click="retry"
          >
            <RefreshCw class="size-3.5" />
            重连
          </Button>
          <Button
            v-else-if="signaling.status.value === 'disconnected' && webRtcSupported"
            variant="outline"
            size="icon-sm"
            title="重连"
            @click="retry"
          >
            <RefreshCw class="size-3.5" />
          </Button>

          <button
            type="button"
            class="hidden items-center gap-2 rounded-full border border-border/80 bg-background/80 py-1 pl-1 pr-3 text-left transition hover:bg-accent sm:inline-flex"
            title="设置昵称"
            @click="openNickname"
          >
            <UserAvatar
              :id="signaling.meId.value || 'me'"
              :name="nickname || '未命名'"
              size="sm"
              status="me"
            />
            <span class="max-w-24 truncate text-xs font-medium">
              {{ nickname || "设置昵称" }}
            </span>
            <Pencil class="size-3 text-muted-foreground" />
          </button>
          <Button
            variant="ghost"
            size="icon"
            class="sm:hidden"
            title="设置昵称"
            @click="openNickname"
          >
            <Pencil class="size-4" />
          </Button>

          <Button
            variant="outline"
            size="icon"
            class="relative lg:hidden"
            title="在线设备"
            @click="usersOpen = true"
          >
            <Users class="size-4" />
            <span
              v-if="readyCount > 0"
              class="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
            >
              {{ readyCount }}
            </span>
          </Button>
        </div>
      </header>

      <!-- Alerts -->
      <div
        v-if="!webRtcSupported"
        class="flex items-center justify-center gap-2 border-b border-destructive/20 bg-destructive/10 px-4 py-2.5 text-center text-sm text-destructive"
      >
        <AlertTriangle class="size-4 shrink-0" />
        当前浏览器不支持 WebRTC，请使用最新版 Chrome、Edge、Firefox 或 Safari。
      </div>
      <button
        v-if="uiError"
        type="button"
        class="flex items-center justify-center gap-2 border-b border-warning/30 bg-warning/15 px-4 py-2.5 text-sm text-warning-foreground transition hover:bg-warning/20"
        @click="uiError = null"
      >
        <AlertTriangle class="size-3.5 shrink-0" />
        <span>{{ uiError }}</span>
        <X class="size-3.5 shrink-0 opacity-70" />
      </button>

      <ChatTranscript :messages="messages" :display-name="displayName" :ready-count="readyCount" />

      <input ref="fileInput" type="file" class="hidden" @change="onFileChange" />
      <MessageComposer
        v-model="message"
        :disabled="signaling.status.value !== 'connected'"
        :can-send="connectedIds.length > 0"
        :ready-count="readyCount"
        @send="submitMessage"
        @attach="fileInput?.click()"
        @paste="onPaste"
      />
    </section>

    <!-- Mobile drawer backdrop -->
    <div
      class="fixed inset-0 z-30 bg-black/40 transition-opacity lg:hidden"
      :class="usersOpen ? 'opacity-100' : 'pointer-events-none opacity-0'"
      @click="usersOpen = false"
    />
    <div
      class="fixed inset-y-0 right-0 z-40 transition-transform duration-300 ease-out lg:static lg:z-auto lg:translate-x-0"
      :class="usersOpen ? 'translate-x-0' : 'translate-x-full'"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        class="absolute right-3 top-3 z-10 lg:hidden"
        title="关闭在线设备"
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

    <!-- Drag overlay -->
    <div
      v-if="dragging"
      class="pointer-events-none absolute inset-3 z-50 grid place-items-center rounded-3xl border-2 border-dashed border-primary bg-primary/8 backdrop-blur-sm"
    >
      <div class="text-center">
        <div
          class="mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30"
        >
          <span class="text-2xl font-bold">+</span>
        </div>
        <p class="text-lg font-semibold">松开发送文件</p>
        <p class="mt-1 text-sm text-muted-foreground">
          {{ readyCount > 0 ? `将发给 ${readyCount} 台可接收设备` : "需要至少一台已连接设备" }}
        </p>
      </div>
    </div>

    <!-- Transfer docks (non-blocking) -->
    <TransferDock
      v-if="transfer"
      mode="send"
      :name="transfer.name"
      :peer-label="displayName(transfer.peerId)"
      :current="transfer.sent"
      :total="transfer.total"
      cancellable
      @cancel="cancelTransfer"
    />
    <TransferDock
      v-else-if="incomingProgress"
      mode="receive"
      name="正在接收文件…"
      :peer-label="displayName(incomingProgress.peerId)"
      :current="incomingProgress.received"
      :total="incomingProgress.total"
    />
  </main>

  <!-- Room password -->
  <Dialog
    :open="roomPasswordOpen"
    @update:open="(open) => (!open && !roomId ? (roomPasswordOpen = false) : undefined)"
  >
    <DialogContent class="gap-5 rounded-2xl sm:max-w-md" :show-close-button="!roomId">
      <DialogHeader class="space-y-3">
        <div
          class="mx-auto grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary sm:mx-0"
        >
          <KeyRound class="size-5" />
        </div>
        <DialogTitle class="text-center sm:text-left">进入房间 {{ roomId }}</DialogTitle>
        <DialogDescription class="text-center sm:text-left">
          请输入房间密码。密码只用于本次连接，不会保存在浏览器中。
        </DialogDescription>
      </DialogHeader>
      <Input
        v-model="password"
        type="password"
        autocomplete="current-password"
        placeholder="房间密码"
        class="h-11 rounded-xl"
        @keyup.enter="connect"
      />
      <p v-if="passwordError" class="text-sm text-destructive">密码错误或房间不存在，请重试。</p>
      <DialogFooter>
        <Button class="w-full sm:w-auto" :disabled="!password" @click="connect">进入房间</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <!-- Nickname -->
  <Dialog v-model:open="nicknameOpen">
    <DialogContent class="gap-5 rounded-2xl sm:max-w-md">
      <DialogHeader class="space-y-3">
        <div class="flex items-center gap-3">
          <UserAvatar id="draft" :name="nicknameDraft || '未'" size="lg" status="me" />
          <div>
            <DialogTitle>设备昵称</DialogTitle>
            <DialogDescription class="mt-1"> 让其他设备认出你，最多 10 个字符。 </DialogDescription>
          </div>
        </div>
      </DialogHeader>
      <Input
        v-model="nicknameDraft"
        maxlength="10"
        placeholder="例如：我的 MacBook"
        class="h-11 rounded-xl"
        @keyup.enter="saveNickname"
      />
      <DialogFooter class="gap-2 sm:gap-2">
        <Button variant="outline" @click="nicknameOpen = false">取消</Button>
        <Button :disabled="!nicknameDraft.trim()" @click="saveNickname">保存</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <!-- Recipients -->
  <Dialog v-model:open="recipientDialogOpen">
    <DialogContent class="gap-5 rounded-2xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>选择接收设备</DialogTitle>
        <DialogDescription class="truncate">
          {{ pendingFile?.name }}
          <span v-if="pendingFile"> · {{ formatBytes(pendingFile.size) }}</span>
        </DialogDescription>
      </DialogHeader>
      <div class="flex items-center justify-between text-xs text-muted-foreground">
        <span>已选 {{ selectedRecipientIds.length }} / {{ connectedUsers.length }}</span>
        <button
          type="button"
          class="font-medium text-primary hover:underline"
          @click="selectAllRecipients"
        >
          全选
        </button>
      </div>
      <div class="max-h-72 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
        <label
          v-for="user in connectedUsers"
          :key="user.id"
          class="flex cursor-pointer items-center gap-3 rounded-2xl border border-border/80 p-3 transition hover:bg-accent/60 has-[[data-state=checked]]:border-primary/40 has-[[data-state=checked]]:bg-primary/5"
        >
          <Checkbox
            :model-value="selectedRecipientIds.includes(user.id)"
            @update:model-value="toggleRecipient(user.id, $event === true)"
          />
          <UserAvatar
            :id="user.id"
            :name="user.nickname || user.id.slice(0, 8)"
            size="sm"
            status="connected"
          />
          <span class="min-w-0 flex-1 truncate text-sm font-medium">
            {{ user.nickname || user.id.slice(0, 8) }}
          </span>
        </label>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="recipientDialogOpen = false">取消</Button>
        <Button :disabled="selectedRecipientIds.length === 0" @click="confirmFileSend">
          发送给 {{ selectedRecipientIds.length }} 台设备
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <!-- Incoming file offer -->
  <Dialog :open="Boolean(incomingOffer)">
    <DialogContent class="gap-5 rounded-2xl sm:max-w-md" :show-close-button="false">
      <DialogHeader class="space-y-3">
        <div class="flex items-center gap-3">
          <UserAvatar
            :id="incomingOffer?.peerId || 'peer'"
            :name="displayName(incomingOffer?.peerId || '')"
            size="lg"
            status="connected"
          />
          <div class="min-w-0">
            <DialogTitle class="leading-snug">
              {{ displayName(incomingOffer?.peerId || "") }} 想发给你文件
            </DialogTitle>
            <DialogDescription class="mt-1.5 break-all">
              {{ incomingOffer?.offer.name }}
              <span v-if="incomingOffer"> · {{ formatBytes(incomingOffer.offer.size) }}</span>
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>
      <div
        class="flex items-start gap-2 rounded-xl border border-border/70 bg-muted/40 px-3 py-2.5 text-xs leading-5 text-muted-foreground"
      >
        <ShieldCheck class="mt-0.5 size-3.5 shrink-0 text-success" />
        文件经 WebRTC 点对点传输，确认接收后才会开始下载到本机。
      </div>
      <DialogFooter class="gap-2 sm:gap-2">
        <Button variant="outline" @click="rejectIncoming">拒绝</Button>
        <Button @click="acceptIncoming">接收文件</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
