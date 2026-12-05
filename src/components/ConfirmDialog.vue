<script setup lang="ts">
import { onUnmounted, watch } from 'vue'
import { lockBodyScroll, unlockBodyScroll } from '../composables/useScrollLock'

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
}>(), {
  confirmText: '删除',
  cancelText: '取消',
})

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape')
    emit('cancel')
}

watch(() => props.open, (open) => {
  if (open) {
    lockBodyScroll()
    window.addEventListener('keydown', handleKeydown)
  }
  else {
    unlockBodyScroll()
    window.removeEventListener('keydown', handleKeydown)
  }
}, { immediate: true })

onUnmounted(() => {
  unlockBodyScroll()
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="confirm">
      <div v-if="open" class="dialog-backdrop confirm-backdrop" @click.self="emit('cancel')">
        <section
          class="confirm-dialog"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          aria-describedby="confirm-message"
        >
          <h2 id="confirm-title">{{ title }}</h2>
          <p id="confirm-message">{{ message }}</p>
          <div class="confirm-actions">
            <button class="button button-quiet" type="button" @click="emit('cancel')">
              {{ cancelText }}
            </button>
            <button class="button button-danger" type="button" @click="emit('confirm')">
              {{ confirmText }}
            </button>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
