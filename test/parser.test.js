'use strict'
const test = require('node:test')
const assert = require('node:assert')
const { parse, address } = require('../src/parser')
const { plan } = require('../src/house')

const cases = {
  'добудь дерево': { type: 'gather', resource: 'wood' },
  'накопай 20 камня': { type: 'gather', resource: 'stone', count: 20 },
  'найди руду': { type: 'gather', resource: 'ore' },
  'добудь железную руду': { type: 'gather', resource: 'iron' },
  'найди алмазы': { type: 'gather', resource: 'diamond' },
  'добудь стак угля': { type: 'gather', resource: 'coal', count: 64 },
  'построй дом': { type: 'house', material: 'wood', big: false },
  'построй большой дом из камня': { type: 'house', material: 'stone', big: true },
  'защищай меня': { type: 'guard' },
  'убей зомби': { type: 'guard' },
  'убей Васю': { type: 'noplayers' },
  'сделай железную кирку': { type: 'craft', item: 'iron_pickaxe' },
  'скрафти меч': { type: 'craft', item: 'stone_sword' },
  'за мной': { type: 'follow' },
  'иди ко мне': { type: 'come' },
  'иди домой': { type: 'home' },
  'запомни дом': { type: 'sethome' },
  'сложи все в сундук': { type: 'deposit' },
  'дай 10 дерева': { type: 'give', resource: 'wood', count: 10 },
  'что у тебя есть': { type: 'inventory' },
  'добудь еду': { type: 'hunt' },
  стой: { type: 'stop' }
}
for (const [text, want] of Object.entries(cases)) {
  test(text, () => {
    const got = parse(text)
    assert.equal(got.length, 1)
    for (const k in want) assert.equal(got[0][k], want[k], k)
  })
}
test('цепочка команд', () => {
  assert.deepEqual(parse('добудь дерево, потом построй дом, а потом иди ко мне').map(c => c.type), ['gather', 'house', 'come'])
})
test('обычный разговор не команда', () => assert.deepEqual(parse('сегодня хорошая погода в городе'), []))
test('обращение по имени', () => {
  const names = [{ name: 'Lorik', aliases: ['лорик'] }, { name: 'Kross', aliases: ['кросс'] }]
  assert.deepEqual(address('Лорик, добудь дерево', names), { to: ['Lorik'], text: 'добудь дерево' })
  assert.deepEqual(address('лорик и кросс за мной', names).to, ['Lorik', 'Kross'])
  assert.deepEqual(address('ребята, стоп', names).to, ['Lorik', 'Kross'])
  assert.equal(address('добудь дерево', names).to, null)
})
test('чертёж дома без повторов', () => {
  const p = plan(5); const all = [...p.walls, ...p.windows, ...p.roof].map(String)
  assert.equal(all.length, 71); assert.equal(new Set(all).size, 71)
})
