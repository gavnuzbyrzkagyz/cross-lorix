'use strict'
// Превращает обычную русскую фразу в список команд.
// Важно: \b и \w в JS не работают с кириллицей, поэтому ищем по словам.

const RESOURCES = [
  ['wood', /^(дерев|древес|брев|бревн|дров|wood)/],
  ['stone', /^(кам(ень|ня|ни|ней|ушк)|булыж|stone)/],
  ['coal', /^(угол|угл|coal)/],
  ['iron', /^(желез|iron)/],
  ['gold', /^(золот|gold)/],
  ['diamond', /^(алмаз|diamond)/],
  ['redstone', /^(редстоун|редстон|redstone)/],
  ['lapis', /^(лазур|lapis)/],
  ['emerald', /^(изумруд|emerald)/],
  ['copper', /^(мед(ь|и|ную|ной)$|copper)/],
  ['dirt', /^(земл|dirt)/],
  ['sand', /^(песок|песк|sand)/],
  ['gravel', /^(грави|gravel)/],
  ['clay', /^(глин|clay)/],
  ['ore', /^(руд|ore)/] // «руду» без уточнения: последней, чтобы «железную руду» поняли как железо
]

const TOOLS = [
  ['pickaxe', /^(кирк|кирок)/], ['axe', /^топор/], ['sword', /^меч/], ['shovel', /^лопат/], ['hoe', /^мотыг/]
]
const ITEMS = [
  ['crafting_table', /^верстак/], ['furnace', /^печ(ь|к|и)/], ['chest', /^сундук/],
  ['torch', /^факел/], ['stick', /^пал(к|ок)/], ['planks', /^дос(к|ок)/]
]
const EVERYONE = /^(все|всем|ребят|пацан|друзья|парни|народ|команда|боты)/

const words = text => text.toLowerCase().replace(/ё/g, 'е').match(/[a-zа-я0-9_]+/g) || []
const has = (ws, re) => ws.some(w => re.test(w))
const pick = (ws, table) => { for (const [key, re] of table) if (has(ws, re)) return key }

function amount (ws) {
  const n = ws.find(w => /^\d+$/.test(w))
  const num = n ? Math.max(1, Math.min(2304, parseInt(n, 10))) : null
  if (has(ws, /^полстак/)) return 32
  if (has(ws, /^стак/)) return Math.min(2304, (num || 1) * 64)
  return num
}

function parseOne (text) {
  const ws = words(text)
  const s = ws.join(' ')
  if (!ws.length) return null
  const n = amount(ws)
  const res = pick(ws, RESOURCES)

  if (has(ws, /^(стой|стоп|стоять|хватит|отмен|отбой|остановис|замри|stop)/)) return { type: 'stop' }
  if (has(ws, /^(помощь|команды|умеешь|умеете|help)/)) return { type: 'help' }
  if (has(ws, /^запомни/) && has(ws, /^(дом|баз)/)) return { type: 'sethome' }
  if (has(ws, /^домой$/) || /(на базу|в дом)( |$)/.test(s)) return { type: 'home' }

  const make = has(ws, /^(постро|строй|строи|сдела|скрафт|крафт|смастер|возвед|создай|build)/)
  if (make && has(ws, /^(дом|дома|домик|хат|хижин|убежищ)/)) {
    return { type: 'house', big: has(ws, /^(больш|огромн)/), material: res === 'stone' ? 'stone' : 'wood' }
  }
  if (has(ws, /^(сложи|положи|выгруз|разгруз|сложит)/)) return { type: 'deposit' }
  if (make) {
    const tool = pick(ws, TOOLS)
    if (tool) {
      const tier = has(ws, /^алмаз/) ? 'diamond' : has(ws, /^желез/) ? 'iron' : has(ws, /^(дерев)/) ? 'wooden' : 'stone'
      return { type: 'craft', item: tier + '_' + tool, count: 1 }
    }
    const item = pick(ws, ITEMS)
    if (item) return { type: 'craft', item, count: n || 1 }
  }
  if (/что (у тебя|у вас|есть|в инвентаре)/.test(s) || has(ws, /^инвентар/)) return { type: 'inventory' }
  if (/где (ты|вы)|как (ты|вы|дела)|что (ты )?дела(ешь|ете)/.test(s) || has(ws, /^статус/)) return { type: 'status' }

  if (/за мной/.test(s) || has(ws, /^(следуй|пошли|идем|погнали|follow)/)) return { type: 'follow' }
  if (/ко мне/.test(s) || has(ws, /^(сюда|подойди|подойдите|come)/)) return { type: 'come' }
  if (has(ws, /^(защищ|защит|охран|прикр|guard)/) ||
      (has(ws, /^(убей|убив|бей|зачист|мочи)/) && has(ws, /^(моб|монстр|зомби|скелет|крипер|паук)/))) return { type: 'guard' }
  if (has(ws, /^(убей|атак|бей|мочи)/) && !has(ws, /^(коров|свин|кур|овц|овеч)/)) return { type: 'noplayers' }

  if (has(ws, /^(спать|спи|спите|ложись|ложитесь)$/)) return { type: 'sleep' }
  if (has(ws, /^(урожай|пшениц|ферм)/)) return { type: 'harvest' }
  if (has(ws, /^(поешь|поешьте|ешь|покушай)$/)) return { type: 'eat' }
  if (has(ws, /^(дай|дайте|отдай|отдайте|принес|скинь|кинь)/)) {
    if (res && res !== 'ore') return { type: 'give', resource: res, count: n }
    if (has(ws, /^(все|всё)$/) || /дай лут/.test(s)) return { type: 'giveall' }
  }
  if (has(ws, /^(еду|еды|мяс|охот|коров|свин|кур(иц|ы)|овц|овеч)/)) return { type: 'hunt', count: n || 5 }
  if (res && has(ws, /^(добуд|добыв|добыт|добыч|копа|накопа|вскопа|выкопа|руби|наруб|сруб|поруб|собер|собир|най(д|т)|ищи|поищ|принес|нужн|шахт|mine|get)/)) {
    return { type: 'gather', resource: res, count: n }
  }
  if (res && ws.length <= 3) return { type: 'gather', resource: res, count: n }
  if (has(ws, /^(привет|здаров|здоров|ку|хай|hello|hi)$/)) return { type: 'hello' }
  if (has(ws, /^(спасибо|спс|молодец|молодцы|красав)/)) return { type: 'thanks' }
  return null
}

// «добудь дерево, потом построй дом» -> две команды подряд
function parse (text) {
  const parts = text.split(/[,;.]?\s+(?:а\s+)?(?:и\s+)?(?:потом|затем|после этого)\s+/i)
  const out = parts.map(parseOne)
  if (out.some(c => !c)) return parts.length === 1 ? [] : out.filter(Boolean)
  return out
}

// Кому адресовано. names: [{ name, aliases }]. Возвращает { to: [имена] | null, text }
function address (text, names) {
  let rest = text.trim()
  const to = []
  for (;;) {
    const m = rest.match(/^@?([a-zа-яё0-9_]+)[\s,:!]*/i)
    if (!m) break
    const w = m[1].toLowerCase()
    const hit = names.find(f => f.name.toLowerCase() === w || (f.aliases || []).some(a => a.toLowerCase() === w))
    if (hit) to.push(hit.name)
    else if (EVERYONE.test(w)) names.forEach(f => to.push(f.name))
    else if (!(w === 'и' && to.length)) break
    rest = rest.slice(m[0].length)
  }
  return { to: to.length ? [...new Set(to)] : null, text: rest }
}

module.exports = { parse, address }
