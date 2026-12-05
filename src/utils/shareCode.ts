import { deflateRaw, inflateRaw } from 'pako'
import type { Recipe } from '../types/recipe'

export interface SharedSection {
  name: string
  ingredients: [string, number, string][]
}

export interface SharedRecipe {
  name: string
  category: string
  note: string
  sections: SharedSection[]
}

export interface SharePayload {
  categories: string[]
  recipes: SharedRecipe[]
}

const SHARE_PREFIX = 'HOB2-'
const LEGACY_PREFIX = 'HOB1-'
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const UNIT_CODES = ['克', '毫升', '个', '袋', '根', '片', '颗', '份']
const UNIT_CUSTOM = UNIT_CODES.length

interface CompactSection {
  n: string
  i: [string, number, string][]
}

interface CompactRecipe {
  n: string
  c: string
  t?: string
  s: CompactSection[]
}

interface CompactPayload {
  v: number
  c: string[]
  r: CompactRecipe[]
}

interface LegacyCompactRecipe {
  n?: unknown
  c?: unknown
  t?: unknown
  s?: unknown
  i?: unknown
}

function toUtf8Bytes(text: string): number[] {
  if (typeof TextEncoder !== 'undefined')
    return Array.from(new TextEncoder().encode(text))

  const bytes: number[] = []
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x80) {
      bytes.push(code)
    }
    else if (code < 0x800) {
      bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F))
    }
    else if (code < 0x10000) {
      bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F))
    }
    else {
      bytes.push(
        0xF0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3F),
        0x80 | ((code >> 6) & 0x3F),
        0x80 | (code & 0x3F),
      )
    }
  }
  return bytes
}

function fromUtf8Bytes(bytes: number[]): string {
  if (typeof TextDecoder !== 'undefined')
    return new TextDecoder().decode(new Uint8Array(bytes))

  let result = ''
  let index = 0
  while (index < bytes.length) {
    const first = bytes[index++]
    if (first < 0x80) {
      result += String.fromCharCode(first)
    }
    else if (first < 0xE0) {
      const second = bytes[index++] ?? 0
      result += String.fromCharCode(((first & 0x1F) << 6) | (second & 0x3F))
    }
    else if (first < 0xF0) {
      const second = bytes[index++] ?? 0
      const third = bytes[index++] ?? 0
      result += String.fromCharCode(((first & 0x0F) << 12) | ((second & 0x3F) << 6) | (third & 0x3F))
    }
    else {
      const second = bytes[index++] ?? 0
      const third = bytes[index++] ?? 0
      const fourth = bytes[index++] ?? 0
      const codePoint = ((first & 0x07) << 18) | ((second & 0x3F) << 12) | ((third & 0x3F) << 6) | (fourth & 0x3F)
      result += String.fromCodePoint(codePoint)
    }
  }
  return result
}

function lzwDecode(codes: number[]): number[] {
  if (codes.length === 0)
    return []

  const dictionary: string[] = []
  for (let value = 0; value < 256; value += 1)
    dictionary[value] = String.fromCharCode(value)

  let nextCode = 256
  let previous = dictionary[codes[0]]
  if (previous === undefined)
    throw new Error('配方码内容无效')

  let output = previous

  for (let index = 1; index < codes.length; index += 1) {
    const code = codes[index]
    let entry = dictionary[code]

    if (entry === undefined) {
      if (code !== nextCode)
        throw new Error('配方码内容无效')
      entry = previous + previous[0]
    }

    output += entry
    dictionary[nextCode] = previous + entry[0]
    nextCode += 1
    previous = entry
  }

  return Array.from(output, char => char.charCodeAt(0))
}

function unpackNumbers(bytes: number[]): number[] {
  const values: number[] = []
  let value = 0
  let shift = 0

  for (const byte of bytes) {
    value |= (byte & 0x7F) << shift
    if (byte & 0x80) {
      shift += 7
      continue
    }

    values.push(value)
    value = 0
    shift = 0
  }

  if (shift !== 0)
    throw new Error('配方码内容无效')

  return values
}

function toBase64Url(bytes: number[]): string {
  let output = ''
  let buffer = 0
  let bits = 0

  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8

    while (bits >= 6) {
      bits -= 6
      output += BASE64_ALPHABET[(buffer >> bits) & 0x3F]
    }
  }

  if (bits > 0)
    output += BASE64_ALPHABET[(buffer << (6 - bits)) & 0x3F]

  return output
}

function fromBase64Url(text: string): number[] {
  const bytes: number[] = []
  let buffer = 0
  let bits = 0

  for (const char of text) {
    const index = BASE64_ALPHABET.indexOf(char)
    if (index === -1)
      throw new Error('配方码包含无法识别的字符')

    buffer = (buffer << 6) | index
    bits += 6

    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xFF)
    }
  }

  return bytes
}

interface CompactIngredientV2 {
  name: number
  amount: number
  unit: number
  customUnit: number
}

interface CompactSectionV2 {
  name: number
  ingredients: CompactIngredientV2[]
}

interface CompactRecipeV2 {
  name: number
  category: number
  note: number
  sections: CompactSectionV2[]
}

function writeVarint(bytes: number[], value: number): void {
  let remainder = Math.max(0, Math.round(value))
  while (remainder >= 0x80) {
    bytes.push((remainder & 0x7F) | 0x80)
    remainder >>>= 7
  }
  bytes.push(remainder)
}

function serializeCompact(payload: SharePayload): number[] {
  const pool: string[] = []
  const poolIndex = new Map<string, number>()

  const intern = (value: string): number => {
    const existing = poolIndex.get(value)
    if (existing !== undefined)
      return existing

    const index = pool.length
    pool.push(value)
    poolIndex.set(value, index)
    return index
  }

  payload.categories.forEach(name => intern(name))

  const categoryIndexMap = new Map<string, number>()
  payload.categories.forEach((name, index) => categoryIndexMap.set(name, index))

  const structure: CompactRecipeV2[] = payload.recipes.map(recipe => ({
    name: intern(recipe.name),
    category: recipe.category ? categoryIndexMap.get(recipe.category) ?? -1 : -1,
    note: recipe.note ? intern(recipe.note) : -1,
    sections: recipe.sections.map(section => ({
      name: section.name ? intern(section.name) : -1,
      ingredients: section.ingredients.map(([name, amount, unit]) => {
        const unitCode = UNIT_CODES.indexOf(unit)
        return {
          name: intern(name),
          amount: Math.max(1, Math.round(amount * 10)),
          unit: unitCode,
          customUnit: unitCode >= 0 ? -1 : intern(unit),
        }
      }),
    })),
  }))

  const bytes: number[] = [2]

  writeVarint(bytes, pool.length)
  for (const value of pool) {
    const encoded = toUtf8Bytes(value)
    writeVarint(bytes, encoded.length)
    bytes.push(...encoded)
  }

  writeVarint(bytes, payload.categories.length)
  payload.categories.forEach(name => writeVarint(bytes, poolIndex.get(name) ?? 0))

  writeVarint(bytes, structure.length)
  for (const recipe of structure) {
    writeVarint(bytes, recipe.name)
    writeVarint(bytes, recipe.category + 1)
    writeVarint(bytes, recipe.note + 1)
    writeVarint(bytes, recipe.sections.length)

    for (const section of recipe.sections) {
      writeVarint(bytes, section.name + 1)
      writeVarint(bytes, section.ingredients.length)

      for (const ingredient of section.ingredients) {
        writeVarint(bytes, ingredient.name)
        writeVarint(bytes, ingredient.amount)
        bytes.push(ingredient.unit >= 0 ? ingredient.unit : UNIT_CUSTOM)
        if (ingredient.unit < 0)
          writeVarint(bytes, ingredient.customUnit)
      }
    }
  }

  return bytes
}

function deserializeCompact(bytes: number[]): SharePayload {
  let offset = 0

  const readByte = (): number => {
    if (offset >= bytes.length)
      throw new Error('配方码内容不完整')
    return bytes[offset++]
  }

  const readVarint = (): number => {
    let value = 0
    let scale = 1
    let byte = 0

    do {
      byte = readByte()
      value += (byte & 0x7F) * scale
      scale *= 128
    } while (byte & 0x80)

    return value
  }

  const version = readByte()
  if (version !== 2)
    throw new Error('配方码版本不受支持')

  const poolSize = readVarint()
  if (poolSize > 100000)
    throw new Error('配方码内容无效')

  const pool: string[] = []
  for (let index = 0; index < poolSize; index += 1) {
    const length = readVarint()
    if (offset + length > bytes.length)
      throw new Error('配方码内容不完整')

    pool.push(fromUtf8Bytes(bytes.slice(offset, offset + length)))
    offset += length
  }

  const categoryCount = readVarint()
  const categories: string[] = []
  for (let index = 0; index < categoryCount; index += 1)
    categories.push(pool[readVarint()] ?? '')

  const recipeCount = readVarint()
  const recipes: SharedRecipe[] = []

  for (let index = 0; index < recipeCount; index += 1) {
    const name = pool[readVarint()] ?? ''
    const categoryIndex = readVarint() - 1
    const noteIndex = readVarint() - 1
    const sectionCount = readVarint()
    const sections: SharedSection[] = []

    for (let sectionIndex = 0; sectionIndex < sectionCount; sectionIndex += 1) {
      const sectionNameIndex = readVarint() - 1
      const ingredientCount = readVarint()
      const ingredients: [string, number, string][] = []

      for (let ingredientIndex = 0; ingredientIndex < ingredientCount; ingredientIndex += 1) {
        const ingredientName = pool[readVarint()] ?? ''
        const amount = readVarint() / 10
        const unitCode = readByte()
        const unit = unitCode === UNIT_CUSTOM
          ? pool[readVarint()] ?? '克'
          : UNIT_CODES[unitCode] ?? '克'

        if (!ingredientName || !Number.isFinite(amount) || amount <= 0)
          continue

        ingredients.push([ingredientName, amount, unit])
      }

      if (ingredients.length > 0) {
        sections.push({
          name: sectionNameIndex >= 0 ? pool[sectionNameIndex] ?? '' : '',
          ingredients,
        })
      }
    }

    if (!name || sections.length === 0)
      continue

    recipes.push({
      name,
      category: categoryIndex >= 0 ? categories[categoryIndex] ?? '' : '',
      note: noteIndex >= 0 ? pool[noteIndex] ?? '' : '',
      sections,
    })
  }

  if (recipes.length === 0)
    throw new Error('配方码里没有可导入的配方')

  return { categories: categories.filter(name => name.trim() !== ''), recipes }
}

export function encodeShareCode(recipes: Recipe[], categories: { id: string, name: string }[]): string {
  const payload: SharePayload = {
    categories: categories.map(category => category.name),
    recipes: recipes.map(recipe => {
      const category = categories.find(item => item.id === recipe.categoryId)
      return {
        name: recipe.name,
        category: category?.name ?? '',
        note: recipe.note || '',
        sections: recipe.sections.map(section => ({
          name: section.name,
          ingredients: section.ingredients.map(ingredient => [
            ingredient.name,
            ingredient.amount,
            ingredient.unit,
          ] as [string, number, string]),
        })),
      }
    }),
  }

  const compressed = deflateRaw(new Uint8Array(serializeCompact(payload)), { level: 9 })
  return SHARE_PREFIX + toBase64Url(Array.from(compressed))
}

function readIngredientList(value: unknown): [string, number, string][] {
  if (!Array.isArray(value))
    return []

  const result: [string, number, string][] = []
  for (const item of value) {
    if (!Array.isArray(item))
      continue

    const [name, amount, unit] = item
    if (
      typeof name !== 'string'
      || name.trim() === ''
      || typeof unit !== 'string' || unit.trim() === ''
      || typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0
    )
      continue

    result.push([name.trim(), amount, unit.trim()])
  }

  return result
}

export function decodeShareCode(code: string): SharePayload {
  const normalized = code.replace(/\s+/g, '')
  if (!normalized)
    throw new Error('请粘贴配方码')

  if (normalized.startsWith(SHARE_PREFIX)) {
    const compactBody = normalized.slice(SHARE_PREFIX.length)
    if (!compactBody)
      throw new Error('配方码不完整，请重新复制')

    try {
      return deserializeCompact(Array.from(inflateRaw(new Uint8Array(fromBase64Url(compactBody)))))
    }
    catch (error) {
      if (error instanceof Error && (error.message.includes('配方码') || error.message.includes('导入')))
        throw error

      throw new Error('配方码无法识别，请检查是否复制完整')
    }
  }

  const body = normalized.startsWith(LEGACY_PREFIX)
    ? normalized.slice(LEGACY_PREFIX.length)
    : normalized.replace(/^HOB\d?-/, '')

  if (!body)
    throw new Error('配方码不完整，请重新复制')

  let parsed: unknown
  try {
    parsed = JSON.parse(fromUtf8Bytes(lzwDecode(unpackNumbers(fromBase64Url(body)))))
  }
  catch (error) {
    if (error instanceof Error && error.message.includes('配方码'))
      throw error
    throw new Error('配方码无法识别，请检查是否复制完整')
  }

  if (!parsed || typeof parsed !== 'object')
    throw new Error('配方码内容无效')

  const compact = parsed as Partial<CompactPayload>
  if ((compact.v !== 1 && compact.v !== 2) || !Array.isArray(compact.c) || !Array.isArray(compact.r))
    throw new Error('配方码版本不受支持')

  const categories = compact.c.filter((name): name is string => typeof name === 'string' && name.trim() !== '')
  const recipes: SharedRecipe[] = []

  for (const raw of compact.r) {
    const item = raw as LegacyCompactRecipe
    if (!item || typeof item !== 'object')
      continue

    const name = typeof item.n === 'string' ? item.n.trim() : ''
    if (!name)
      continue

    const sections: SharedSection[] = []

    if (Array.isArray(item.s)) {
      for (const rawSection of item.s) {
        if (!rawSection || typeof rawSection !== 'object')
          continue

        const section = rawSection as CompactSection
        const ingredients = readIngredientList(section.i)
        if (ingredients.length === 0)
          continue

        sections.push({
          name: typeof section.n === 'string' ? section.n.trim() : '',
          ingredients,
        })
      }
    }
    else {
      const ingredients = readIngredientList(item.i)
      if (ingredients.length > 0)
        sections.push({ name: '', ingredients })
    }

    if (sections.length === 0)
      continue

    recipes.push({
      name,
      category: typeof item.c === 'string' ? item.c.trim() : '',
      note: typeof item.t === 'string' ? item.t.trim() : '',
      sections,
    })
  }

  if (recipes.length === 0)
    throw new Error('配方码里没有可导入的配方')

  return { categories, recipes }
}
