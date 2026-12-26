'use strict'
const { goals } = require('mineflayer-pathfinder')
const { Vec3 } = require('vec3')
const { PLANKS, isFree, MANMADE, R } = require('./resources')

const SIDES = [new Vec3(0, -1, 0), new Vec3(1, 0, 0), new Vec3(-1, 0, 0), new Vec3(0, 0, 1), new Vec3(0, 0, -1), new Vec3(0, 1, 0)]

// Чертёж относительно угла: стены в 3 блока, плоская крыша, проём для двери и окна
function plan (size) {
  const walls = []; const roof = []; const windows = []
  const mid = (size - 1) / 2; const last = size - 1
  for (let y = 0; y < 3; y++) for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) {
    if (x !== 0 && z !== 0 && x !== last && z !== last) continue
    if (z === 0 && x === mid && y < 2) continue // дверь
    const isWindow = y === 1 && ((x === mid && z === last) || (z === mid && (x === 0 || x === last)))
    ;(isWindow ? windows : walls).push(new Vec3(x, y, z))
  }
  for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) roof.push(new Vec3(x, 3, z))
  // крышу кладём от краёв к середине: каждому блоку есть к чему крепиться
  const ring = v => Math.min(v.x, v.z, last - v.x, last - v.z)
  roof.sort((a, b) => ring(a) - ring(b))
  return { walls, roof, windows, door: new Vec3(mid, 0, 0) }
}

// Самая ровная площадка поблизости
function findSite (bot, around, size, team) {
  let best = null
  const c = around.floored()
  const solid = b => b && b.boundingBox === 'block'
  for (let dx = -20; dx <= 20; dx += 2) for (let dz = -20; dz <= 20; dz += 2) for (let dy = 3; dy >= -4; dy--) {
    const o = c.offset(dx - 2, dy, dz - 2)
    const test = bot.blockAt(o.offset(2, -1, 2))
    if (!solid(test) || solid(bot.blockAt(o.offset(2, 0, 2)))) continue
    let bad = 0
    // +1 по краям, чтобы можно было обойти и войти
    for (let x = -1; x <= size && bad < 100; x++) for (let z = -1; z <= size && bad < 100; z++) {
      const p = o.offset(x, 0, z)
      if (team.inHouse(p) || team.projects.some(q => q.active && near(q, p))) { bad = 100; break }
      const g = bot.blockAt(p.offset(0, -1, 0))
      if (!g || /water|lava/.test(g.name)) { bad = 100; break }
      if (!solid(g)) bad += solid(bot.blockAt(p.offset(0, -2, 0))) ? 2 : 100
      for (let y = 0; y < 5; y++) {
        const b = bot.blockAt(p.offset(0, y, 0))
        if (!b || MANMADE.test(b.name) || /water|lava/.test(b.name)) { bad = 100; break }
        if (!isFree(b)) bad += /log|leaves/.test(b.name) ? 3 : 1
      }
    }
    if (bad >= 40) continue
    const score = bad * 3 + Math.hypot(dx, dz) + (Math.hypot(dx, dz) < size ? 10 : 0)
    if (!best || score < best.score) best = { origin: o, score }
    break
  }
  return best && best.origin
}
const near = (q, p) => p.x >= q.origin.x - 2 && p.x <= q.origin.x + q.size + 1 && p.z >= q.origin.z - 2 && p.z <= q.origin.z + q.size + 1

async function build (ctx, cmd, tools) {
  const { friend, team, bot } = ctx
  const size = cmd.big ? 7 : 5
  const crew = cmd.crew
  // Одна команда = одна общая стройка
  let project = team.projects.find(p => p.crew === crew || (p.active && !p.joined.has(friend) && p.crew.includes(friend) && Date.now() - p.created < 5000))
  if (!project) {
    const o = friend.ownerEntity()
    const origin = findSite(bot, (o || bot.entity).position, size, team)
    if (!origin) ctx.fail('Не нашёл ровного места. Отойди на полянку и скажи ещё раз')
    const p = plan(size)
    project = { crew, size, origin, plan: p, active: true, created: Date.now(), tries: new Map(), done: new Set(), members: new Set(), joined: new Set() }
    team.projects.push(project)
    ctx.say(`Строим дом ${size}x${size} на ${origin.x} ${origin.y} ${origin.z}`)
  }
  project.members.add(friend); project.joined.add(friend)
  try {
    await work(ctx, cmd, project, tools)
  } finally {
    project.members.delete(friend)
    if (!project.members.size) project.active = false
  }
}

async function work (ctx, cmd, project, { ensure, dig, items }) {
  const { friend, team, bot } = ctx
  const { origin, size, plan: p } = project
  const abs = v => origin.plus(v)
  const material = cmd.material === 'stone' ? R.stone.drop : PLANKS
  const glass = /^(glass|[a-z_]*stained_glass)$/
  const full = v => { const b = bot.blockAt(abs(v)); return b && !isFree(b) && !/water|lava/.test(b.name) }

  // 1. Каждый приносит свою долю
  const total = p.walls.length + p.roof.length + p.windows.length
  const share = Math.ceil(total / project.crew.length) + 4
  friend.doing = 'готовлю материалы для дома'
  await ensure(ctx, cmd.material === 'stone' ? 'cobblestone' : 'planks', share)

  // 2. Чистим место и засыпаем ямы
  friend.doing = 'готовлю площадку'
  const inside = new Vec3(origin.x + (size - 1) / 2, origin.y, origin.z + (size - 1) / 2)
  await ctx.goto(new goals.GoalNear(inside.x, inside.y, inside.z, size), 180000)
  for (let y = 3; y >= 0; y--) for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) {
    const pos = abs(new Vec3(x, y, z)); const b = bot.blockAt(pos)
    if (project.done.has(String(pos)) || !b || /air$/.test(b.name) || /water|lava/.test(b.name)) continue
    if (project.building || !team.claim(pos, friend.name)) continue
    if (MANMADE.test(b.name) || material.test(b.name)) continue
    try { await dig(ctx, pos) } catch (e) { if (e.cancelled) throw e; friend.debug(e) } finally { team.release(pos) }
  }
  const ground = []
  for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) ground.push(new Vec3(x, -1, z))

  // 3. Строим слоями; друзья разбирают блоки по одному
  project.building = true
  friend.move('build')
  const stages = [ground, [0, 1, 2].flatMap(y => p.walls.concat(p.windows).filter(v => v.y === y)), p.roof]
  for (const stage of stages) {
    for (let idle = 0; ;) {
      await ctx.calm()
      const todo = stage.filter(v => !full(v) && (project.tries.get(String(v)) || 0) < 8)
      if (!todo.length) break
      // кладём только то, к чему уже есть опора
      const v = todo.find(t => support(bot, abs(t)) && !team.claimed(abs(t), friend.name))
      if (!v) { if (++idle > 40) break; await ctx.sleep(300); continue }
      const pos = abs(v)
      if (!team.claim(pos, friend.name)) continue
      friend.doing = `строю дом, осталось ${todo.length} блоков`
      try {
        const isWindow = p.windows.includes(v)
        let item = (isWindow && items(ctx).find(i => glass.test(i.name))) || items(ctx).find(i => material.test(i.name))
        if (!item) {
          team.release(pos); friend.move()
          await ensure(ctx, cmd.material === 'stone' ? 'cobblestone' : 'planks', Math.min(todo.length, 24))
          friend.move('build'); item = items(ctx).find(i => material.test(i.name))
          if (!team.claim(pos, friend.name) || full(v)) continue
        }
        // стоим внутри дома рядом с нужным блоком, но не в стене
        const clamp = n => Math.max(1, Math.min(size - 2, n))
        const stand = abs(new Vec3(clamp(v.x), 0, clamp(v.z)))
        await ctx.goto(new goals.GoalNear(stand.x, stand.y, stand.z, 1), 30000)
        await stepInside(ctx, origin, size, stand)
        await ctx.calm()
        const s = support(bot, pos)
        if (s && !full(v)) { await bot.equip(item, 'hand'); await bot.placeBlock(s.block, s.face) }
        project.done.add(String(pos)); ctx.check()
      } catch (e) {
        if (e.cancelled || e.problem) throw e
        friend.debug(e)
        project.tries.set(String(v), (project.tries.get(String(v)) || 0) + 1)
        await ctx.sleep(300)
      } finally { team.release(pos) }
    }
  }

  // 4. Итог подводит один, остальные просто заканчивают
  if (project.finished) return
  project.finished = true
  const missing = p.walls.concat(p.windows, p.roof).filter(v => !full(v)).length
  team.memory.home = [inside.x, inside.y, inside.z]
  team.memory.houses.push({ min: [origin.x, origin.y - 1, origin.z], max: [origin.x + size - 1, origin.y + 3, origin.z + size - 1] })
  team.save()
  const torch = items(ctx).find(i => i.name === 'torch')
  if (torch) {
    try {
      await ctx.goto(new goals.GoalNear(inside.x, inside.y, inside.z, 1), 15000); await bot.equip(torch, 'hand')
      await bot.placeBlock(bot.blockAt(new Vec3(origin.x + 1, origin.y - 1, origin.z + size - 2)), new Vec3(0, 1, 0))
    } catch (e) { if (e.cancelled) throw e; friend.debug(e) }
  }
  friend.move()
  ctx.say(missing ? `Дом почти готов, не смог поставить блоков: ${missing}` : 'Дом готов! Вход открытый, дверь поставь на свой вкус')
}

// Если стоим вплотную к стене или в проёме, сдвигаемся в центр клетки внутри
async function stepInside (ctx, origin, size, stand) {
  const q = ctx.bot.entity.position
  const ok = q.x > origin.x + 1.3 && q.x < origin.x + size - 1.3 && q.z > origin.z + 1.3 && q.z < origin.z + size - 1.3
  if (!ok) await ctx.goto(new goals.GoalBlock(stand.x, stand.y, stand.z), 15000)
}

function support (bot, pos) {
  for (const s of SIDES) {
    const b = bot.blockAt(pos.plus(s))
    if (b && b.boundingBox === 'block' && !/leaves/.test(b.name)) return { block: b, face: s.scaled(-1) }
  }
  return null
}

module.exports = { build, plan, findSite }
