<script setup lang="ts">
import { Paperclip, ArrowUp } from "@lucide/vue";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

defineProps<{
  modelValue: string;
  disabled?: boolean;
  canSend?: boolean;
  canAttach?: boolean;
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
  <div class="shrink-0 border-t border-border bg-card px-4 py-2.5 sm:px-6">
    <div class="mx-auto max-w-[680px]">
      <div
        class="flex items-end gap-1 rounded-md border border-border bg-card p-1 transition-[border-color,box-shadow] focus-within:border-[var(--link)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--link)_14%,transparent)]"
        @paste="emit('paste', $event)"
      >
        <Button
          variant="ghost"
          size="icon-sm"
          class="size-8 shrink-0 text-muted-foreground hover:text-foreground"
          title="发送文件"
          :disabled="canAttach === false || !canSend"
          @click="emit('attach')"
        >
          <Paperclip class="size-4" />
        </Button>
        <Textarea
          :model-value="modelValue"
          class="max-h-32 min-h-8 flex-1 resize-none border-0 bg-transparent px-1.5 py-1.5 text-[13px] leading-5 shadow-none focus-visible:ring-0 md:text-[13px]"
          :placeholder="canSend ? '发送文字或链接' : '等待设备就绪…'"
          :disabled="disabled"
          @update:model-value="emit('update:modelValue', String($event))"
          @keydown="onKeydown"
        />
        <Button
          size="icon-sm"
          class="size-8 shrink-0"
          title="发送"
          :disabled="!modelValue.trim() || !canSend"
          @click="emit('send')"
        >
          <ArrowUp class="size-4" />
        </Button>
      </div>
      <div
        class="mt-1.5 flex h-4 items-center justify-between gap-3 text-[11px] leading-4 text-muted-foreground"
      >
        <p>
          Enter 发送 · Shift+Enter 换行 · 拖入/粘贴文件
          <span class="sr-only">内容通过 WebRTC 传输</span>
        </p>
        <p class="shrink-0 tabular-nums">
          <template v-if="(readyCount ?? 0) > 0">{{ readyCount }} 台就绪</template>
          <template v-else>内容通过 WebRTC 传输</template>
        </p>
      </div>
      <span class="sr-only">内容通过 WebRTC 传输</span>
    </div>
  </div>
</template>
