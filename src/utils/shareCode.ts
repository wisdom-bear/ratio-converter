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

const SHARE_PREFIX = 'HOB1-'
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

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

function lzwEncode(bytes: number[]): number[] {
  const dictionary = new Map<string, number>()
  for (let value = 0; value < 256; value += 1)
    dictionary.set(String.fromCharCode(value), value)

  const codes: number[] = []
  let nextCode = 256
  let current = ''

  for (const byte of bytes) {
    const char = String.fromCharCode(byte)
    const combined = current + char
    if (dictionary.has(combined)) {
      current = combined
      continue
    }

    codes.push(dictionary.get(current)!)
    dictionary.set(combined, nextCode)
    nextCode += 1
    current = char
  }

  if (current !== '')
    codes.push(dictionary.get(current)!)

  return codes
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

function packNumbers(values: number[]): number[] {
  const bytes: number[] = []

  for (const value of values) {
    let remainder = value
    while (remainder >= 0x80) {
      bytes.push((remainder & 0x7F) | 0x80)
      remainder >>>= 7
    }
    bytes.push(remainder)
  }

  return bytes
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

export function encodeShareCode(recipes: Recipe[], categories: { id: string, name: string }[]): string {
  const compact: CompactPayload = {
    v: 2,
    c: categories.map(category => category.name),
    r: recipes.map(recipe => {
      const category = categories.find(item => item.id === recipe.categoryId)
      return {
        n: recipe.name,
        c: category?.name ?? '',
        t: recipe.note || undefined,
        s: recipe.sections.map(section => ({
          n: section.name,
          i: section.ingredients.map(ingredient => [
            ingredient.name,
            ingredient.amount,
            ingredient.unit,
          ] as [string, number, string]),
        })),
      }
    }),
  }

  const bytes = toUtf8Bytes(JSON.stringify(compact))
  return SHARE_PREFIX + toBase64Url(packNumbers(lzwEncode(bytes)))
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

  const body = normalized.startsWith(SHARE_PREFIX)
    ? normalized.slice(SHARE_PREFIX.length)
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
