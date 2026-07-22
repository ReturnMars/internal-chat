<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Check, Copy, Download, FileText, Image as ImageIcon, RotateCcw, X } from "@lucide/vue";
import QRCode from "qrcode";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ChatItem, FileTransferStatus } from "@/composables/usePeers";
import { formatBytes, formatClock, formatSpeed } from "@/lib/format";
import { linkify } from "@/lib/linkify";

const props = defineProps<{
  messages: ChatItem[];
  displayName: (id: string) => string;
  readyCount?: number;
  /** When false, hide resend (e.g. another transfer is active). */
  canResend?: boolean;
}>();

const emit = defineEmits<{
  accept: [messageId: string];
  reject: [messageId: string];
  cancel: [messageId: string];
  resend: [messageId: string];
}>();

const end = ref<HTMLElement | null>(null);
const copiedId = ref<string | null>(null);
const pageUrlCopied = ref(false);
const pageQrDataUrl = ref("");
const qrPreviewOpen = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | null = null;
let pageUrlCopyTimer: ReturnType<typeof setTimeout> | null = null;

/** Live page URL for empty-state guidance — never hard-coded. */
const pageUrl = computed(() => {
  if (typeof window === "undefined") return "";
  return window.location.href;
});

watch(
  pageUrl,
  async (url) => {
    if (!url) {
      pageQrDataUrl.value = "";
      return;
    }
    try {
      // Ink modules on white — matches --ink; high-res for preview, scaled down in empty state.
      pageQrDataUrl.value = await QRCode.toDataURL(url, {
        width: 512,
        margin: 1,
        color: { dark: "#151b23", light: "#ffffff" },
        errorCorrectionLevel: "M",
      });
    } catch {
      pageQrDataUrl.value = "";
    }
  },
  { immediate: true },
);

const scrollKey = () =>
  props.messages
    .map((item) =>
      item.kind === "file" ? `${item.id}:${item.status}:${item.transferred}` : `${item.id}:text`,
    )
    .join("|");

watch(scrollKey, async () => {
  await nextTick();
  end.value?.scrollIntoView({ behavior: "smooth", block: "end" });
});

async function copy(id: string, text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copiedId.value = id;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copiedId.value = null;
    }, 1500);
  } catch {
    // Clipboard may be blocked; ignore.
  }
}

async function copyPageUrl() {
  if (!pageUrl.value) return;
  try {
    await navigator.clipboard.writeText(pageUrl.value);
    pageUrlCopied.value = true;
    if (pageUrlCopyTimer) clearTimeout(pageUrlCopyTimer);
    pageUrlCopyTimer = setTimeout(() => {
      pageUrlCopied.value = false;
    }, 1500);
  } catch {
    // Clipboard may be blocked; ignore.
  }
}

function isImage(mime: string, name: string) {
  return mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name);
}

function statusLabel(status: FileTransferStatus, own: boolean) {
  switch (status) {
    case "waiting":
      return "等待对方接收";
    case "pending":
      return "等待接收";
    case "transferring":
      return own ? "发送中" : "接收中";
    case "done":
      return own ? "已发送" : "已接收";
    case "rejected":
      return own ? "对方已拒绝" : "已拒绝";
    case "cancelled":
      return "已取消";
    case "failed":
      return "失败";
  }
}

function statusClass(status: FileTransferStatus) {
  switch (status) {
    case "done":
      return "text-success";
    case "rejected":
    case "failed":
    case "cancelled":
      return "text-destructive";
    case "transferring":
      return "text-primary";
    default:
      return "text-muted-foreground";
  }
}

function percent(message: Extract<ChatItem, { kind: "file" }>) {
  if (!message.size) return 0;
  return Math.min(100, Math.round((message.transferred / message.size) * 100));
}

function canResendMessage(message: Extract<ChatItem, { kind: "file" }>) {
  if (!message.own || !message.url) return false;
  if (props.canResend === false) return false;
  return (
    message.status === "done" ||
    message.status === "cancelled" ||
    message.status === "rejected" ||
    message.status === "failed"
  );
}
</script>

<template>
  <ScrollArea class="min-h-0 flex-1 bg-card">
    <div class="mx-auto flex min-h-full max-w-[680px] flex-col px-4 sm:px-6">
      <div
        v-if="messages.length === 0"
        class="flex flex-1 flex-col items-center justify-center py-12"
      >
        <div class="w-full max-w-sm text-center">
          <h2 class="text-[15px] font-medium leading-[22px] tracking-tight">点对点传输</h2>
          <p class="mt-2 text-[13px] leading-5 text-muted-foreground">
            同网设备打开本页即可互发文字与文件。内容经 WebRTC 直传，不经服务端。
          </p>
          <div
            class="mt-6 border-t border-border pt-5 text-left text-[12px] leading-5 text-muted-foreground"
          >
            <div class="flex gap-2">
              <span class="w-4 shrink-0 tabular-nums text-foreground/40">1</span>
              <div class="min-w-0 flex-1">
                <p>其他设备打开此地址</p>
                <!-- URL + QR as one quiet invite surface -->
                <div class="mt-1.5 overflow-hidden rounded-md border border-border">
                  <button
                    type="button"
                    class="flex w-full items-center gap-2 border-b border-border bg-muted/50 px-2.5 py-2 text-left transition hover:bg-accent/70"
                    :title="pageUrlCopied ? '已复制' : '点击复制'"
                    @click="copyPageUrl"
                  >
                    <span
                      class="min-w-0 flex-1 truncate font-mono-ui text-[12px] leading-4 text-foreground"
                      >{{ pageUrl }}</span
                    >
                    <span
                      class="inline-flex size-6 shrink-0 items-center justify-center"
                      :class="pageUrlCopied ? 'text-primary' : 'text-muted-foreground'"
                      aria-hidden="true"
                    >
                      <Check v-if="pageUrlCopied" class="size-3.5" />
                      <Copy v-else class="size-3.5" />
                    </span>
                  </button>
                  <button
                    v-if="pageQrDataUrl"
                    type="button"
                    class="flex w-full cursor-zoom-in items-center justify-center bg-card px-3 py-3 transition hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    title="点击放大"
                    aria-label="放大二维码"
                    @click="qrPreviewOpen = true"
                  >
                    <img
                      :src="pageQrDataUrl"
                      alt="页面地址二维码"
                      class="pointer-events-none block size-[108px] opacity-[0.92]"
                      width="108"
                      height="108"
                      draggable="false"
                    />
                  </button>
                </div>
              </div>
            </div>
            <p class="mt-3.5 flex gap-2">
              <span class="w-4 shrink-0 tabular-nums text-foreground/40">2</span>
              右侧状态变为「就绪」
            </p>
            <p class="mt-1.5 flex gap-2">
              <span class="w-4 shrink-0 tabular-nums text-foreground/40">3</span>
              发送文字或拖入文件
            </p>
          </div>
          <p
            v-if="(readyCount ?? 0) > 0"
            class="mt-5 inline-flex h-7 items-center gap-1.5 rounded-full border border-primary/20 bg-accent px-2.5 text-[12px] leading-4 text-accent-foreground"
          >
            <span class="brand-dot" />
            {{ readyCount }} 台就绪，可直接发送
          </p>
        </div>
      </div>

      <template v-else>
        <div class="min-h-3 flex-1" aria-hidden="true" />
        <div class="flex flex-col gap-4 pb-4 pt-2">
          <article
            v-for="message in messages"
            :key="message.id"
            class="group flex w-full flex-col gap-1"
            :class="message.own ? 'items-end' : 'items-start'"
          >
            <div class="flex h-4 items-center gap-2 text-[11px] leading-4 text-muted-foreground">
              <span>{{ message.own ? "本机" : displayName(message.from) }}</span>
              <span class="tabular-nums">{{ formatClock(message.createdAt) }}</span>
              <span
                v-if="message.kind === 'file' && message.own && message.peerId"
                class="truncate"
              >
                → {{ displayName(message.peerId) }}
              </span>
            </div>

            <div
              v-if="message.kind === 'text'"
              class="relative max-w-[min(100%,22rem)] rounded-md px-3 py-2 text-[13px] leading-5 sm:max-w-[26rem]"
              :class="
                message.own
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-background text-foreground'
              "
            >
              <p class="whitespace-pre-wrap break-words">
                <template v-for="(token, index) in linkify(message.text)" :key="index">
                  <a
                    v-if="token.kind === 'link'"
                    :href="token.value"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="underline underline-offset-2"
                    :class="
                      message.own ? 'decoration-white/40' : 'text-primary decoration-primary/40'
                    "
                    >{{ token.value }}</a
                  >
                  <template v-else>{{ token.value }}</template>
                </template>
              </p>
              <Button
                v-if="!message.own"
                variant="outline"
                size="icon-sm"
                class="absolute -right-9 top-1/2 hidden size-7 -translate-y-1/2 bg-card group-hover:inline-flex"
                :title="copiedId === message.id ? '已复制' : '复制'"
                @click="copy(message.id, message.text)"
              >
                <Check v-if="copiedId === message.id" class="size-3.5 text-success" />
                <Copy v-else class="size-3.5" />
              </Button>
            </div>

            <!-- File as message: status + progress + actions on the card -->
            <div
              v-else
              class="w-full max-w-[min(100%,22rem)] overflow-hidden rounded-md border border-border bg-background sm:max-w-[26rem]"
            >
              <a
                v-if="
                  message.url && isImage(message.mime, message.name) && message.status === 'done'
                "
                :href="message.url"
                target="_blank"
                class="block border-b border-border bg-muted/40"
              >
                <img
                  :src="message.url"
                  :alt="message.name"
                  class="max-h-56 w-full object-contain"
                />
              </a>

              <div class="px-3 py-2.5">
                <!-- Single compact row: icon · meta · actions -->
                <div class="flex items-center gap-2.5">
                  <div
                    class="grid size-8 shrink-0 place-items-center rounded bg-muted text-muted-foreground"
                  >
                    <ImageIcon v-if="isImage(message.mime, message.name)" class="size-4" />
                    <FileText v-else class="size-4" />
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-[13px] font-medium leading-5" :title="message.name">
                      {{ message.name }}
                    </p>
                    <p class="mt-0.5 text-[11px] leading-4">
                      <span class="text-muted-foreground">{{ formatBytes(message.size) }}</span>
                      <span class="text-muted-foreground"> · </span>
                      <span :class="statusClass(message.status)">
                        {{ statusLabel(message.status, message.own) }}
                      </span>
                      <template v-if="message.status === 'transferring'">
                        <span class="text-muted-foreground"> · </span>
                        <span class="tabular-nums text-muted-foreground"
                          >{{ percent(message) }}%</span
                        >
                      </template>
                    </p>
                  </div>
                  <div class="flex shrink-0 items-center gap-1">
                    <Button
                      v-if="message.status === 'waiting' || message.status === 'transferring'"
                      variant="outline"
                      size="sm"
                      class="h-7 px-2 text-[12px]"
                      @click="emit('cancel', message.id)"
                    >
                      <X class="size-3.5" />
                      取消
                    </Button>

                    <!-- Success: download primary, resend secondary (icon + tooltip) -->
                    <template v-else-if="message.status === 'done' && message.url">
                      <TooltipProvider :delay-duration="300">
                        <Tooltip>
                          <TooltipTrigger as-child>
                            <Button
                              variant="outline"
                              size="icon-sm"
                              as="a"
                              :href="message.url"
                              :download="message.name"
                              class="size-8"
                            >
                              <Download class="size-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">下载</TooltipContent>
                        </Tooltip>
                        <Tooltip v-if="canResendMessage(message)">
                          <TooltipTrigger as-child>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              class="size-8 text-muted-foreground"
                              @click="emit('resend', message.id)"
                            >
                              <RotateCcw class="size-3.5" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">再次发送</TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </template>

                    <!-- Non-success own files: only resend -->
                    <Button
                      v-else-if="canResendMessage(message)"
                      variant="outline"
                      size="sm"
                      class="h-7 px-2 text-[12px]"
                      title="再次发送"
                      @click="emit('resend', message.id)"
                    >
                      <RotateCcw class="size-3.5" />
                      再发
                    </Button>
                  </div>
                </div>

                <!-- Incoming offer: full-width actions below (balanced with card) -->
                <div v-if="message.status === 'pending'" class="mt-2.5 flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    class="h-8 flex-1 text-[12px]"
                    @click="emit('reject', message.id)"
                  >
                    <X class="size-3.5" />
                    拒绝
                  </Button>
                  <Button
                    size="sm"
                    class="h-8 flex-1 text-[12px]"
                    @click="emit('accept', message.id)"
                  >
                    <Download class="size-3.5" />
                    接收
                  </Button>
                </div>

                <!-- Progress + speed while bytes are moving -->
                <div v-if="message.status === 'transferring'" class="mt-2">
                  <div class="h-1 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      class="h-full rounded-full bg-primary transition-[width] duration-150 ease-linear"
                      :style="{ width: `${percent(message)}%` }"
                    />
                  </div>
                  <div
                    class="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono-ui text-muted-foreground tabular-nums"
                  >
                    <span
                      >{{ formatBytes(message.transferred) }} /
                      {{ formatBytes(message.size) }}</span
                    >
                    <span>
                      <template v-if="message.speedBps && message.speedBps > 0">
                        {{ formatSpeed(message.speedBps) }} ·
                      </template>
                      {{ percent(message) }}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </article>
          <div ref="end" class="h-px shrink-0" />
        </div>
      </template>
    </div>
  </ScrollArea>

  <Dialog v-model:open="qrPreviewOpen">
    <DialogContent class="gap-3 rounded-lg p-4 sm:max-w-[min(100%,20rem)] sm:p-5">
      <DialogHeader class="gap-1 space-y-0 pr-6 text-left">
        <DialogTitle class="text-[15px] font-medium leading-[22px]">扫码加入</DialogTitle>
        <DialogDescription class="truncate font-mono-ui text-[12px] leading-4">
          {{ pageUrl }}
        </DialogDescription>
      </DialogHeader>
      <div class="flex items-center justify-center rounded-md border border-border bg-white p-4">
        <img
          v-if="pageQrDataUrl"
          :src="pageQrDataUrl"
          alt="页面地址二维码（放大）"
          class="block size-[240px] max-w-full"
          width="240"
          height="240"
          draggable="false"
        />
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="h-8 w-full text-[12px]"
        @click="copyPageUrl"
      >
        <Check v-if="pageUrlCopied" class="size-3.5 text-primary" />
        <Copy v-else class="size-3.5" />
        {{ pageUrlCopied ? "已复制地址" : "复制地址" }}
      </Button>
    </DialogContent>
  </Dialog>
</template>
