<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { Check, Copy, Download, FileText, Image as ImageIcon, Link2, Sparkles } from "@lucide/vue";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ChatItem } from "@/composables/usePeers";
import { formatBytes, formatClock } from "@/lib/format";
import { linkify } from "@/lib/linkify";

const props = defineProps<{
  messages: ChatItem[];
  displayName: (id: string) => string;
  readyCount?: number;
}>();

const end = ref<HTMLElement | null>(null);
const copiedId = ref<string | null>(null);
let copyTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => props.messages.length,
  async () => {
    await nextTick();
    end.value?.scrollIntoView({ behavior: "smooth", block: "end" });
  },
);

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

function isImage(mime: string, name: string) {
  return mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name);
}
</script>

<template>
  <ScrollArea class="min-h-0 flex-1">
    <div class="mx-auto flex min-h-full max-w-3xl flex-col justify-end gap-4 px-4 py-6 sm:px-6">
      <div
        v-if="messages.length === 0"
        class="my-auto flex flex-col items-center px-2 py-12 text-center"
      >
        <div
          class="relative mb-6 grid size-16 place-items-center rounded-[1.35rem] bg-primary text-primary-foreground shadow-lg shadow-primary/25"
        >
          <Sparkles class="size-7" />
          <span
            class="absolute -right-1 -top-1 size-3 rounded-full bg-success ring-2 ring-background"
          />
        </div>
        <h2 class="text-xl font-semibold tracking-tight">准备好了，发点东西吧</h2>
        <p class="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
          无需安装、无需登录。文字会广播到频道内已连接设备；文件可选择一台或多台接收。
        </p>

        <ol class="mt-8 grid w-full max-w-lg gap-3 text-left sm:grid-cols-3">
          <li class="app-surface rounded-2xl p-3.5">
            <div
              class="mb-2 grid size-7 place-items-center rounded-lg bg-primary/10 text-xs font-bold text-primary"
            >
              1
            </div>
            <p class="text-sm font-medium">打开页面</p>
            <p class="mt-1 text-xs leading-5 text-muted-foreground">
              另一台设备用浏览器访问同一地址
            </p>
          </li>
          <li class="app-surface rounded-2xl p-3.5">
            <div
              class="mb-2 grid size-7 place-items-center rounded-lg bg-primary/10 text-xs font-bold text-primary"
            >
              2
            </div>
            <p class="text-sm font-medium">等待连接</p>
            <p class="mt-1 text-xs leading-5 text-muted-foreground">右侧出现设备并显示「可发送」</p>
          </li>
          <li class="app-surface rounded-2xl p-3.5">
            <div
              class="mb-2 grid size-7 place-items-center rounded-lg bg-primary/10 text-xs font-bold text-primary"
            >
              3
            </div>
            <p class="text-sm font-medium">发送内容</p>
            <p class="mt-1 text-xs leading-5 text-muted-foreground">输入文字、拖入文件或粘贴图片</p>
          </li>
        </ol>

        <p
          v-if="(readyCount ?? 0) > 0"
          class="mt-6 inline-flex items-center gap-2 rounded-full bg-success/12 px-3 py-1.5 text-xs font-medium text-success"
        >
          <Link2 class="size-3.5" />
          已有 {{ readyCount }} 台设备可接收
        </p>
      </div>

      <article
        v-for="message in messages"
        :key="message.id"
        class="group flex max-w-[min(100%,28rem)] flex-col gap-1 sm:max-w-[min(100%,32rem)]"
        :class="message.own ? 'ml-auto items-end' : 'items-start'"
      >
        <div class="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
          <span class="font-medium text-foreground/70">
            {{ message.own ? "我" : displayName(message.from) }}
          </span>
          <span>{{ formatClock(message.createdAt) }}</span>
        </div>

        <div
          v-if="message.kind === 'text'"
          class="relative rounded-2xl px-4 py-3 text-[15px] leading-6 shadow-sm"
          :class="
            message.own
              ? 'rounded-br-md bg-primary text-primary-foreground shadow-primary/15'
              : 'rounded-bl-md border border-border/80 bg-card'
          "
        >
          <p class="whitespace-pre-wrap break-words">
            <template v-for="(token, index) in linkify(message.text)" :key="index">
              <a
                v-if="token.kind === 'link'"
                :href="token.value"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-0.5 font-medium underline decoration-current/40 underline-offset-4 hover:decoration-current"
                >{{ token.value }}</a
              >
              <template v-else>{{ token.value }}</template>
            </template>
          </p>
          <Button
            v-if="!message.own"
            variant="secondary"
            size="icon-sm"
            class="absolute -right-10 top-1/2 hidden -translate-y-1/2 shadow-sm group-hover:inline-flex"
            :title="copiedId === message.id ? '已复制' : '复制文字'"
            @click="copy(message.id, message.text)"
          >
            <Check v-if="copiedId === message.id" class="size-3.5 text-success" />
            <Copy v-else class="size-3.5" />
          </Button>
        </div>

        <div
          v-else
          class="w-full min-w-64 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm"
          :class="message.own ? 'rounded-br-md' : 'rounded-bl-md'"
        >
          <a
            v-if="message.url && isImage(message.mime, message.name)"
            :href="message.url"
            target="_blank"
            class="block bg-muted/40"
          >
            <img
              :src="message.url"
              :alt="message.name"
              class="max-h-72 w-full object-contain sm:object-cover"
            />
          </a>
          <div class="flex items-center gap-3 p-3.5">
            <div
              class="grid size-11 shrink-0 place-items-center rounded-xl"
              :class="
                isImage(message.mime, message.name)
                  ? 'bg-sky-500/12 text-sky-700'
                  : 'bg-primary/10 text-primary'
              "
            >
              <ImageIcon v-if="isImage(message.mime, message.name)" class="size-5" />
              <FileText v-else class="size-5" />
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium" :title="message.name">{{ message.name }}</p>
              <p class="mt-0.5 text-xs text-muted-foreground">
                {{ formatBytes(message.size) }}
                <span v-if="message.own"> · 已发送</span>
                <span v-else-if="message.url"> · 可下载</span>
              </p>
            </div>
            <Button
              v-if="message.url"
              variant="outline"
              size="icon"
              as="a"
              :href="message.url"
              :download="message.name"
              title="下载文件"
              class="shrink-0"
            >
              <Download class="size-4" />
            </Button>
          </div>
        </div>
      </article>
      <div ref="end" class="h-px shrink-0" />
    </div>
  </ScrollArea>
</template>
