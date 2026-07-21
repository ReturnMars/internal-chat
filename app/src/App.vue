<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Paperclip, Pencil, Send, Users, Wifi, WifiOff, X } from "@lucide/vue";

import ChatTranscript from "@/components/ChatTranscript.vue";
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
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { usePeers } from "@/composables/usePeers";
import { useSignaling } from "@/composables/useSignaling";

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

const progressPercent = computed(() => {
  if (!transfer.value?.total) return 0;
  return Math.round((transfer.value.sent / transfer.value.total) * 100);
});

const receivePercent = computed(() => {
  if (!incomingProgress.value?.total) return 0;
  return Math.round((incomingProgress.value.received / incomingProgress.value.total) * 100);
});

const connectedUsers = computed(() =>
  signaling.users.value.filter(
    (user) => user.id !== signaling.meId.value && connectedIds.value.includes(user.id),
  ),
);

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

function onMessageKeydown(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  submitMessage();
}

function saveNickname() {
  const value = [...nicknameDraft.value.trim()].slice(0, 10).join("");
  if (!value) return;
  nickname.value = value;
  localStorage.setItem("internal-chat:nickname", value);
  signaling.setNickname(value);
  nicknameOpen.value = false;
}

function chooseFile(file: File | undefined) {
  if (!file) return;
  uiError.value = null;
  if (connectedUsers.value.length === 0) {
    uiError.value = "还没有已连接的接收设备";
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
    class="relative flex h-dvh min-h-[32rem] overflow-hidden bg-background"
    @dragenter.prevent="dragging = true"
    @dragover.prevent
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <section class="flex min-w-0 flex-1 flex-col">
      <header
        class="flex h-16 shrink-0 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur sm:px-6"
      >
        <div
          class="grid size-9 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground"
        >
          发
        </div>
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-sm font-semibold sm:text-base">发个东西</h1>
          <div class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Wifi v-if="signaling.status.value === 'connected'" class="size-3.5 text-emerald-500" />
            <WifiOff v-else class="size-3.5" />
            <span>{{ statusLabel }}</span>
            <span v-if="roomId">· 房间 {{ roomId }}</span>
          </div>
        </div>
        <Button
          v-if="signaling.status.value === 'disconnected' && webRtcSupported"
          variant="outline"
          size="sm"
          @click="retry"
        >
          重连
        </Button>
        <Button variant="ghost" size="icon" title="设置昵称" @click="nicknameOpen = true">
          <Pencil class="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="lg:hidden"
          title="在线设备"
          @click="usersOpen = true"
        >
          <Users class="size-5" />
        </Button>
      </header>

      <div
        v-if="!webRtcSupported"
        class="border-b bg-destructive/10 px-4 py-2 text-center text-sm text-destructive"
      >
        当前浏览器不支持 WebRTC，请使用最新版 Chrome、Edge、Firefox 或 Safari。
      </div>
      <button
        v-if="uiError"
        type="button"
        class="flex items-center justify-center gap-2 border-b bg-amber-50 px-4 py-2 text-sm text-amber-900"
        @click="uiError = null"
      >
        {{ uiError }} <X class="size-3.5" />
      </button>

      <ChatTranscript :messages="messages" :display-name="displayName" />

      <div class="shrink-0 border-t bg-background px-3 py-3 sm:px-6 sm:py-4" @paste="onPaste">
        <div
          class="mx-auto flex max-w-4xl items-end gap-2 rounded-2xl border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/30"
        >
          <input ref="fileInput" type="file" class="hidden" @change="onFileChange" />
          <Button
            variant="ghost"
            size="icon"
            title="发送文件"
            :disabled="connectedIds.length === 0"
            @click="fileInput?.click()"
          >
            <Paperclip class="size-5" />
          </Button>
          <Textarea
            v-model="message"
            class="max-h-36 min-h-10 resize-none border-0 px-2 py-2 shadow-none focus-visible:ring-0"
            placeholder="输入消息，Enter 发送，Shift + Enter 换行"
            :disabled="signaling.status.value !== 'connected'"
            @keydown="onMessageKeydown"
          />
          <Button
            size="icon"
            title="发送消息"
            :disabled="!message.trim() || connectedIds.length === 0"
            @click="submitMessage"
          >
            <Send class="size-4" />
          </Button>
        </div>
        <p class="mx-auto mt-2 max-w-4xl px-1 text-xs text-muted-foreground">
          可拖入文件或粘贴剪贴板图片；内容通过 WebRTC 传输。
        </p>
      </div>
    </section>

    <div
      class="fixed inset-0 z-30 bg-black/35 transition-opacity lg:hidden"
      :class="usersOpen ? 'opacity-100' : 'pointer-events-none opacity-0'"
      @click="usersOpen = false"
    />
    <div
      class="fixed inset-y-0 right-0 z-40 transition-transform lg:static lg:z-auto lg:translate-x-0"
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
      />
    </div>

    <div
      v-if="dragging"
      class="pointer-events-none absolute inset-3 z-50 grid place-items-center rounded-3xl border-2 border-dashed border-primary bg-background/90 backdrop-blur"
    >
      <div class="text-center">
        <Paperclip class="mx-auto mb-3 size-8" />
        <p class="text-lg font-semibold">松开发送文件</p>
      </div>
    </div>
  </main>

  <Dialog
    :open="roomPasswordOpen"
    @update:open="(open) => (!open && !roomId ? (roomPasswordOpen = false) : undefined)"
  >
    <DialogContent>
      <DialogHeader>
        <DialogTitle>进入房间 {{ roomId }}</DialogTitle>
        <DialogDescription
          >请输入房间密码。密码只用于本次连接，不会保存在浏览器中。</DialogDescription
        >
      </DialogHeader>
      <Input
        v-model="password"
        type="password"
        autocomplete="current-password"
        placeholder="房间密码"
        @keyup.enter="connect"
      />
      <p v-if="passwordError" class="text-sm text-destructive">密码错误或房间不存在，请重试。</p>
      <DialogFooter>
        <Button :disabled="!password" @click="connect">进入房间</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog v-model:open="nicknameOpen">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>设置设备昵称</DialogTitle>
        <DialogDescription>昵称用于帮助其他设备认出你，最多 10 个字符。</DialogDescription>
      </DialogHeader>
      <Input
        v-model="nicknameDraft"
        maxlength="10"
        placeholder="例如：我的 MacBook"
        @keyup.enter="saveNickname"
      />
      <DialogFooter>
        <Button variant="outline" @click="nicknameOpen = false">取消</Button>
        <Button :disabled="!nicknameDraft.trim()" @click="saveNickname">保存</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog v-model:open="recipientDialogOpen">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>选择接收设备</DialogTitle>
        <DialogDescription class="truncate">{{ pendingFile?.name }}</DialogDescription>
      </DialogHeader>
      <div class="max-h-72 space-y-2 overflow-y-auto">
        <label
          v-for="user in connectedUsers"
          :key="user.id"
          class="flex cursor-pointer items-center gap-3 rounded-xl border p-3 hover:bg-muted"
        >
          <Checkbox
            :model-value="selectedRecipientIds.includes(user.id)"
            @update:model-value="toggleRecipient(user.id, $event === true)"
          />
          <span class="min-w-0 truncate text-sm font-medium">{{
            user.nickname || user.id.slice(0, 8)
          }}</span>
        </label>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="recipientDialogOpen = false">取消</Button>
        <Button :disabled="selectedRecipientIds.length === 0" @click="confirmFileSend">发送</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog :open="Boolean(transfer)">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>正在发送文件</DialogTitle>
        <DialogDescription
          >{{ transfer?.name }} · {{ displayName(transfer?.peerId || "") }}</DialogDescription
        >
      </DialogHeader>
      <Progress :model-value="progressPercent" />
      <p class="text-right text-sm text-muted-foreground">{{ progressPercent }}%</p>
      <DialogFooter>
        <Button variant="destructive" @click="cancelTransfer">取消发送</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog :open="Boolean(incomingOffer)">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{{ displayName(incomingOffer?.peerId || "") }} 想发给你一个文件</DialogTitle>
        <DialogDescription
          >{{ incomingOffer?.offer.name }} · {{ incomingOffer?.offer.size }} 字节</DialogDescription
        >
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" @click="rejectIncoming">拒绝</Button>
        <Button @click="acceptIncoming">接收</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog :open="Boolean(incomingProgress)">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>正在接收文件</DialogTitle>
        <DialogDescription
          >来自 {{ displayName(incomingProgress?.peerId || "") }}</DialogDescription
        >
      </DialogHeader>
      <Progress :model-value="receivePercent" />
      <p class="text-right text-sm text-muted-foreground">{{ receivePercent }}%</p>
    </DialogContent>
  </Dialog>
</template>
