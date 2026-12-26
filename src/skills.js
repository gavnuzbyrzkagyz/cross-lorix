'use strict'
const { goals } = require('mineflayer-pathfinder')
const { Vec3 } = require('vec3')
const { R, LEAVES, PLANKS, isFree, MANMADE } = require('./resources')
const house = require('./house')

const items = ctx => ctx.bot.inventory.items()
const count = (ctx, re) => items(ctx).filter(i => re.test(i.name)).reduce((s, i) => s + i.count, 0)
const exact = name => new RegExp(`^${name}$`)
const TIERS = ['wooden', 'stone', 'iron', 'diamond', 'netherite']

// ---------- Добыча ----------
function isTree (ctx, pos) {
  let p = pos
  for (let i = 0; i < 30; i++) { const up = ctx.bot.blockAt(p.offset(0, 1, 0)); if (up && R.wood.block.test(up.name)) p = up.position; else break }
  for (let x = -2; x <= 2; x++) for (let y = -1; y <= 2; y++) for (let z = -2; z <= 2; z++) {
    const b = ctx.bot.blockAt(p.offset(x, y, z)); if (b && LEAVES.test(b.name)) return true
  }
  return false
}

function findTarget (ctx, key, skip) {
  const bot = ctx.bot
  const res = key === 'ore' ? /^(deepslate_|lit_)?(coal|iron|copper|gold|lapis|redstone|diamond|emerald)_ore$/ : R[key].block
  const ids = bot.registry.blocksArray.filter(b => res.test(b.name)).map(b => b.id)
  if (!ids.length) return null
  const list = bot.findBlocks({ matching: ids, maxDistance: 64, count: 200 })
  const me = bot.entity.position
  return list
    .filter(p => !skip.has(String(p)) && !ctx.team.claimed(p, ctx.friend.name) && !ctx.team.inHouse(p))
    .filter(p => key !== 'wood' || isTree(ctx, p))
    // копать вверх-вниз дороже, чем идти рядом
    .sort((a, b) => cost(a, me) - cost(b, me))[0] || null
}
const cost = (p, me) => Math.hypot(p.x - me.x, p.z - me.z) + Math.abs(p.y - me.y) * 1.5

async function dig (ctx, pos) {
  const bot = ctx.bot
  await ctx.goto(new goals.GoalLookAtBlock(pos, bot.world, { reach: 4 }))
  await ctx.calm()
  const block = bot.blockAt(pos)
  if (!block || isFree(block)) return
  const tool = bot.pathfinder.bestHarvestTool(block)
  if (tool) await bot.equip(tool, 'hand')
  await bot.dig(block, true)
  ctx.check()
}

async function pickup (ctx, around) {
  await ctx.sleep(350)
  for (let i = 0; i < 6; i++) {
    const drop = Object.values(ctx.bot.entities).filter(e => /^item(_stack)?$/i.test(e.name || '') && e.position.distanceTo(around) < 7)
      .sort((a, b) => a.position.distanceTo(ctx.bot.entity.position) - b.position.distanceTo(ctx.bot.entity.position))[0]
    if (!drop) return
    try { await ctx.goto(new goals.GoalNear(drop.position.x, drop.position.y, drop.position.z, 0.8), 8000) } catch (e) { if (e.cancelled) throw e; return }
    await ctx.sleep(250)
  }
}

async function explore (ctx, key, attempt) {
  const bot = ctx.bot; const p = bot.entity.position.floored()
  const level = key === 'ore' ? 16 : R[key].level
  const angle = attempt * 2.4 + ctx.team.friends.indexOf(ctx.friend) * 2.1 // каждый друг ищет в своей стороне
  if (level === undefined) {
    ctx.friend.doing = 'разведываю местность'
    const g = new goals.GoalNearXZ(Math.round(p.x + Math.cos(angle) * 48), Math.round(p.z + Math.sin(angle) * 48), 4)
    return ctx.goto(g, 90000)
  }
  const deep = (bot.game.minY || 0) < 0
  const y = level === null ? p.y - 6 : Array.isArray(level) ? level[deep ? 1 : 0] : Math.min(level, p.y)
  ctx.friend.doing = `копаю шахту на высоте ${y}`
  return ctx.goto(new goals.GoalNear(Math.round(p.x + Math.cos(angle) * 20), y, Math.round(p.z + Math.sin(angle) * 20), 2), 180000)
}

async function gather (ctx, key, want) {
  if (key !== 'ore' && R[key].tier !== undefined) await ensureTool(ctx, 'pickaxe', R[key].tier)
  if (key === 'ore') await ensureTool(ctx, 'pickaxe', 1)
  const drop = key === 'ore' ? /^(coal|raw_(iron|copper|gold)|(iron|gold|copper)_ore|lapis_lazuli|redstone|diamond|emerald)$/ : R[key].drop
  const title = key === 'ore' ? 'руду' : R[key].title
  const start = count(ctx, drop); const skip = new Set(); let lost = 0; let misses = 0
  while (count(ctx, drop) - start < want) {
    ctx.check()
    ctx.friend.doing = `добываю ${title}: ${count(ctx, drop) - start}/${want}`
    if (ctx.bot.inventory.emptySlotCount() === 0) ctx.fail('Инвентарь полный. Скажи «сложи в сундук»')
    const pos = findTarget(ctx, key, skip)
    if (!pos) {
      if (lost >= 6) ctx.fail(`Обыскал всё вокруг, нашёл ${count(ctx, drop) - start} из ${want} (${title})`)
      try { await explore(ctx, key, lost) } catch (e) { if (e.cancelled) throw e }
      lost++; continue
    }
    if (!ctx.team.claim(pos, ctx.friend.name)) continue
    // Кирка могла сломаться по дороге
    if (key === 'ore' || R[key].tier !== undefined) await ensureTool(ctx, 'pickaxe', key === 'ore' ? 1 : R[key].tier)
    const before = count(ctx, drop)
    try {
      await dig(ctx, pos); await pickup(ctx, pos)
      if (count(ctx, drop) > before) misses = 0; else misses++
    } catch (e) {
      if (e.cancelled || e.problem) throw e
      ctx.friend.debug(e); skip.add(String(pos)); misses++
    } finally { ctx.team.release(pos) }
    const now = ctx.bot.blockAt(pos)
    if (now && !isFree(now) && misses) skip.add(String(pos))
    if (misses >= 15) ctx.fail(`Не могу добраться до блоков (${title})`)
  }
}

// ---------- Крафт ----------
async function placeNear (ctx, name) {
  const bot = ctx.bot; const me = bot.entity.position.floored()
  for (const r of [1, 2]) for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) for (const y of [0, 1, -1]) {
    if (!x && !z) continue
    const at = bot.blockAt(me.offset(x, y, z)); const under = bot.blockAt(me.offset(x, y - 1, z))
    if (!at || !under || !isFree(at) || under.boundingBox !== 'block' || MANMADE.test(under.name)) continue
    if (Object.values(bot.entities).some(e => e.position.distanceTo(at.position.offset(0.5, 0, 0.5)) < 0.9)) continue
    const item = items(ctx).find(i => i.name === name)
    if (!item) return null
    try {
      await bot.equip(item, 'hand'); await bot.placeBlock(under, new Vec3(0, 1, 0)); ctx.check()
      const placed = bot.blockAt(at.position)
      if (placed && placed.name.endsWith(name)) return placed
    } catch (e) { ctx.check(); ctx.friend.debug(e) }
  }
  return null
}

async function station (ctx, name) {
  const re = name === 'furnace' ? /^(lit_)?furnace$/ : exact(name)
  const ids = ctx.bot.registry.blocksArray.filter(b => re.test(b.name)).map(b => b.id)
  let block = ctx.bot.findBlock({ matching: ids, maxDistance: 24 })
  if (block) {
    try { await ctx.goto(new goals.GoalNear(block.position.x, block.position.y, block.position.z, 2), 30000); return block } catch (e) { if (e.cancelled) throw e }
  }
  await ensure(ctx, name, 1)
  await ctx.calm()
  block = await placeNear(ctx, name)
  return block || ctx.fail(`Некуда поставить: ${ru(name)}`)
}

// Новые версии присылают инвентарь с опозданием: без паузы второй крафт подряд зависает
async function craftOnce (ctx, recipe, table) {
  let timer
  const work = ctx.bot.craft(recipe, 1, table)
  const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('крафт завис')), 8000) })
  try {
    await Promise.race([work, late]); await ctx.sleep(400); return true
  } catch (e) {
    work.catch(() => {})
    ctx.check(); ctx.friend.debug(e)
    ctx.bot.closeWindow(ctx.bot.currentWindow || ctx.bot.inventory) // сервер вернёт вещи из сетки
    await ctx.sleep(1000)
    return false
  } finally { clearTimeout(timer) }
}

async function craft (ctx, re, times = 1, table = null) {
  await ctx.calm()
  for (const it of ctx.bot.registry.itemsArray.filter(i => re.test(i.name))) {
    const r = ctx.bot.recipesFor(it.id, null, 1, table)[0]
    if (!r) continue
    let done = 0
    for (; done < times; done++) {
      if (done && !ctx.bot.recipesFor(it.id, null, 1, table).length) break
      if (!await craftOnce(ctx, r, table)) return done
    }
    return done
  }
  return 0
}

const RECIPES = { // сколько выходит за раз, нужен ли верстак, что нужно
  stick: { out: 4, need: { planks: 2 } },
  crafting_table: { out: 1, need: { planks: 4 } },
  torch: { out: 4, need: { stick: 1, coal: 1 } },
  chest: { out: 1, table: true, need: { planks: 8 } },
  furnace: { out: 1, table: true, need: { cobblestone: 8 } }
}
const TOOL_COST = { pickaxe: 3, axe: 3, sword: 2, shovel: 1, hoe: 2 }
const MATERIAL = { wooden: 'planks', stone: 'cobblestone', iron: 'iron_ingot', diamond: 'diamond' }
const RU = { stick: 'палки', crafting_table: 'верстак', torch: 'факелы', chest: 'сундук', furnace: 'печка', planks: 'доски', wooden: 'деревянный', stone: 'каменный', iron: 'железный', diamond: 'алмазный', pickaxe: 'кирка', axe: 'топор', sword: 'меч', shovel: 'лопата', hoe: 'мотыга' }
const ru = name => {
  if (RU[name]) return RU[name]
  const [t, k] = name.split('_'); if (!RU[t] || !RU[k]) return name
  return `${/^(pickaxe|shovel|hoe)$/.test(k) ? RU[t].replace(/ый$/, 'ая') : RU[t]} ${RU[k]}`
}

// Главная «умная» часть: чего не хватает, то друг добудет или скрафтит сам
async function ensure (ctx, name, n) {
  ctx.check()
  if (name === 'planks') {
    let guard = 0
    while (count(ctx, PLANKS) < n) {
      if (guard++ > 60) ctx.fail('Не получается сделать доски')
      const need = Math.ceil((n - count(ctx, PLANKS)) / 4)
      if (count(ctx, R.wood.drop) < need) await gather(ctx, 'wood', need - count(ctx, R.wood.drop))
      if (!await craft(ctx, PLANKS, need)) await ctx.sleep(500)
    }
    return
  }
  if (name === 'cobblestone') { const have = count(ctx, R.stone.drop); if (have < n) await gather(ctx, 'stone', n - have); return }
  if (name === 'coal' || name === 'diamond') { const have = count(ctx, exact(name)); if (have < n) await gather(ctx, name, n - have); return }
  if (name === 'iron_ingot') return smeltIron(ctx, n)

  const re = exact(name)
  if (count(ctx, re) >= n) return
  let recipe = RECIPES[name]
  if (!recipe) {
    const [tier, kind] = name.split('_')
    if (!MATERIAL[tier] || !TOOL_COST[kind]) ctx.fail(`Не умею крафтить ${name}`)
    recipe = { out: 1, table: true, need: { [MATERIAL[tier]]: TOOL_COST[kind], stick: kind === 'sword' ? 1 : 2 } }
  }
  for (let attempt = 0; count(ctx, re) < n; attempt++) {
    if (attempt >= 4) ctx.fail(`Не получилось скрафтить: ${ru(name)}`)
    const times = Math.ceil((n - count(ctx, re)) / recipe.out)
    // Сырьё с запасом на каждую попытку: доски разных пород в одном рецепте не всегда смешиваются
    const planks = (recipe.need.planks || 0) * times + (recipe.need.stick && !count(ctx, /^stick$/) ? 2 : 0) + attempt * 4
    if (planks) await ensure(ctx, 'planks', planks)
    for (const [k, v] of Object.entries(recipe.need)) if (k !== 'planks') await ensure(ctx, k, v * times)
    if (recipe.need.planks) await ensure(ctx, 'planks', recipe.need.planks * times)
    const table = recipe.table ? await station(ctx, 'crafting_table') : null
    try { await craft(ctx, re, times, table) } catch (e) { if (e.cancelled) throw e; ctx.friend.debug(e) }
    await ctx.sleep(300)
  }
}

async function ensureTool (ctx, kind, tier) {
  if (items(ctx).some(i => i.name.endsWith('_' + kind) && (TIERS.indexOf(i.name.split('_')[0]) >= tier || (tier === 0 && i.name.startsWith('golden'))))) return
  const was = ctx.friend.doing
  if (tier > 0) await ensureTool(ctx, kind, tier - 1)
  ctx.friend.doing = `делаю инструмент: ${ru(TIERS[tier] + '_' + kind)}`
  await ensure(ctx, `${TIERS[tier]}_${kind}`, 1)
  ctx.friend.doing = was
}

async function smeltIron (ctx, n) {
  const ingot = /^iron_ingot$/
  if (count(ctx, ingot) >= n) return
  const need = n - count(ctx, ingot)
  const have = count(ctx, R.iron.drop)
  if (have < need) await gather(ctx, 'iron', need - have)
  const planksFuel = Math.ceil(need / 1.5)
  // сначала печка (на неё и верстак уходят доски), потом топливо
  let block = await station(ctx, 'furnace')
  if (!count(ctx, /^coal$/)) { await ensure(ctx, 'planks', planksFuel); block = await station(ctx, 'furnace') }
  await ctx.calm()
  const f = await ctx.bot.openFurnace(block)
  try {
    const ore = items(ctx).find(i => R.iron.drop.test(i.name))
    const fuel = items(ctx).find(i => i.name === 'coal') || items(ctx).find(i => PLANKS.test(i.name))
    if (!ore || !fuel) ctx.fail('Не хватает руды или топлива')
    await f.putFuel(fuel.type, null, Math.min(fuel.count, fuel.name === 'coal' ? Math.ceil(need / 8) : planksFuel))
    await f.putInput(ore.type, null, Math.min(ore.count, need))
    ctx.friend.doing = 'плавлю железо'
    const end = Date.now() + need * 11000 + 15000
    while (Date.now() < end && (!f.outputItem() || f.outputItem().count < Math.min(ore.count, need))) await ctx.sleep(500)
    if (f.outputItem()) await f.takeOutput()
  } finally { f.close() }
  await ctx.sleep(300)
  if (count(ctx, ingot) < n) ctx.fail('Не получилось выплавить железо')
}

// ---------- Общение с хозяином ----------
async function toOwner (ctx, range = 2) {
  const o = ctx.friend.ownerEntity()
  if (!o) ctx.fail('Не вижу тебя рядом. Подойди ближе или скажи «домой»')
  await ctx.goto(new goals.GoalFollow(o, range))
  return o
}

async function stay (ctx, mode, range) {
  ctx.friend.mode = mode
  let lost = false; let goalOn = null
  for (;;) {
    await ctx.calm()
    const o = ctx.friend.ownerEntity()
    if (!o) { if (!lost) { lost = true; ctx.say('Потерял тебя из виду, жду тут') } goalOn = null } else {
      lost = false
      // после драки цель сбрасывается, ставим её заново
      if (goalOn !== o || !ctx.bot.pathfinder.goal) { ctx.bot.pathfinder.setGoal(new goals.GoalFollow(o, range), true); goalOn = o }
    }
    await ctx.sleep(500)
  }
}

async function toss (ctx, re, limit = Infinity) {
  const o = await toOwner(ctx); await ctx.calm()
  await ctx.bot.lookAt(o.position.offset(0, 1.2, 0), true)
  let left = limit; let given = 0
  for (const it of items(ctx).filter(i => re.test(i.name))) {
    if (left <= 0) break
    const c = Math.min(left, it.count)
    await ctx.bot.toss(it.type, it.metadata || null, c); ctx.check(); left -= c; given += c
    await ctx.sleep(200)
  }
  return given
}

const KEEP = /_(pickaxe|axe|sword|shovel|hoe|helmet|chestplate|leggings|boots)$|^(shield|bow|arrow|torch|crafting_table)$/
async function deposit (ctx) {
  const ids = ctx.bot.registry.blocksArray.filter(b => /^(chest|barrel|trapped_chest)$/.test(b.name)).map(b => b.id)
  let block = ctx.bot.findBlock({ matching: ids, maxDistance: 48 })
  if (!block) { ctx.say('Сундука рядом нет, сейчас сделаю'); block = await station(ctx, 'chest') }
  await ctx.goto(new goals.GoalNear(block.position.x, block.position.y, block.position.z, 2)); await ctx.calm()
  const foods = ctx.bot.registry.foodsByName || {}
  const chest = await ctx.bot.openContainer(block); let n = 0
  try {
    for (const it of items(ctx).filter(i => !KEEP.test(i.name) && !foods[i.name])) {
      try { await chest.deposit(it.type, it.metadata || null, it.count); n += it.count } catch (e) {
        ctx.check(); ctx.friend.debug(e)
        if (/full/i.test(e.message)) { ctx.say('Сундук полный'); break }
      }
      ctx.check()
    }
  } finally { chest.close() }
  ctx.say(`Сложил в сундук: ${n} шт.`)
}

async function hunt (ctx, want) {
  const meat = /^(beef|porkchop|chicken|mutton|rabbit)$/; const start = count(ctx, meat); let lost = 0
  while (count(ctx, meat) - start < want) {
    ctx.friend.doing = 'охочусь'; await ctx.calm()
    const prey = ctx.bot.nearestEntity(e => /^(cow|pig|chicken|sheep|rabbit|mooshroom)$/.test(e.name || '') && !ctx.team.inHouse(e.position) && !fenced(ctx, e))
    if (!prey) {
      if (lost++ >= 5) ctx.fail(`Дичи больше нет, мяса добыл ${count(ctx, meat) - start}`)
      try { await explore(ctx, 'wood', lost) } catch (e) { if (e.cancelled) throw e }
      continue
    }
    await ctx.friend.reflex(() => ctx.friend.fight(prey)); ctx.check()
    await pickup(ctx, prey.position.clone())
  }
}
// Не трогаем животных в загоне: рядом есть забор
function fenced (ctx, e) {
  const ids = ctx.bot.registry.blocksArray.filter(b => /fence/.test(b.name)).map(b => b.id)
  return ctx.bot.findBlocks({ point: e.position, matching: ids, maxDistance: 6, count: 1 }).length > 0
}

const CROPS = { wheat: [7, /^(wheat_seeds)$/], carrots: [7, /^carrot$/], potatoes: [7, /^potato$/], beetroots: [3, /^beetroot_seeds$/] }
async function harvest (ctx) {
  let n = 0
  const ids = ctx.bot.registry.blocksArray.filter(b => CROPS[b.name]).map(b => b.id)
  const ripe = b => { const age = b.getProperties().age; return Number(age === undefined ? b.metadata : age) >= CROPS[b.name][0] }
  for (const pos of ctx.bot.findBlocks({ matching: ids, maxDistance: 32, count: 128 })) {
    const b = ctx.bot.blockAt(pos)
    if (!b || !CROPS[b.name] || !ripe(b) || !ctx.team.claim(pos, ctx.friend.name)) continue
    ctx.friend.doing = 'собираю урожай'
    try {
      await ctx.goto(new goals.GoalNear(pos.x, pos.y, pos.z, 2)); await ctx.bot.dig(b, true); n++; await pickup(ctx, pos)
      const seed = items(ctx).find(i => CROPS[b.name][1].test(i.name)); const soil = ctx.bot.blockAt(pos.offset(0, -1, 0))
      if (seed && soil && soil.name === 'farmland') { await ctx.bot.equip(seed, 'hand'); await ctx.bot.placeBlock(soil, new Vec3(0, 1, 0)) }
    } catch (e) { if (e.cancelled) throw e; ctx.friend.debug(e) } finally { ctx.team.release(pos) }
    ctx.check()
  }
  ctx.say(n ? `Собрал урожай: ${n} грядок` : 'Спелого урожая рядом нет')
}

async function sleepInBed (ctx) {
  const bed = ctx.bot.findBlock({ matching: b => ctx.bot.isABed(b), maxDistance: 32 })
  if (!bed) ctx.fail('Не вижу кровати рядом')
  await ctx.goto(new goals.GoalNear(bed.position.x, bed.position.y, bed.position.z, 2)); await ctx.calm()
  try { await ctx.bot.sleep(bed) } catch (e) { ctx.check(); ctx.fail('Не могу лечь: ещё не ночь, кровать занята или рядом монстры') }
  ctx.say('Сплю')
}

function inventoryText (friend) {
  const sum = {}
  for (const i of friend.bot.inventory.items()) sum[i.displayName] = (sum[i.displayName] || 0) + i.count
  const list = Object.entries(sum).map(([k, v]) => `${k} x${v}`)
  return list.length ? 'У меня: ' + list.join(', ') : 'У меня пусто'
}

const HANDLERS = {
  async gather (ctx, c) {
    const total = c.count || (c.resource === 'ore' ? 8 : R[c.resource].count)
    const share = c.count ? Math.ceil(total / c.crew.length) : total
    const title = c.resource === 'ore' ? 'руду' : R[c.resource].title
    ctx.say(`Иду добывать ${title}, ${share} шт.`)
    await gather(ctx, c.resource, share); ctx.say(`Готово, ${title} добыл`)
  },
  async give (ctx, c) {
    const n = c.count ? Math.ceil(c.count / c.crew.length) : null; const have = count(ctx, R[c.resource].drop)
    if (have < (n || 1)) { ctx.say(`Мало, сейчас добуду ${R[c.resource].title}`); await gather(ctx, c.resource, (n || R[c.resource].count) - have) }
    ctx.say(`Держи, ${await toss(ctx, R[c.resource].drop, n || Infinity)} шт.`)
  },
  async giveall (ctx) {
    const foods = ctx.bot.registry.foodsByName || {}
    const names = [...new Set(items(ctx).filter(i => !KEEP.test(i.name) && !foods[i.name]).map(i => i.name))]
    if (!names.length) return ctx.say('Нечего отдавать')
    ctx.say(`Держи, ${await toss(ctx, new RegExp(`^(${names.join('|')})$`))} шт.`)
  },
  async craft (ctx, c) {
    ctx.friend.doing = `крафчу: ${ru(c.item)}`
    const re = c.item === 'planks' ? PLANKS : exact(c.item)
    await ensure(ctx, c.item, count(ctx, re) + c.count); ctx.say(`Сделал: ${ru(c.item)}`)
  },
  house: (ctx, c) => house.build(ctx, c, { ensure, dig, count, items }),
  async follow (ctx) { ctx.say('Иду за тобой'); ctx.friend.doing = 'иду за тобой'; await stay(ctx, 'follow', 3) },
  async guard (ctx) {
    if (!items(ctx).some(i => /_(sword|axe)$/.test(i.name))) ctx.say('Защищаю, но оружия нет. Скажи «скрафти меч»')
    else ctx.say('Защищаю тебя')
    ctx.friend.doing = 'защищаю тебя'; await stay(ctx, 'guard', 4)
  },
  async come (ctx) { ctx.friend.doing = 'иду к тебе'; await toOwner(ctx); ctx.say('Я тут') },
  async home (ctx) {
    const h = ctx.team.memory.home
    if (!h) ctx.fail('Не знаю, где дом. Встань там и скажи «запомни дом»')
    ctx.friend.doing = 'иду домой'; await ctx.goto(new goals.GoalNear(h[0], h[1], h[2], 2), 300000); ctx.say('Я дома')
  },
  async sethome (ctx, c) {
    if (c.crew[0] !== ctx.friend) return
    const o = ctx.friend.ownerEntity() || ctx.bot.entity; const p = o.position.floored()
    ctx.team.memory.home = [p.x, p.y, p.z]; ctx.team.save(); ctx.say(`Запомнил дом: ${p.x} ${p.y} ${p.z}`)
  },
  deposit,
  async hunt (ctx, c) { ctx.say('Иду на охоту'); await hunt(ctx, c.count); ctx.say('С добычей!') },
  harvest,
  sleep: sleepInBed,
  async eat (ctx) {
    if (ctx.bot.food >= 20) return ctx.say('Я не голодный')
    if (!ctx.friend.bestFood()) return ctx.say('Еды нет')
    await ctx.calm(); await ctx.friend.reflex(() => ctx.friend.eat()); ctx.say('Поел')
  },
  async inventory (ctx) { ctx.say(inventoryText(ctx.friend)) },
  async status (ctx) { ctx.say(ctx.friend.status()) }
}

async function run (ctx, cmd) {
  if (ctx.bot.isSleeping) await ctx.bot.wake()
  ctx.friend.mode = null
  ctx.friend.move()
  await HANDLERS[cmd.type](ctx, cmd)
}

module.exports = { run, inventoryText, HANDLERS }
