<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { createId, useRecipes } from '../composables/useRecipes'
import { lockBodyScroll, unlockBodyScroll } from '../composables/useScrollLock'
import type { Recipe } from '../types/recipe'
import { parsePositiveAmount } from '../utils/conversion'

interface IngredientField {
  id: string
  name: string
  amount: string
  unit: string
}

interface SectionField {
  id: string
  name: string
  ingredients: IngredientField[]
}

const props = withDefaults(defineProps<{
  open: boolean
  recipe: Recipe | null
  defaultCategoryId?: string
  saveError?: string
}>(), {
  defaultCategoryId: '',
  saveError: '',
})

const emit = defineEmits<{
  close: []
  save: [recipe: Recipe]
  'request-delete': []
}>()

const { categories, addCategory } = useRecipes()

const recipeName = ref('')
const categoryId = ref('')
const note = ref('')
const sections = ref<SectionField[]>([])
const formError = ref('')
const creatingCategory = ref(false)
const newCategoryName = ref('')
const categoryInput = ref<HTMLInputElement | null>(null)

const totalIngredients = computed(() =>
  sections.value.reduce((total, section) => total + section.ingredients.length, 0),
)

function createEmptyIngredient(): IngredientField {
  return { id: createId('ing-'), name: '', amount: '', unit: '' }
}

function createEmptySection(name = ''): SectionField {
  return { id: createId('sec-'), name, ingredients: [createEmptyIngredient()] }
}

function resetForm(): void {
  formError.value = ''
  creatingCategory.value = false
  newCategoryName.value = ''
  recipeName.value = props.recipe?.name ?? ''
  categoryId.value = props.recipe?.categoryId ?? props.defaultCategoryId
  note.value = props.recipe?.note ?? ''
  sections.value = props.recipe
    ? props.recipe.sections.map(section => ({
        id: section.id,
        name: section.name,
        ingredients: section.ingredients.map(ingredient => ({
          id: ingredient.id,
          name: ingredient.name,
          amount: String(ingredient.amount),
          unit: ingredient.unit,
        })),
      }))
    : [createEmptySection()]
}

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
    resetForm()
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

async function startCreateCategory(): Promise<void> {
  creatingCategory.value = true
  newCategoryName.value = ''
  await nextTick()
  categoryInput.value?.focus()
}

function confirmCreateCategory(): void {
  const trimmed = newCategoryName.value.trim()
  if (!trimmed) {
    creatingCategory.value = false
    return
  }

  const category = addCategory(trimmed)
  if (!category) {
    formError.value = '分类保存失败，请重试。'
    return
  }

  categoryId.value = category.id
  creatingCategory.value = false
  newCategoryName.value = ''
  formError.value = ''
}

function cancelCreateCategory(): void {
  creatingCategory.value = false
  newCategoryName.value = ''
}

function selectCategory(id: string): void {
  categoryId.value = id
}

function addSection(): void {
  sections.value.push(createEmptySection())
}

function removeSection(id: string): void {
  if (sections.value.length === 1) {
    sections.value[0].ingredients = [createEmptyIngredient()]
    sections.value[0].name = ''
    return
  }

  sections.value = sections.value.filter(section => section.id !== id)
  formError.value = ''
}

function addIngredient(section: SectionField): void {
  section.ingredients.push(createEmptyIngredient())
}

function removeIngredient(section: SectionField, id: string): void {
  if (section.ingredients.length === 1) {
    section.ingredients = [createEmptyIngredient()]
    return
  }

  section.ingredients = section.ingredients.filter(ingredient => ingredient.id !== id)
  formError.value = ''
}

function submit(): void {
  const name = recipeName.value.trim()
  if (!name) {
    formError.value = '请填写配方名称'
    return
  }

  const preparedSections: { id: string, name: string, ingredients: { id: string, name: string, amount: number, unit: string }[] }[] = []

  for (let sectionIndex = 0; sectionIndex < sections.value.length; sectionIndex += 1) {
    const section = sections.value[sectionIndex]
    const filled = section.ingredients.filter(
      ingredient => ingredient.name.trim() !== '' || ingredient.amount.trim() !== '' || ingredient.unit.trim() !== '',
    )

    if (filled.length === 0)
      continue

    const seen = new Set<string>()
    const ingredients = []

    for (let index = 0; index < filled.length; index += 1) {
      const field = filled[index]
      const ingredientName = field.name.trim()
      const unit = field.unit.trim()
      const amount = parsePositiveAmount(field.amount)
      const label = section.name.trim() ? `「${section.name.trim()}」第 ${index + 1} 项` : `第 ${sectionIndex + 1} 组第 ${index + 1} 项`

      if (!ingredientName || !unit) {
        formError.value = `请完整填写${label}的名称和单位`
        return
      }
      if (amount === null) {
        formError.value = `${label}的用量必须是大于 0 的数字`
        return
      }

      const key = ingredientName.toLocaleLowerCase()
      if (seen.has(key)) {
        formError.value = `${label}的食材「${ingredientName}」重复`
        return
      }
      seen.add(key)

      ingredients.push({
        id: field.id,
        name: ingredientName,
        amount,
        unit,
      })
    }

    if (ingredients.length > 0)
      preparedSections.push({ id: section.id, name: section.name.trim(), ingredients })
  }

  if (preparedSections.length === 0) {
    formError.value = '请至少填写一种食材'
    return
  }

  emit('save', {
    id: props.recipe?.id ?? createId('recipe-'),
    name,
    categoryId: categoryId.value,
    note: note.value.trim(),
    sections: preparedSections,
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog">
      <div v-if="open" class="dialog-backdrop" @click.self="emit('close')">
        <section class="recipe-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
          <header class="dialog-header">
            <div>
              <span class="section-kicker">{{ recipe ? 'EDIT' : 'NEW' }}</span>
              <h2 id="dialog-title">{{ recipe ? '编辑配方' : '新增配方' }}</h2>
            </div>
            <button class="icon-button" type="button" aria-label="关闭" @click="emit('close')">
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              </svg>
            </button>
          </header>

          <form class="recipe-form" @submit.prevent="submit">
            <div class="dialog-scroll" @focusin="handleFocusIn">
              <label class="form-field recipe-name-field">
                <span>配方名称</span>
                <input v-model="recipeName" type="text" maxlength="30" placeholder="例如：腌肉" autocomplete="off">
              </label>

              <div class="form-section-heading">
                <h3>所属分类</h3>
                <span>选填</span>
              </div>
              <div class="category-chip-row">
                <button
                  v-for="category in categories"
                  :key="category.id"
                  class="category-chip"
                  :class="{ 'is-active': categoryId === category.id }"
                  type="button"
                  :aria-pressed="categoryId === category.id"
                  @click="selectCategory(category.id)"
                >
                  {{ category.name }}
                </button>

                <div v-if="creatingCategory" class="category-create">
                  <input
                    ref="categoryInput"
                    v-model="newCategoryName"
                    type="text"
                    maxlength="12"
                    placeholder="分类名"
                    aria-label="新分类名称"
                    @keydown.enter.prevent="confirmCreateCategory"
                    @keydown.esc.prevent="cancelCreateCategory"
                  >
                  <button type="button" class="category-create-confirm" @click="confirmCreateCategory">确定</button>
                </div>
                <button v-else class="category-chip category-chip-add" type="button" @click="startCreateCategory">
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M10 5v10M5 10h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                  </svg>
                  新建分类
                </button>
              </div>
              <p v-if="categories.length === 0 && !creatingCategory" class="category-empty-hint">
                还没有分类，点「新建分类」创建，之后可直接选择。
              </p>

              <div class="form-section-heading">
                <div>
                  <h3>食材</h3>
                  <p>可分多组，例如主料、配料。</p>
                </div>
                <span>{{ totalIngredients }} 项</span>
              </div>

              <div class="edit-section-list">
                <div v-for="(section, sectionIndex) in sections" :key="section.id" class="edit-section">
                  <div class="edit-section-head">
                    <input
                      v-model="section.name"
                      class="section-name-input"
                      type="text"
                      maxlength="12"
                      :placeholder="`分组名称（选填）`"
                      :aria-label="`第 ${sectionIndex + 1} 组名称`"
                    >
                    <button class="section-remove" type="button" @click="removeSection(section.id)">
                      删除分组
                    </button>
                  </div>

                  <div class="edit-ingredient-list">
                    <div v-for="(ingredient, index) in section.ingredients" :key="ingredient.id" class="edit-ingredient">
                      <div class="edit-ingredient-grid">
                        <label class="form-field ingredient-name-field">
                          <input v-model="ingredient.name" type="text" maxlength="20" placeholder="名称" autocomplete="off">
                        </label>
                        <label class="form-field">
                          <input v-model="ingredient.amount" type="text" inputmode="decimal" placeholder="用量" autocomplete="off">
                        </label>
                        <label class="form-field">
                          <input v-model="ingredient.unit" type="text" maxlength="8" placeholder="单位" autocomplete="off">
                        </label>
                        <button
                          class="ingredient-remove"
                          type="button"
                          :aria-label="`移除第 ${index + 1} 项`"
                          @click="removeIngredient(section, ingredient.id)"
                        >
                          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                            <path d="M5 10h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>

                  <button class="add-row-button" type="button" @click="addIngredient(section)">
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M10 5v10M5 10h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                    </svg>
                    添加食材
                  </button>
                </div>
              </div>

              <button class="add-section-button" type="button" @click="addSection">
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M10 5v10M5 10h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                </svg>
                添加分组
              </button>

              <label class="form-field note-field">
                <span>备注（选填）</span>
                <textarea
                  v-model="note"
                  maxlength="200"
                  rows="2"
                  placeholder="例如：腌 2 小时后使用"
                />
              </label>

              <button
                v-if="recipe"
                class="danger-text-button"
                type="button"
                @click="emit('request-delete')"
              >
                删除这个配方
              </button>

              <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
              <p v-else-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
            </div>

            <footer class="dialog-footer">
              <button class="button button-quiet" type="button" @click="emit('close')">取消</button>
              <button class="button button-primary" type="submit">保存</button>
            </footer>
          </form>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
