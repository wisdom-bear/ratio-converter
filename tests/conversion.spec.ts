import { describe, expect, it } from 'vitest'
import type { Recipe } from '../src/types/recipe'
import { formatAmount, parsePositiveAmount, scaleRecipe } from '../src/utils/conversion'

function createThickEggRecipe(): Recipe {
  return {
    id: 'recipe-thick-egg',
    name: '厚蛋',
    categoryId: '',
    note: '',
    sections: [
      {
        id: 'section-main',
        name: '',
        ingredients: [
          { id: 'eggs', name: '鸡蛋', amount: 10, unit: '个' },
          { id: 'starch', name: '淀粉', amount: 130, unit: '克' },
          { id: 'water', name: '水', amount: 370, unit: '克' },
        ],
      },
    ],
  }
}

describe('scaleRecipe', () => {
  it('鸡蛋从 10 个改为 20 个时，其他食材按两倍换算', () => {
    const result = scaleRecipe(createThickEggRecipe(), 'eggs', '20')

    expect(result).toMatchObject({
      ok: true,
      factor: 2,
      amounts: {
        eggs: '20',
        starch: '260',
        water: '740',
      },
    })
  })

  it('可以直接从淀粉反算鸡蛋和水', () => {
    const result = scaleRecipe(createThickEggRecipe(), 'starch', '65')

    expect(result).toMatchObject({
      ok: true,
      factor: 0.5,
      amounts: {
        eggs: '5',
        starch: '65',
        water: '185',
      },
    })
  })

  it('跨分组一起换算', () => {
    const recipe: Recipe = {
      id: 'recipe-marinate',
      name: '腌肉',
      categoryId: '',
      note: '',
      sections: [
        {
          id: 'main',
          name: '主料',
          ingredients: [
            { id: 'pork', name: '猪肉沫', amount: 300, unit: '克' },
            { id: 'egg', name: '蛋清', amount: 1, unit: '颗' },
          ],
        },
        {
          id: 'sauce',
          name: '配料',
          ingredients: [
            { id: 'pepper', name: '黑胡椒', amount: 4, unit: '克' },
            { id: 'wine', name: '红酒', amount: 19, unit: '克' },
          ],
        },
        {
          id: 'extra',
          name: '',
          ingredients: [
            { id: 'onion', name: '洋葱', amount: 70, unit: '克' },
          ],
        },
      ],
    }

    const result = scaleRecipe(recipe, 'pork', '600')

    expect(result).toMatchObject({
      ok: true,
      amounts: {
        pork: '600',
        egg: '2',
        pepper: '8',
        wine: '38',
        onion: '140',
      },
    })
  })

  it('支持小数输入，并始终基于原始配方切换基准', () => {
    const recipe = createThickEggRecipe()
    const decimalResult = scaleRecipe(recipe, 'eggs', '2.5')
    const nextResult = scaleRecipe(recipe, 'water', '74')

    expect(decimalResult).toMatchObject({
      ok: true,
      amounts: {
        eggs: '2.5',
        starch: '32.5',
        water: '92.5',
      },
    })
    expect(nextResult).toMatchObject({
      ok: true,
      amounts: {
        eggs: '2',
        starch: '26',
        water: '74',
      },
    })
  })

  it.each(['', ' ', 'abc', '-1', '0', '1,000', '1e2', 'Infinity'])('拒绝非法输入 %j', (input) => {
    const result = scaleRecipe(createThickEggRecipe(), 'eggs', input)
    expect(result.ok).toBe(false)
  })

  it('拒绝不存在的基准食材', () => {
    expect(scaleRecipe(createThickEggRecipe(), 'missing', '20').ok).toBe(false)
  })

  it('拒绝原始用量为零的配方', () => {
    const recipe = createThickEggRecipe()
    recipe.sections[0].ingredients[0].amount = 0

    expect(scaleRecipe(recipe, 'eggs', '20').ok).toBe(false)
  })
})

describe('parsePositiveAmount', () => {
  it('接受普通小数和省略整数部分的小数', () => {
    expect(parsePositiveAmount(' 2.5 ')).toBe(2.5)
    expect(parsePositiveAmount('.5')).toBe(0.5)
  })
})

describe('formatAmount', () => {
  it('最多保留两位小数并去掉末尾零', () => {
    expect(formatAmount(260)).toBe('260')
    expect(formatAmount(12.34)).toBe('12.34')
    expect(formatAmount(12.345)).toBe('12.35')
    expect(formatAmount(0.5)).toBe('0.5')
  })

  it('拒绝无效数值', () => {
    expect(() => formatAmount(Number.NaN)).toThrow()
    expect(() => formatAmount(Number.POSITIVE_INFINITY)).toThrow()
    expect(() => formatAmount(-1)).toThrow()
  })
})
