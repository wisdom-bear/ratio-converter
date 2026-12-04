export interface Ingredient {
  id: string
  name: string
  amount: number
  unit: string
}

export interface RecipeSection {
  id: string
  name: string
  ingredients: Ingredient[]
}

export interface Recipe {
  id: string
  name: string
  categoryId: string
  note: string
  sections: RecipeSection[]
}

export interface Category {
  id: string
  name: string
}

export interface AppData {
  version: 3
  categories: Category[]
  recipes: Recipe[]
}

export function getAllIngredients(recipe: Recipe): Ingredient[] {
  return recipe.sections.flatMap(section => section.ingredients)
}

export function countIngredients(recipe: Recipe): number {
  return recipe.sections.reduce((total, section) => total + section.ingredients.length, 0)
}
