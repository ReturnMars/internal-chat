<script setup lang="ts">
import { Paperclip, SendHorizontal } from "@lucide/vue";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

defineProps<{
  modelValue: string;
  disabled?: boolean;
  canSend?: boolean;
  readyCount?: number;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string];
  send: [];
  attach: [];
  paste: [event: ClipboardEvent];
}>();

function onKeydown(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  emit("send");
}
</script>

<template>
  <div
    class="shrink-0 border-t border-border/70 bg-card/70 px-3 py-3 backdrop-blur-md sm:px-6 sm:py-4"
  >
    <div
      class="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-border/80 bg-background p-2 shadow-sm ring-1 ring-black/3 transition focus-within:border-primary/40 focus-within:ring-primary/15"
      @paste="emit('paste', $event)"
    >
      <Button
        variant="ghost"
        size="icon"
        class="mb-0.5 shrink-0 text-muted-foreground hover:text-primary"
        title="发送文件"
        :disabled="!canSend"
        @click="emit('attach')"
      >
        <Paperclip class="size-5" />
      </Button>
      <Textarea
        :model-value="modelValue"
        class="max-h-36 min-h-11 resize-none border-0 bg-transparent px-1 py-2.5 shadow-none focus-visible:ring-0"
        :placeholder="
          canSend
            ? '输入文字、命令或链接… Enter 发送，Shift+Enter 换行'
            : readyCount === 0
              ? '等待其他设备连接后即可发送…'
              : '连接建立后即可发送…'
        "
        :disabled="disabled"
        @update:model-value="emit('update:modelValue', String($event))"
        @keydown="onKeydown"
      />
      <Button
        size="icon"
        class="mb-0.5 shrink-0 shadow-sm shadow-primary/20"
        title="发送消息"
        :disabled="!modelValue.trim() || !canSend"
        @click="emit('send')"
      >
        <SendHorizontal class="size-4" />
      </Button>
    </div>
    <div
      class="mx-auto mt-2.5 flex max-w-3xl flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground"
    >
      <p>
        可拖入文件或粘贴剪贴板图片 · 内容通过 WebRTC 传输
        <span v-if="(readyCount ?? 0) > 0"> · {{ readyCount }} 台可接收</span>
      </p>
      <p class="hidden sm:block">点对点 · 不经云盘</p>
    </div>
  </div>
</template>
