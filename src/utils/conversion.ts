import type { Recipe } from '../types/recipe'
import { getAllIngredients } from '../types/recipe'

export type ConversionResult =
  | { ok: true; amounts: Record<string, string>; factor: number }
  | { ok: false; error: string }

export function parsePositiveAmount(value: string): number | null {
  const normalized = value.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized))
    return null

  const amount = Number(normalized)
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

export function formatAmount(value: number): string {
  if (!Number.isFinite(value) || value < 0)
    throw new Error('用量必须是非负有限数字')

  return String(Number(value.toFixed(2)))
}

export function scaleRecipe(
  recipe: Recipe,
  baseIngredientId: string,
  targetInput: string,
): ConversionResult {
  const ingredients = getAllIngredients(recipe)
  const baseIngredient = ingredients.find(item => item.id === baseIngredientId)
  if (!baseIngredient)
    return { ok: false, error: '找不到作为基准的食材' }

  const targetAmount = parsePositiveAmount(targetInput)
  if (targetAmount === null)
    return { ok: false, error: '请输入大于 0 的数字' }

  if (!Number.isFinite(baseIngredient.amount) || baseIngredient.amount <= 0)
    return { ok: false, error: '基准食材的原始用量必须大于 0' }

  const factor = targetAmount / baseIngredient.amount
  if (!Number.isFinite(factor) || factor <= 0)
    return { ok: false, error: '换算比例无效' }

  const amounts: Record<string, string> = {}
  for (const ingredient of ingredients) {
    if (!Number.isFinite(ingredient.amount) || ingredient.amount <= 0)
      return { ok: false, error: `${ingredient.name || '食材'}的原始用量必须大于 0` }

    const result = ingredient.amount * factor
    if (!Number.isFinite(result))
      return { ok: false, error: '换算结果超出可计算范围' }

    amounts[ingredient.id] = formatAmount(result)
  }

  return { ok: true, amounts, factor }
}
