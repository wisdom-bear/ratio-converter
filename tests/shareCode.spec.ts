import { describe, expect, it } from 'vitest'
import type { Category, Recipe } from '../src/types/recipe'
import { decodeShareCode, encodeShareCode } from '../src/utils/shareCode'

const categories: Category[] = [
  { id: 'cat-sauce', name: '酱汁' },
  { id: 'cat-rice', name: '寿司饭' },
]

const recipes: Recipe[] = [
  {
    id: 'recipe-marinate',
    name: '腌肉',
    categoryId: '',
    note: '腌 2 小时后使用',
    sections: [
      {
        id: 'main',
        name: '',
        ingredients: [
          { id: 'soy-1', name: '生抽', amount: 15, unit: '克' },
          { id: 'pepper-1', name: '黑胡椒', amount: 2, unit: '克' },
          { id: 'egg-white', name: '蛋清', amount: 1, unit: '颗' },
          { id: 'oil', name: '油', amount: 30, unit: '克' },
          { id: 'pork', name: '猪肉沫', amount: 300, unit: '克' },
        ],
      },
      {
        id: 'sauce',
        name: '配料',
        ingredients: [
          { id: 'pepper-2', name: '黑胡椒', amount: 4, unit: '克' },
          { id: 'msg', name: '鸡精', amount: 5, unit: '克' },
          { id: 'sugar', name: '白糖', amount: 8, unit: '克' },
        ],
      },
      {
        id: 'extra',
        name: '',
        ingredients: [
          { id: 'garlic', name: '蒜沫', amount: 30, unit: '克' },
          { id: 'onion', name: '洋葱', amount: 70, unit: '克' },
        ],
      },
    ],
  },
  {
    id: 'recipe-rice',
    name: '寿司饭',
    categoryId: 'cat-rice',
    note: '',
    sections: [
      {
        id: 'rice-main',
        name: '',
        ingredients: [
          { id: 'rice', name: '米饭', amount: 500, unit: '克' },
          { id: 'vinegar', name: '寿司醋', amount: 60, unit: '毫升' },
        ],
      },
    ],
  },
]

describe('配方码', () => {
  it('导出码带前缀，可完整还原分组结构', () => {
    const code = encodeShareCode(recipes, categories)
    expect(code.startsWith('HOB2-')).toBe(true)

    const decoded = decodeShareCode(code)
    expect(decoded.recipes).toHaveLength(2)
    expect(decoded.recipes[0].name).toBe('腌肉')
    expect(decoded.recipes[0].category).toBe('')
    expect(decoded.recipes[0].note).toBe('腌 2 小时后使用')
    expect(decoded.recipes[0].sections).toHaveLength(3)
    expect(decoded.recipes[0].sections[1]).toEqual({
      name: '配料',
      ingredients: [
        ['黑胡椒', 4, '克'],
        ['鸡精', 5, '克'],
        ['白糖', 8, '克'],
      ],
    })
    expect(decoded.recipes[0].sections[2].name).toBe('')
    expect(decoded.recipes[1].category).toBe('寿司饭')
  })

  it('单配方导出只包含该配方', () => {
    const code = encodeShareCode([recipes[1]], categories)
    const decoded = decodeShareCode(code)

    expect(decoded.recipes).toHaveLength(1)
    expect(decoded.recipes[0].name).toBe('寿司饭')
    expect(decoded.recipes[0].sections[0].ingredients).toHaveLength(2)
  })

  it('忽略复制时带入的空白和换行', () => {
    const code = encodeShareCode(recipes, categories)
    const messy = `  ${code.slice(0, 20)}\n${code.slice(20)}  `

    expect(decodeShareCode(messy).recipes).toHaveLength(2)
  })

  it('兼容旧版扁平食材码', () => {
    const legacy = {
      v: 1,
      c: [],
      r: [{ n: '厚蛋', c: '', i: [['鸡蛋', 10, '个'], ['淀粉', 130, '克']] }],
    }

    const payload = decodeShareCode(encodeLegacy(legacy))
    expect(payload.recipes[0].sections).toEqual([
      {
        name: '',
        ingredients: [['鸡蛋', 10, '个'], ['淀粉', 130, '克']],
      },
    ])
  })

  it('拒绝空内容和损坏的码', () => {
    expect(() => decodeShareCode('')).toThrow()
    expect(() => decodeShareCode('HOB1-@@@@')).toThrow()
    expect(() => decodeShareCode('HOB1-abcdef')).toThrow()
  })
})

function encodeLegacy(payload: unknown): string {
  return `HOB1-${base64UrlOf(packVarint(lzw(JSON.stringify(payload))))}`
}

function lzw(text: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(text))
  const dictionary = new Map<string, number>()
  for (let value = 0; value < 256; value += 1)
    dictionary.set(String.fromCharCode(value), value)

  const codes: number[] = []
  let nextCode = 256
  let current = ''

  for (const byte of bytes) {
    const char = String.fromCharCode(byte)
    if (dictionary.has(current + char)) {
      current += char
      continue
    }
    codes.push(dictionary.get(current)!)
    dictionary.set(current + char, nextCode)
    nextCode += 1
    current = char
  }

  if (current !== '')
    codes.push(dictionary.get(current)!)

  return codes
}

function packVarint(values: number[]): number[] {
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

function base64UrlOf(bytes: number[]): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let output = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 6) {
      bits -= 6
      output += alphabet[(buffer >> bits) & 0x3F]
    }
  }
  if (bits > 0)
    output += alphabet[(buffer << (6 - bits)) & 0x3F]
  return output
}
