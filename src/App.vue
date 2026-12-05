<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import RecipeFormDialog from './components/RecipeFormDialog.vue'
import RecipeSelect from './components/RecipeSelect.vue'
import ShareDialog from './components/ShareDialog.vue'
import { useRecipes } from './composables/useRecipes'
import type { Category, Recipe, RecipeSection } from './types/recipe'
import { countIngredients } from './types/recipe'
import { formatAmount, scaleRecipe } from './utils/conversion'

const { recipes, categories, storageError, saveRecipe, addCategory, deleteRecipe, deleteCategory } = useRecipes()

const selectedRecipeId = ref('')
const activeCategory = ref('all')
const amounts = ref<Record<string, string>>({})
const activeIngredientId = ref('')
const conversionError = ref('')
const collapsedSections = ref<Record<string, boolean>>({})
const dialogOpen = ref(false)
const shareOpen = ref(false)
const shareRecipe = ref<Recipe | null>(null)
const editingRecipe = ref<Recipe | null>(null)
const savedMessage = ref('')
let messageTimer: number | undefined

const categoryChips = computed(() => [
  { id: 'all', name: '全部', count: recipes.value.length },
  ...categories.value.map(category => ({
    id: category.id,
    name: category.name,
    count: recipes.value.filter(recipe => recipe.categoryId === category.id).length,
  })),
])

const showCategoryBar = computed(() => recipes.value.length > 0 || categories.value.length > 0)
const creatingCategory = ref(false)
const newCategoryName = ref('')
const categoryInput = ref<HTMLInputElement | null>(null)

async function startCreateCategory(): Promise<void> {
  if (creatingCategory.value) {
    categoryInput.value?.focus()
    return
  }

  creatingCategory.value = true
  newCategoryName.value = ''
  await nextTick()
  categoryInput.value?.focus()
}

function cancelCreateCategory(): void {
  creatingCategory.value = false
  newCategoryName.value = ''
}

function confirmCreateCategory(): void {
  const name = newCategoryName.value.trim()
  if (!name) {
    cancelCreateCategory()
    return
  }

  const existing = categories.value.find(
    category => category.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  )

  if (existing) {
    activeCategory.value = existing.id
    creatingCategory.value = false
    newCategoryName.value = ''
    showSavedMessage('该分类已存在')
    return
  }

  const category = addCategory(name)
  if (!category) {
    showSavedMessage('分类保存失败')
    return
  }

  activeCategory.value = category.id
  creatingCategory.value = false
  newCategoryName.value = ''
  showSavedMessage('已新建分类')
}

const filteredRecipes = computed(() => {
  if (activeCategory.value === 'all')
    return recipes.value

  return recipes.value.filter(recipe => recipe.categoryId === activeCategory.value)
})

const currentRecipe = computed(() =>
  filteredRecipes.value.find(recipe => recipe.id === selectedRecipeId.value) ?? filteredRecipes.value[0],
)

const currentCategoryName = computed(() =>
  categories.value.find(category => category.id === currentRecipe.value?.categoryId)?.name ?? '',
)

const totalIngredients = computed(() => currentRecipe.value ? countIngredients(currentRecipe.value) : 0)

const hasSectionHeaders = computed(() => {
  if (!currentRecipe.value)
    return false

  return currentRecipe.value.sections.length > 1 || Boolean(currentRecipe.value.sections[0]?.name)
})

const anyExpanded = computed(() => {
  if (!currentRecipe.value)
    return false

  return currentRecipe.value.sections.some(section => !collapsedSections.value[section.id])
})

watch(currentRecipe, (recipe) => {
  collapsedSections.value = {}

  if (!recipe) {
    amounts.value = {}
    activeIngredientId.value = ''
    conversionError.value = ''
    return
  }

  if (recipe.id !== selectedRecipeId.value)
    selectedRecipeId.value = recipe.id

  resetAmounts(recipe)
}, { immediate: true })

function resetAmounts(recipe = currentRecipe.value): void {
  if (!recipe)
    return

  const next: Record<string, string> = {}
  for (const section of recipe.sections) {
    for (const ingredient of section.ingredients)
      next[ingredient.id] = formatAmount(ingredient.amount)
  }

  amounts.value = next
  activeIngredientId.value = ''
  conversionError.value = ''
}

function updateAmount(ingredientId: string, event: Event): void {
  if (!currentRecipe.value)
    return

  const input = event.target as HTMLInputElement
  const value = input.value
  activeIngredientId.value = ingredientId
  amounts.value[ingredientId] = value

  const result = scaleRecipe(currentRecipe.value, ingredientId, value)
  if (!result.ok) {
    conversionError.value = `${result.error}，其他食材未更新`
    return
  }

  amounts.value = { ...result.amounts, [ingredientId]: value }
  conversionError.value = ''
}

function toggleSection(section: RecipeSection): void {
  collapsedSections.value = {
    ...collapsedSections.value,
    [section.id]: !collapsedSections.value[section.id],
  }
}

function toggleAllSections(): void {
  if (!currentRecipe.value)
    return

  const next: Record<string, boolean> = {}
  const shouldCollapse = anyExpanded.value
  for (const section of currentRecipe.value.sections)
    next[section.id] = shouldCollapse

  collapsedSections.value = next
}

function isCollapsed(section: RecipeSection): boolean {
  return Boolean(collapsedSections.value[section.id])
}

function openNewRecipe(): void {
  editingRecipe.value = null
  dialogOpen.value = true
}

function openCurrentRecipe(): void {
  if (!currentRecipe.value)
    return

  editingRecipe.value = currentRecipe.value
  dialogOpen.value = true
}

function openShare(recipe: Recipe | null): void {
  shareRecipe.value = recipe
  shareOpen.value = true
}

function handleSave(recipe: Recipe): void {
  if (!saveRecipe(recipe))
    return

  selectedRecipeId.value = recipe.id
  if (activeCategory.value !== 'all' && recipe.categoryId !== activeCategory.value)
    activeCategory.value = 'all'

  dialogOpen.value = false
  showSavedMessage('已保存')
}

function handleImported(): void {
  activeCategory.value = 'all'
  if (!recipes.value.some(recipe => recipe.id === selectedRecipeId.value) && recipes.value[0])
    selectedRecipeId.value = recipes.value[0].id

  showSavedMessage('已导入')
}

function showSavedMessage(message: string): void {
  window.clearTimeout(messageTimer)
  savedMessage.value = message
  messageTimer = window.setTimeout(() => {
    savedMessage.value = ''
  }, 2200)
}

type PendingDelete =
  | { type: 'recipe', recipe: Recipe }
  | { type: 'category', category: Category, count: number }

const pendingDelete = ref<PendingDelete | null>(null)
const confirmOpen = ref(false)

const confirmTitle = computed(() =>
  pendingDelete.value?.type === 'category' ? '删除分类？' : '删除配方？',
)

const confirmMessage = computed(() => {
  const pending = pendingDelete.value
  if (!pending)
    return ''

  if (pending.type === 'recipe')
    return `「${pending.recipe.name}」将被永久删除，无法恢复。`

  return pending.count > 0
    ? `「${pending.category.name}」下的 ${pending.count} 个配方会一起删除，无法恢复。`
    : `「${pending.category.name}」将被删除，无法恢复。`
})

const LONG_PRESS_MS = 500
let pressTimer: number | undefined
let pressStart = { x: 0, y: 0 }
let lastLongPressAt = 0

function cancelPress(): void {
  window.clearTimeout(pressTimer)
  pressTimer = undefined
}

function requestCategoryDelete(chip: { id: string, count: number }): void {
  const category = categories.value.find(item => item.id === chip.id)
  if (!category)
    return

  pendingDelete.value = { type: 'category', category, count: chip.count }
  confirmOpen.value = true
}

function handleCategoryPointerDown(event: PointerEvent, chip: { id: string, count: number }): void {
  if (chip.id === 'all')
    return
  if (event.pointerType === 'mouse' && event.button !== 0)
    return

  cancelPress()
  pressStart = { x: event.clientX, y: event.clientY }
  pressTimer = window.setTimeout(() => {
    lastLongPressAt = Date.now()
    requestCategoryDelete(chip)
  }, LONG_PRESS_MS)
}

function handleCategoryPointerMove(event: PointerEvent): void {
  if (pressTimer === undefined)
    return

  if (Math.abs(event.clientX - pressStart.x) > 10 || Math.abs(event.clientY - pressStart.y) > 10)
    cancelPress()
}

function handleCategoryClick(chip: { id: string }): void {
  if (Date.now() - lastLongPressAt < 800)
    return

  activeCategory.value = chip.id
}

function handleCategoryContextMenu(event: MouseEvent, chip: { id: string, count: number }): void {
  if (chip.id === 'all')
    return

  event.preventDefault()
  requestCategoryDelete(chip)
}

function handleRecipeDeleteRequest(): void {
  if (!editingRecipe.value)
    return

  pendingDelete.value = { type: 'recipe', recipe: editingRecipe.value }
  confirmOpen.value = true
}

function cancelDelete(): void {
  confirmOpen.value = false
  pendingDelete.value = null
}

function confirmDelete(): void {
  const pending = pendingDelete.value
  if (!pending)
    return

  if (pending.type === 'recipe') {
    if (!deleteRecipe(pending.recipe.id)) {
      showSavedMessage('删除失败，请重试')
      cancelDelete()
      return
    }

    if (selectedRecipeId.value === pending.recipe.id)
      selectedRecipeId.value = ''

    showSavedMessage('已删除配方')
  }
  else {
    const result = deleteCategory(pending.category.id)
    if (!result.ok) {
      showSavedMessage('删除失败，请重试')
      cancelDelete()
      return
    }

    if (activeCategory.value === pending.category.id)
      activeCategory.value = 'all'

    showSavedMessage(result.removedRecipes > 0 ? `已删除分类及 ${result.removedRecipes} 个配方` : '已删除分类')
  }

  pendingDelete.value = null
  confirmOpen.value = false
  dialogOpen.value = false
}
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <img class="brand-logo" src="/logo.png" alt="欢欧巴寿司">
        <div class="brand-text">
          <span class="brand-overline">HUAN OU BA SUSHI</span>
          <div class="brand-title-row">
            <h1>欢欧巴寿司</h1>
            <span class="brand-sub">配比换算</span>
          </div>
        </div>
      </div>
      <button class="sync-button" type="button" @click="openShare(null)">
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 8V5.5A1.5 1.5 0 0 0 14.5 4H12M4 12v2.5A1.5 1.5 0 0 0 5.5 16H8M16 12v2.5a1.5 1.5 0 0 1-1.5 1.5H12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          <path d="m8 10 2 2 2-2M10 6v6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        配方码
      </button>
    </header>

    <main class="main">
      <p v-if="storageError" class="storage-alert" role="alert">
        {{ storageError }}
      </p>

      <nav v-if="showCategoryBar" class="category-bar" aria-label="配方分类">
        <button
          v-for="chip in categoryChips"
          :key="chip.id"
          class="category-tab"
          :class="{ 'is-active': activeCategory === chip.id }"
          type="button"
          :aria-pressed="activeCategory === chip.id"
          @pointerdown="handleCategoryPointerDown($event, chip)"
          @pointermove="handleCategoryPointerMove"
          @pointerup="cancelPress"
          @pointerleave="cancelPress"
          @pointercancel="cancelPress"
          @click="handleCategoryClick(chip)"
          @contextmenu="handleCategoryContextMenu($event, chip)"
        >
          {{ chip.name }}
          <em>{{ chip.count }}</em>
        </button>
        <button class="category-tab category-tab-add" type="button" @click="startCreateCategory">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M10 5.5v9M5.5 10h9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
          分类
        </button>
      </nav>

      <div v-if="creatingCategory" class="category-create-row">
        <input
          ref="categoryInput"
          v-model="newCategoryName"
          type="text"
          maxlength="12"
          placeholder="分类名称，如三明治"
          aria-label="新分类名称"
          @keydown.enter.prevent="confirmCreateCategory"
          @keydown.esc.prevent="cancelCreateCategory"
        >
        <button class="button button-primary" type="button" @click="confirmCreateCategory">确定</button>
        <button class="button button-quiet" type="button" @click="cancelCreateCategory">取消</button>
      </div>

      <template v-if="recipes.length">
        <div class="recipe-picker-row">
          <RecipeSelect
            v-model="selectedRecipeId"
            :recipes="filteredRecipes"
            :categories="categories"
          />
          <button class="new-recipe-button" type="button" @click="openNewRecipe">
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 5.5v9M5.5 10h9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
            </svg>
            新增配方
          </button>
        </div>

        <section v-if="currentRecipe" class="calc-area" aria-labelledby="calc-title">
          <div class="calc-bar">
            <div class="calc-title">
              <h2 id="calc-title">{{ currentRecipe.name }}</h2>
              <span>
                <template v-if="currentCategoryName">{{ currentCategoryName }} · </template>{{ currentRecipe.sections.length }} 组 · {{ totalIngredients }} 项
              </span>
            </div>
            <div class="calc-actions">
              <button class="calc-icon" type="button" aria-label="分享配方" @click="openShare(currentRecipe)">
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M10 13V4M7 7l3-3 3 3M4.5 11v4h11v-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
              <button class="calc-icon" type="button" aria-label="编辑配方" @click="openCurrentRecipe">
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M12.5 4.5 15.5 7.5 7 16H4v-3l8.5-8.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
                </svg>
              </button>
              <button
                v-if="hasSectionHeaders"
                class="calc-icon"
                type="button"
                :aria-label="anyExpanded ? '收起全部分组' : '展开全部分组'"
                @click="toggleAllSections"
              >
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path v-if="anyExpanded" d="m6 12 4-4 4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
                  <path v-else d="m6 8 4 4 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
              <button class="calc-icon" type="button" aria-label="重置用量" @click="resetAmounts()">
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M4.5 7.5A6 6 0 1 1 4 12M4.5 3.5v4h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
            </div>
          </div>

          <div class="converter-panel">
            <div
              v-for="(section, sectionIndex) in currentRecipe.sections"
              :key="section.id"
              class="ing-section"
            >
              <button
                v-if="hasSectionHeaders"
                class="ing-section-head"
                :class="{ 'is-collapsed': isCollapsed(section) }"
                type="button"
                :aria-expanded="!isCollapsed(section)"
                @click="toggleSection(section)"
              >
                <span class="ing-section-name">{{ section.name || `第 ${sectionIndex + 1} 组` }}</span>
                <span class="ing-section-count">{{ section.ingredients.length }} 项</span>
                <svg class="ing-section-arrow" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="m6 8 4 4 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>

              <div v-show="!isCollapsed(section)" class="ingredient-list">
                <div
                  v-for="ingredient in section.ingredients"
                  :key="ingredient.id"
                  class="ingredient-row"
                  :class="{ 'is-active': activeIngredientId === ingredient.id }"
                >
                  <div class="ingredient-info">
                    <label :for="`amount-${ingredient.id}`">{{ ingredient.name }}</label>
                    <span v-if="activeIngredientId === ingredient.id" class="ingredient-base active-label">基准</span>
                    <span v-else class="ingredient-base">{{ formatAmount(ingredient.amount) }} {{ ingredient.unit }}</span>
                  </div>
                  <div class="amount-field">
                    <input
                      :id="`amount-${ingredient.id}`"
                      :value="amounts[ingredient.id] ?? ''"
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      :aria-label="`${ingredient.name}用量`"
                      @input="updateAmount(ingredient.id, $event)"
                    >
                    <span>{{ ingredient.unit }}</span>
                  </div>
                </div>
              </div>
            </div>

            <p v-if="conversionError" class="conversion-error" role="alert">
              {{ conversionError }}
            </p>

            <p v-if="currentRecipe.note" class="recipe-note">{{ currentRecipe.note }}</p>
          </div>
        </section>

        <section v-else class="empty-panel">
          <h2>这个分类还没有配方</h2>
          <button class="button button-primary" type="button" @click="openNewRecipe">新增配方</button>
        </section>
      </template>

      <section v-else class="empty-panel empty-first">
        <img class="empty-logo" src="/logo.png" alt="" aria-hidden="true">
        <h2>还没有配方</h2>
        <p>录入一次，之后改任意一项就能自动换算。</p>
        <div class="empty-actions">
          <button class="button button-primary" type="button" @click="openNewRecipe">新增配方</button>
          <button class="button button-quiet" type="button" @click="startCreateCategory">新建分类</button>
          <button class="button button-quiet" type="button" @click="openShare(null)">导入配方码</button>
        </div>
      </section>
    </main>

    <footer class="app-footer">
      数据保存在本机浏览器
    </footer>

    <Transition name="toast">
      <div v-if="savedMessage" class="toast-message" role="status">
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="m5 10 3.2 3.2L15 6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        {{ savedMessage }}
      </div>
    </Transition>

    <RecipeFormDialog
      :open="dialogOpen"
      :recipe="editingRecipe"
      :default-category-id="activeCategory === 'all' ? '' : activeCategory"
      :save-error="storageError"
      @close="dialogOpen = false"
      @save="handleSave"
      @request-delete="handleRecipeDeleteRequest"
    />

    <ShareDialog
      :open="shareOpen"
      :recipe="shareRecipe"
      @close="shareOpen = false"
      @imported="handleImported"
    />

    <ConfirmDialog
      :open="confirmOpen"
      :title="confirmTitle"
      :message="confirmMessage"
      @confirm="confirmDelete"
      @cancel="cancelDelete"
    />
  </div>
</template>
