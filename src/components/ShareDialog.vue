<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRecipes } from '../composables/useRecipes'
import { lockBodyScroll, unlockBodyScroll } from '../composables/useScrollLock'
import type { Recipe } from '../types/recipe'
import { decodeShareCode, encodeShareCode } from '../utils/shareCode'

const props = withDefaults(defineProps<{
  open: boolean
  recipe?: Recipe | null
}>(), {
  recipe: null,
})

const emit = defineEmits<{
  close: []
  imported: []
}>()

const { recipes, categories, importShared } = useRecipes()

const mode = ref<'export' | 'import'>('export')
const copied = ref(false)
const copyFailed = ref(false)
const importText = ref('')
const importError = ref('')
const importSuccess = ref('')
let copiedTimer: number | undefined

const exportRecipes = computed(() => props.recipe ? [props.recipe] : recipes.value)

const shareCode = computed(() =>
  exportRecipes.value.length > 0 ? encodeShareCode(exportRecipes.value, categories.value) : '',
)

const scopeLabel = computed(() =>
  props.recipe ? props.recipe.name : `全部 ${recipes.value.length} 个配方`,
)

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape')
    emit('close')
}

function handleFocusIn(event: FocusEvent): void {
  const target = event.target
  if (!(target instanceof HTMLElement) || !target.matches('input, textarea'))
    return

  window.setTimeout(() => {
    target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, 300)
}

watch(() => props.open, (open) => {
  if (open) {
    mode.value = 'export'
    copied.value = false
    copyFailed.value = false
    importText.value = ''
    importError.value = ''
    importSuccess.value = ''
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
  window.clearTimeout(copiedTimer)
})

function selectAll(event: FocusEvent): void {
  const target = event.target as HTMLTextAreaElement | null
  target?.select()
}

async function copyCode(): Promise<void> {  if (!shareCode.value)
    return

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(shareCode.value)
    }
    else {
      const textarea = document.createElement('textarea')
      textarea.value = shareCode.value
      textarea.style.position = 'fixed'
      textarea.style.top = '0'
      textarea.style.left = '0'
      textarea.style.opacity = '0'
      textarea.style.pointerEvents = 'none'
      document.body.appendChild(textarea)
      textarea.focus()
      textarea.select()
      textarea.setSelectionRange(0, textarea.value.length)
      const succeeded = document.execCommand('copy')
      document.body.removeChild(textarea)
      if (!succeeded)
        throw new Error('copy failed')
    }

    copied.value = true
    copyFailed.value = false
  }
  catch {
    copied.value = false
    copyFailed.value = true
  }

  window.clearTimeout(copiedTimer)
  copiedTimer = window.setTimeout(() => {
    copied.value = false
    copyFailed.value = false
  }, 4000)
}

function saveFile(): void {
  if (!shareCode.value)
    return

  const fileName = props.recipe
    ? `${props.recipe.name}-配方码.txt`
    : '欢欧巴寿司-全部配方.txt'

  const blob = new Blob([shareCode.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 3000)
}

async function loadFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''

  if (!file)
    return

  importError.value = ''
  importSuccess.value = ''

  try {
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(new Error('read failed'))
      reader.readAsText(file)
    })

    importText.value = text.trim()
    submitImport()
  }
  catch {
    importError.value = '文件读取失败，请重试'
  }
}

function submitImport(): void {
  importError.value = ''
  importSuccess.value = ''

  try {
    const payload = decodeShareCode(importText.value)
    const result = importShared(payload)

    if (!result) {
      importError.value = '保存失败，请检查浏览器存储空间。'
      return
    }

    const parts = []
    if (result.created > 0)
      parts.push(`新增 ${result.created}`)
    if (result.updated > 0)
      parts.push(`更新 ${result.updated}`)

    importSuccess.value = `已导入：${parts.join('，')} 个配方`
    importText.value = ''
    emit('imported')
  }
  catch (error) {
    importError.value = error instanceof Error ? error.message : '配方码无法识别'
  }
}

function switchMode(next: 'export' | 'import'): void {
  mode.value = next
  importError.value = ''
  importSuccess.value = ''
  copied.value = false
  copyFailed.value = false
}
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog">
      <div v-if="open" class="dialog-backdrop" @click.self="emit('close')">
        <section class="recipe-dialog share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-title">
          <header class="dialog-header">
            <div>
              <span class="section-kicker">{{ recipe ? 'SHARE RECIPE' : 'SYNC' }}</span>
              <h2 id="share-title">{{ recipe ? '分享配方' : '配方码' }}</h2>
            </div>
            <button class="icon-button" type="button" aria-label="关闭" @click="emit('close')">
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              </svg>
            </button>
          </header>

          <div class="share-tabs" role="tablist">
            <button
              class="share-tab"
              :class="{ 'is-active': mode === 'export' }"
              type="button"
              role="tab"
              :aria-selected="mode === 'export'"
              @click="switchMode('export')"
            >
              导出
            </button>
            <button
              class="share-tab"
              :class="{ 'is-active': mode === 'import' }"
              type="button"
              role="tab"
              :aria-selected="mode === 'import'"
              @click="switchMode('import')"
            >
              导入
            </button>
          </div>

          <div class="dialog-scroll share-scroll" @focusin="handleFocusIn">
            <template v-if="mode === 'export'">
              <p class="share-scope">{{ scopeLabel }}<span>{{ shareCode.length }} 字符</span></p>
              <textarea
                id="share-code"
                class="share-code"
                readonly
                :value="shareCode"
                aria-label="导出的配方码"
                @focus="selectAll"
              />
              <p v-if="copyFailed" class="share-warn" role="alert">
                自动复制失败，请长按配方码手动复制。
              </p>
              <button class="share-file-button" type="button" @click="saveFile">
                保存为文件
              </button>
              <p class="share-hint">微信与浏览器数据不互通。配方少可直接发码，配方多建议保存为文件发送。</p>
            </template>

            <template v-else>
              <textarea
                v-model="importText"
                class="share-code share-code-input"
                placeholder="粘贴配方码，或从文件导入"
                aria-label="粘贴配方码"
              />
              <p v-if="importError" class="form-error" role="alert">{{ importError }}</p>
              <p v-if="importSuccess" class="share-success" role="status">{{ importSuccess }}</p>
              <label class="share-file-button">
                从文件导入
                <input
                  class="share-file-input"
                  type="file"
                  accept=".txt,.hob,text/plain"
                  @change="loadFile"
                >
              </label>
              <p class="share-hint">同名配方会被更新，其余作为新配方加入。</p>
            </template>
          </div>

          <footer class="dialog-footer">
            <button class="button button-quiet" type="button" @click="emit('close')">关闭</button>
            <button
              v-if="mode === 'import'"
              class="button button-primary"
              type="button"
              :disabled="!importText.trim()"
              @click="submitImport"
            >
              导入
            </button>
            <button v-else class="button button-primary" type="button" @click="copyCode" :disabled="!shareCode">
              {{ copied ? '已复制' : '复制配方码' }}
            </button>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
