import { readonly, ref } from 'vue'
import type { AppData, Category, Ingredient, Recipe, RecipeSection } from '../types/recipe'
import type { SharedRecipe, SharePayload } from '../utils/shareCode'

export const RECIPE_STORAGE_KEY = 'sushi-ratio-converter:data:v3'
const V2_STORAGE_KEY = 'sushi-ratio-converter:data:v2'
const V1_STORAGE_KEY = 'sushi-ratio-converter:recipes:v1'

export interface ImportResult {
  created: number
  updated: number
}

const categories = ref<Category[]>([])
const recipes = ref<Recipe[]>([])
const storageError = ref('')
let initialized = false

export function createId(prefix = ''): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return `${prefix}${crypto.randomUUID()}`

  return `${prefix}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function isIngredient(value: unknown): value is Ingredient {
  if (!value || typeof value !== 'object')
    return false

  const ingredient = value as Ingredient
  return typeof ingredient.id === 'string'
    && typeof ingredient.name === 'string'
    && ingredient.name.trim() !== ''
    && typeof ingredient.unit === 'string'
    && Number.isFinite(ingredient.amount)
    && ingredient.amount > 0
}

function isSection(value: unknown): value is RecipeSection {
  if (!value || typeof value !== 'object')
    return false

  const section = value as RecipeSection
  return typeof section.id === 'string'
    && typeof section.name === 'string'
    && Array.isArray(section.ingredients)
    && section.ingredients.length > 0
    && section.ingredients.every(isIngredient)
}

function isRecipe(value: unknown): value is Recipe {
  if (!value || typeof value !== 'object')
    return false

  const recipe = value as Recipe
  return typeof recipe.id === 'string'
    && typeof recipe.name === 'string'
    && recipe.name.trim() !== ''
    && Array.isArray(recipe.sections)
    && recipe.sections.length > 0
    && recipe.sections.every(isSection)
}

function cleanIngredients(list: Ingredient[]): Ingredient[] {
  return list
    .filter(isIngredient)
    .map(ingredient => ({
      id: ingredient.id,
      name: ingredient.name.trim(),
      amount: ingredient.amount,
      unit: ingredient.unit.trim(),
    }))
}

function normalizeRecipe(recipe: Recipe, categoryIds: Set<string>): Recipe {
  return {
    id: recipe.id,
    name: recipe.name.trim(),
    categoryId: categoryIds.has(recipe.categoryId) ? recipe.categoryId : '',
    note: typeof recipe.note === 'string' ? recipe.note.trim() : '',
    sections: recipe.sections.map(section => ({
      id: section.id,
      name: section.name.trim(),
      ingredients: cleanIngredients(section.ingredients),
    })).filter(section => section.ingredients.length > 0),
  }
}

function normalizeData(list: Recipe[], categoryList: Category[]): { recipes: Recipe[], categories: Category[] } {
  const seen = new Set<string>()
  const uniqueCategories = categoryList.filter((category) => {
    const key = category.name.trim().toLocaleLowerCase()
    if (!key || seen.has(key))
      return false
    seen.add(key)
    return true
  })

  const categoryIds = new Set(uniqueCategories.map(category => category.id))
  return {
    categories: uniqueCategories,
    recipes: list
      .map(recipe => normalizeRecipe(recipe, categoryIds))
      .filter(recipe => recipe.sections.length > 0),
  }
}

function writeData(nextCategories: Category[], nextRecipes: Recipe[]): boolean {
  const data: AppData = {
    version: 3,
    categories: nextCategories,
    recipes: nextRecipes,
  }

  try {
    localStorage.setItem(RECIPE_STORAGE_KEY, JSON.stringify(data))
    storageError.value = ''
    return true
  }
  catch {
    storageError.value = '当前浏览器无法保存数据，请检查隐私设置或存储空间。'
    return false
  }
}

interface LegacyRecipe {
  id?: unknown
  name?: unknown
  categoryId?: unknown
  ingredients?: unknown
}

function migrateLegacyRecipe(raw: unknown): Recipe | null {
  if (!raw || typeof raw !== 'object')
    return null

  const legacy = raw as LegacyRecipe
  if (typeof legacy.id !== 'string' || typeof legacy.name !== 'string' || !Array.isArray(legacy.ingredients))
    return null

  const ingredients = cleanIngredients(legacy.ingredients as Ingredient[])
  if (ingredients.length === 0)
    return null

  return {
    id: legacy.id,
    name: legacy.name.trim(),
    categoryId: typeof legacy.categoryId === 'string' && legacy.categoryId !== 'uncategorized' ? legacy.categoryId : '',
    note: '',
    sections: [{ id: createId('sec-'), name: '', ingredients }],
  }
}

function readLegacyV2(): { recipes: Recipe[], categories: Category[] } | null {
  try {
    const raw = localStorage.getItem(V2_STORAGE_KEY)
    if (!raw)
      return null

    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object')
      return null

    const data = parsed as { recipes?: unknown, categories?: unknown }
    if (!Array.isArray(data.recipes))
      return null

    const categoriesList = Array.isArray(data.categories)
      ? data.categories.filter((category): category is Category =>
          Boolean(category)
          && typeof (category as Category).id === 'string'
          && typeof (category as Category).name === 'string'
          && (category as Category).name.trim() !== '',
        )
      : []

    const migrated = data.recipes
      .map(migrateLegacyRecipe)
      .filter((recipe): recipe is Recipe => recipe !== null)

    return { recipes: migrated, categories: categoriesList }
  }
  catch {
    return null
  }
}

function readLegacyV1(): { recipes: Recipe[], categories: Category[] } | null {
  try {
    const raw = localStorage.getItem(V1_STORAGE_KEY)
    if (!raw)
      return null

    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed))
      return null

    const migrated = parsed
      .map(migrateLegacyRecipe)
      .filter((recipe): recipe is Recipe => recipe !== null)

    return { recipes: migrated, categories: [] }
  }
  catch {
    return null
  }
}

function initialize(): void {
  if (initialized)
    return

  initialized = true
  let stored: string | null = null

  try {
    stored = localStorage.getItem(RECIPE_STORAGE_KEY)
  }
  catch {
    storageError.value = '本地数据读取失败，当前修改可能无法保存。'
    return
  }

  if (stored !== null) {
    try {
      const parsed: unknown = JSON.parse(stored)
      const data = parsed as Partial<AppData>
      if (!data || typeof data !== 'object' || data.version !== 3 || !Array.isArray(data.recipes))
        throw new Error('Invalid data')

      const rawCategories = Array.isArray(data.categories) ? data.categories : []
      const safeCategories = rawCategories.filter((category): category is Category =>
        Boolean(category)
        && typeof category.id === 'string'
        && typeof category.name === 'string'
        && category.name.trim() !== '',
      )

      const normalized = normalizeData(data.recipes.filter(isRecipe), safeCategories)
      categories.value = normalized.categories
      recipes.value = normalized.recipes
      return
    }
    catch {
      storageError.value = '本地配方数据异常，已暂时忽略；保存新配方后会重新写入。'
      return
    }
  }

  const legacy = readLegacyV2() ?? readLegacyV1()
  if (legacy) {
    const normalized = normalizeData(legacy.recipes, legacy.categories)
    categories.value = normalized.categories
    recipes.value = normalized.recipes
    if (normalized.recipes.length > 0 || normalized.categories.length > 0)
      writeData(normalized.categories, normalized.recipes)
  }
}

export function useRecipes() {
  initialize()

  function persist(nextCategories: Category[], nextRecipes: Recipe[]): boolean {
    if (!writeData(nextCategories, nextRecipes))
      return false

    categories.value = nextCategories
    recipes.value = nextRecipes
    return true
  }

  function saveRecipe(recipe: Recipe): boolean {
    const index = recipes.value.findIndex(item => item.id === recipe.id)
    const nextRecipes = index === -1
      ? [...recipes.value, recipe]
      : recipes.value.map(item => item.id === recipe.id ? recipe : item)

    return persist(categories.value, nextRecipes)
  }

  function addCategory(name: string): Category | null {    const trimmed = name.trim()
    if (!trimmed)
      return null

    const existing = categories.value.find(
      category => category.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
    )
    if (existing)
      return existing

    const category: Category = { id: createId('cat-'), name: trimmed }
    if (!persist([...categories.value, category], recipes.value))
      return null

    return category
  }

  function importShared(payload: SharePayload): ImportResult | null {
    const nextCategories = [...categories.value]
    const nextRecipes = [...recipes.value]
    let created = 0
    let updated = 0

    const resolveCategory = (name: string): string => {
      const trimmed = name.trim()
      if (!trimmed)
        return ''

      const existing = nextCategories.find(
        category => category.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
      )
      if (existing)
        return existing.id

      const category: Category = { id: createId('cat-'), name: trimmed }
      nextCategories.push(category)
      return category.id
    }

    for (const shared of payload.recipes as SharedRecipe[]) {
      const categoryId = resolveCategory(shared.category)
      const sections: RecipeSection[] = shared.sections.map(section => ({
        id: createId('sec-'),
        name: section.name,
        ingredients: section.ingredients.map(([name, amount, unit]) => ({
          id: createId('ing-'),
          name,
          amount,
          unit,
        })),
      }))

      const existingIndex = nextRecipes.findIndex(
        recipe => recipe.name.trim().toLocaleLowerCase() === shared.name.toLocaleLowerCase()
          && recipe.categoryId === categoryId,
      )

      if (existingIndex === -1) {
        nextRecipes.push({
          id: createId('recipe-'),
          name: shared.name,
          categoryId,
          note: shared.note,
          sections,
        })
        created += 1
      }
      else {
        nextRecipes[existingIndex] = {
          ...nextRecipes[existingIndex],
          note: shared.note,
          sections,
        }
        updated += 1
      }
    }

    if (!persist(nextCategories, nextRecipes))
      return null

    return { created, updated }
  }

  function deleteRecipe(id: string): boolean {
    const nextRecipes = recipes.value.filter(recipe => recipe.id !== id)
    if (nextRecipes.length === recipes.value.length)
      return false

    return persist(categories.value, nextRecipes)
  }

  function deleteCategory(id: string): { ok: boolean, removedRecipes: number } {
    const nextCategories = categories.value.filter(category => category.id !== id)
    if (nextCategories.length === categories.value.length)
      return { ok: false, removedRecipes: 0 }

    const nextRecipes = recipes.value.filter(recipe => recipe.categoryId !== id)
    const removedRecipes = recipes.value.length - nextRecipes.length
    const ok = persist(nextCategories, nextRecipes)

    return { ok, removedRecipes: ok ? removedRecipes : 0 }
  }

  return {
    recipes,
    categories,
    storageError: readonly(storageError),
    saveRecipe,
    addCategory,
    deleteRecipe,
    deleteCategory,
    importShared,
  }
}
