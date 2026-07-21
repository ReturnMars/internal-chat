<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { Copy, Download, File } from "@lucide/vue";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ChatItem } from "@/composables/usePeers";
import { linkify } from "@/lib/linkify";

const props = defineProps<{
  messages: ChatItem[];
  displayName: (id: string) => string;
}>();

const end = ref<HTMLElement | null>(null);

watch(
  () => props.messages.length,
  async () => {
    await nextTick();
    end.value?.scrollIntoView({ behavior: "smooth", block: "end" });
  },
);

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function copy(text: string) {
  void navigator.clipboard.writeText(text);
}
</script>

<template>
  <ScrollArea class="min-h-0 flex-1">
    <div class="mx-auto flex min-h-full max-w-4xl flex-col justify-end gap-5 px-4 py-6 sm:px-8">
      <div v-if="messages.length === 0" class="my-auto grid place-items-center py-20 text-center">
        <div
          class="mb-4 grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground"
        >
          <span class="text-xl font-semibold">发</span>
        </div>
        <h2 class="text-lg font-semibold">传点东西吧</h2>
        <p class="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
          同一频道的设备连接后，可以直接互传文字、链接和文件。
        </p>
      </div>

      <article
        v-for="message in messages"
        :key="message.id"
        class="group flex max-w-[88%] flex-col gap-1.5"
        :class="message.own ? 'ml-auto items-end' : 'items-start'"
      >
        <div class="px-1 text-xs text-muted-foreground">
          {{ message.own ? "我" : displayName(message.from) }}
        </div>

        <div
          v-if="message.kind === 'text'"
          class="relative rounded-2xl px-4 py-3 text-[15px] leading-6 shadow-sm"
          :class="
            message.own
              ? 'rounded-br-md bg-primary text-primary-foreground'
              : 'rounded-bl-md border bg-card'
          "
        >
          <p class="whitespace-pre-wrap break-words">
            <template v-for="(token, index) in linkify(message.text)" :key="index">
              <a
                v-if="token.kind === 'link'"
                :href="token.value"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-current/50 underline-offset-4"
                >{{ token.value }}</a
              >
              <template v-else>{{ token.value }}</template>
            </template>
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            class="absolute -right-9 top-1/2 hidden -translate-y-1/2 text-muted-foreground group-hover:inline-flex"
            title="复制文字"
            @click="copy(message.text)"
          >
            <Copy class="size-3.5" />
          </Button>
        </div>

        <div
          v-else
          class="w-full min-w-64 overflow-hidden rounded-2xl border bg-card shadow-sm"
          :class="message.own ? 'rounded-br-md' : 'rounded-bl-md'"
        >
          <a
            v-if="message.url && message.mime.startsWith('image/')"
            :href="message.url"
            target="_blank"
          >
            <img :src="message.url" :alt="message.name" class="max-h-72 w-full object-cover" />
          </a>
          <div class="flex items-center gap-3 p-3.5">
            <div class="grid size-10 shrink-0 place-items-center rounded-xl bg-muted">
              <File class="size-5" />
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium" :title="message.name">{{ message.name }}</p>
              <p class="mt-0.5 text-xs text-muted-foreground">{{ formatBytes(message.size) }}</p>
            </div>
            <Button
              v-if="message.url"
              variant="ghost"
              size="icon"
              as="a"
              :href="message.url"
              :download="message.name"
              title="下载文件"
            >
              <Download class="size-4" />
            </Button>
          </div>
        </div>
      </article>
      <div ref="end" />
    </div>
  </ScrollArea>
</template>
