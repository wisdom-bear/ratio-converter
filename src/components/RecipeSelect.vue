<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import type { Category, Recipe } from '../types/recipe'
import { countIngredients } from '../types/recipe'

const props = defineProps<{
  recipes: Recipe[]
  categories: Category[]
  modelValue: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const open = ref(false)
const root = ref<HTMLElement | null>(null)

const groups = computed(() => {
  const result: { title: string, recipes: Recipe[] }[] = []
  const categoryIds = new Set(props.categories.map(category => category.id))

  const uncategorized = props.recipes.filter(recipe => !categoryIds.has(recipe.categoryId))
  if (uncategorized.length > 0)
    result.push({ title: '', recipes: uncategorized })

  for (const category of props.categories) {
    const list = props.recipes.filter(recipe => recipe.categoryId === category.id)
    if (list.length > 0)
      result.push({ title: category.name, recipes: list })
  }

  return result
})

const currentRecipe = computed(() =>
  props.recipes.find(recipe => recipe.id === props.modelValue) ?? props.recipes[0],
)

const currentCategoryName = computed(() =>
  props.categories.find(category => category.id === currentRecipe.value?.categoryId)?.name ?? '',
)

function toggle(): void {
  if (props.recipes.length === 0)
    return

  open.value = !open.value
}

function select(recipe: Recipe): void {
  emit('update:modelValue', recipe.id)
  open.value = false
}

function handleDocumentPointerDown(event: PointerEvent): void {
  if (!open.value)
    return

  if (root.value && !root.value.contains(event.target as Node))
    open.value = false
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape')
    open.value = false
}

watch(open, (isOpen) => {
  if (isOpen) {
    document.addEventListener('pointerdown', handleDocumentPointerDown)
    window.addEventListener('keydown', handleKeydown)
  }
  else {
    document.removeEventListener('pointerdown', handleDocumentPointerDown)
    window.removeEventListener('keydown', handleKeydown)
  }
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <div ref="root" class="picker">
    <button
      class="picker-trigger"
      :class="{ 'is-open': open }"
      type="button"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :disabled="recipes.length === 0"
      @click="toggle"
    >
      <span class="picker-trigger-main">
        <span v-if="currentCategoryName" class="picker-category">{{ currentCategoryName }}</span>
        <span class="picker-value">{{ currentRecipe?.name ?? '暂无配方' }}</span>
      </span>
      <span class="picker-trigger-meta">
        <span v-if="currentRecipe" class="picker-count">{{ countIngredients(currentRecipe) }} 项</span>
        <svg class="picker-arrow" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="m6 8 4 4 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    </button>

    <Transition name="picker">
      <div v-if="open" class="picker-panel" role="listbox" aria-label="配方列表">
        <div
          v-for="(group, groupIndex) in groups"
          :key="group.title || `group-${groupIndex}`"
          class="picker-group"
        >
          <p v-if="group.title" class="picker-group-title">{{ group.title }}</p>
          <button
            v-for="recipe in group.recipes"
            :key="recipe.id"
            class="picker-option"
            :class="{ 'is-selected': recipe.id === currentRecipe?.id }"
            type="button"
            role="option"
            :aria-selected="recipe.id === currentRecipe?.id"
            @click="select(recipe)"
          >
            <span class="picker-option-text">
              <span class="picker-option-name">{{ recipe.name }}</span>
              <span class="picker-option-sub">{{ countIngredients(recipe) }} 项食材</span>
            </span>
            <svg v-if="recipe.id === currentRecipe?.id" class="picker-check" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="m4.5 10.5 3.6 3.6 7.4-8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>
