'use strict'
const mineflayer = require('mineflayer')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const { parse, address } = require('./parser')
const { MANMADE } = require('./resources')
const skills = require('./skills')

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
class Cancelled extends Error { constructor () { super('отменено'); this.cancelled = true } }
// Ошибка, которую можно показать игроку как есть
class Problem extends Error { constructor (m) { super(m); this.problem = true } }

const NEUTRAL = /^(enderman|zombified_piglin|zombie_pigman|piglin|wolf|iron_golem|polar_bear|bee|llama)$/
const HOSTILE = /^(zombie|zombie_villager|husk|drowned|skeleton|stray|bogged|creeper|spider|cave_spider|witch|slime|magma_cube|silverfish|endermite|phantom|pillager|vindicator|evoker|vex|ravager|blaze|wither_skeleton|hoglin|zoglin|piglin_brute|breeze|guardian|ghast)$/
const BAD_FOOD = /^(rotten_flesh|spider_eye|poisonous_potato|pufferfish|chorus_fruit|suspicious_stew|chicken|golden_apple|enchanted_golden_apple)$/
const HELP = 'Умею: добудь дерево/камень/уголь/железо/алмазы, скрафти кирку, построй дом, за мной, ко мне, защищай, охота, урожай, сложи в сундук, дай дерево, домой, спать, стоп'

class Friend {
  constructor (team, spec, account, log) {
    Object.assign(this, { team, name: spec.name, aliases: spec.aliases || [], account, log })
    this.queue = []; this.outbox = []; this.token = null; this.ready = false; this.retry = 0; this.closed = false
    team.friends.push(this)
  }

  connect () {
    const c = this.team.config
    this.closed = false
    const bot = this.bot = mineflayer.createBot({
      host: c.host, port: c.port, username: this.name, auth: 'offline', version: c.version || false, hideErrors: true
    })
    bot.loadPlugin(pathfinder)
    let reason = null
    bot.once('spawn', () => this.onReady())
    bot.on('error', e => { reason = reason || e.message || e.code })
    bot.on('kicked', r => { reason = readable(r) })
    bot.on('chat', (who, msg) => this.hear(who, msg))
    bot.on('whisper', (who, msg) => this.hear(who, msg, true))
    bot.on('messagestr', (msg, pos) => { if (pos !== 'chat') this.login(msg) })
    bot.on('death', () => {
      const p = bot.entity && bot.entity.position.floored()
      this.stop()
      this.say(`Меня убили${p ? `, вещи на ${p.x} ${p.y} ${p.z}` : ''}`)
    })
    bot.once('end', () => {
      if (this.bot !== bot) return
      this.stop(); this.ready = false; clearInterval(this.timer)
      if (this.closed) return
      this.log(this.name, `Отключился: ${reason || 'соединение закрыто'}`)
      if (/ban|забан|whitelist|white-list|белом списке|not_whitelisted|unverified_username|not authenticated|outdated|incompatible|unsupported/i.test(reason || '')) {
        this.log(this.name, 'Переподключаться нет смысла, проверь настройки сервера (README, раздел «Если не заходит»).')
        return
      }
      const wait = Math.min(60, 10 * ++this.retry)
      this.log(this.name, `Попробую снова через ${wait} сек.`)
      this.reconnect = setTimeout(() => this.connect(), wait * 1000)
    })
  }

  quit () { this.closed = true; clearTimeout(this.reconnect); clearInterval(this.timer); this.stop(); if (this.bot) this.bot.quit() }

  onReady () {
    this.ready = true; this.busy = false
    setTimeout(() => { if (this.ready) this.retry = 0 }, 30000).unref()
    this.move()
    this.log(this.name, `Зашёл на сервер, версия ${this.bot.version}`)
    this.lastSaid = 0; this.ticks = 0
    this.timer = setInterval(() => this.tick().catch(e => this.debug(e)), 400)
  }

  debug (e) { if (process.env.DEBUG) this.log(this.name, e.stack || String(e)) }

  // Пароль отправляем, только когда сервер (не игрок) просит, и не чаще раза в 3 секунды
  login (msg) {
    if (Date.now() - (this.lastLogin || 0) < 3000) return
    const p = this.account.password
    const cmd = /\/(register|reg)\b/i.exec(msg) || /\/(login|l)\b/i.exec(msg)
    if (!cmd) return
    this.lastLogin = Date.now()
    setTimeout(() => {
      if (!this.bot || this.closed) return
      this.bot.chat(/^\/reg/i.test(cmd[0]) ? `${cmd[0]} ${p} ${p}` : `${cmd[0]} ${p}`)
    }, 700)
  }

  say (text) { this.log(this.name, text); this.outbox.push(text.slice(0, 240)); if (this.outbox.length > 5) this.outbox.shift() }

  hear (who, msg, direct = false) {
    if (!this.ready || !this.team.isOwner(who)) return
    this.owner = who
    this.command(msg, direct)
  }

  command (msg, direct = false) {
    const { to, text } = address(msg, this.team.friends)
    if (to && !to.includes(this.name)) return
    const cmds = parse(text)
    if (!cmds.length) { if (to || direct) this.say('Не понял. Напиши «помощь»'); return }
    const crew = direct ? [this] : this.team.online().filter(f => !to || to.includes(f.name))
    const first = crew[0] === this
    if (cmds[0].type === 'stop') { this.stop(); this.say('Стою'); return }
    const instant = { help: HELP, thanks: 'Обращайся, друг!', hello: 'Привет! Что делаем?', noplayers: 'На игроков и чужих не нападаю, только на монстров' }
    if (cmds.length === 1 && instant[cmds[0].type]) { if (first || cmds[0].type === 'hello') this.say(instant[cmds[0].type]); return }
    if (cmds.length === 1 && cmds[0].type === 'inventory') return this.say(skills.inventoryText(this))
    if (cmds.length === 1 && cmds[0].type === 'status') return this.say(this.status())
    this.stop()
    this.queue = cmds.filter(c => !instant[c.type]).map(c => ({ ...c, crew }))
    this.run().catch(e => this.debug(e))
  }

  status () {
    const p = this.bot.entity.position.floored()
    return `Я на ${p.x} ${p.y} ${p.z}, здоровье ${Math.round(this.bot.health)}/20, еда ${this.bot.food}/20, ${this.doing || 'свободен'}`
  }

  stop () {
    this.queue = []
    if (this.token) this.token.cancelled = true
    this.token = null; this.doing = null; this.mode = null
    if (!this.bot || !this.bot.pathfinder) return
    try { this.bot.pathfinder.setGoal(null); this.bot.stopDigging(); this.bot.clearControlStates() } catch {}
  }

  async run () {
    const token = this.token = { cancelled: false }
    const ctx = new Context(this, token)
    while (this.queue.length && !token.cancelled) {
      const cmd = this.queue.shift()
      try {
        await skills.run(ctx, cmd)
      } catch (e) {
        if (e.cancelled || token.cancelled) return
        this.debug(e)
        this.say(e.problem ? e.message : `Не получилось: ${e.message}`)
        this.queue = []
      }
    }
    if (this.token === token) { this.token = null; this.doing = null; this.mode = null; this.move() }
  }

  // build: ничего не ломать по дороге (внутри стройки)
  move (kind = 'normal') {
    const m = new Movements(this.bot)
    m.canOpenDoors = true
    m.allowParkour = false
    for (const b of this.bot.registry.blocksArray) if (MANMADE.test(b.name)) m.blocksCantBreak.add(b.id)
    m.exclusionAreasBreak.push(b => this.team.inHouse(b.position) ? 100 : 0)
    m.exclusionAreasPlace.push(b => this.team.inHouse(b.position) ? 100 : 0)
    if (kind === 'build') { m.canDig = false; m.allow1by1towers = false; m.scafoldingBlocks = [] }
    this.bot.pathfinder.setMovements(m)
  }

  // ---- Рефлексы: разговор, еда, самозащита ----
  async tick () {
    const bot = this.bot
    if (!this.ready || !bot.entity) return
    if (this.outbox.length && Date.now() - this.lastSaid > 1500) { this.lastSaid = Date.now(); bot.chat(this.outbox.shift()) }
    if (this.busy || bot.health <= 0 || bot.isSleeping) return
    const enemy = this.findEnemy()
    if (enemy) return this.reflex(() => this.fight(enemy))
    if (bot.food <= 14 && !bot.targetDigBlock && Date.now() - (this.lastMeal || 0) > 5000 && this.bestFood()) return this.reflex(() => this.eat())
    if (++this.ticks % 25 === 0) return this.reflex(() => this.wearArmor())
  }

  async reflex (fn) { this.busy = true; try { await fn() } finally { this.busy = false } }

  isHostile (e) {
    return e && e.isValid !== false && e.type !== 'player' && e.name && !NEUTRAL.test(e.name) && HOSTILE.test(e.name)
  }

  ownerEntity () {
    const names = [this.owner, ...this.team.config.owners].filter(Boolean)
    for (const n of names) { const p = this.bot.players[n]; if (p && p.entity) return p.entity }
    return null
  }

  findEnemy () {
    const me = this.bot.entity.position; const owner = this.ownerEntity()
    const guarding = this.mode === 'guard'
    let best = null; let score = Infinity
    for (const e of Object.values(this.bot.entities)) {
      if (!this.isHostile(e)) continue
      const mine = e.position.distanceTo(me)
      const his = owner ? e.position.distanceTo(owner.position) : Infinity
      if (!(mine < (guarding ? 12 : 4.5) || (this.mode && his < (guarding ? 12 : 6) && mine < 24))) continue
      if (Math.min(mine, his) < score) { best = e; score = Math.min(mine, his) }
    }
    return best
  }

  async fight (enemy) {
    const bot = this.bot; const end = Date.now() + 20000
    if (bot.targetDigBlock) bot.stopDigging()
    await this.equipBest(['sword', 'axe'])
    bot.pathfinder.setGoal(new goals.GoalFollow(enemy, 2), true)
    try {
      while (Date.now() < end && this.ready && bot.health > 0 && bot.entities[enemy.id] && enemy.isValid !== false) {
        const d = bot.entity.position.distanceTo(enemy.position)
        if (d > 24) break
        if (bot.health <= 6) { // мало здоровья: отбегаем и едим
          bot.pathfinder.setGoal(new goals.GoalInvert(new goals.GoalFollow(enemy, 16)), true)
          await sleep(2500)
          if (this.bestFood() && bot.food < 20) await this.eat()
          break
        }
        if (d < 3.6) {
          await bot.lookAt(enemy.position.offset(0, (enemy.height || 1.6) * 0.8, 0), true)
          bot.attack(enemy)
          if (enemy.name === 'creeper') { // ударил и отошёл, чтобы не взорвался
            bot.pathfinder.setGoal(new goals.GoalInvert(new goals.GoalFollow(enemy, 7)), true)
            await sleep(1300)
            bot.pathfinder.setGoal(new goals.GoalFollow(enemy, 2), true)
          }
          await sleep(bot.supportFeature('doesntHaveOffHandSlot') ? 300 : 650)
        } else await sleep(100)
      }
    } finally { if (this.ready) bot.pathfinder.setGoal(null) }
  }

  bestFood () {
    const foods = this.bot.registry.foodsByName || {}
    const have = this.bot.inventory.items().filter(i => foods[i.name])
    const good = have.filter(i => !BAD_FOOD.test(i.name))
    const list = good.length ? good : this.bot.food <= 6 ? have.filter(i => i.name === 'rotten_flesh') : []
    return list.sort((a, b) => foods[b.name].foodPoints - foods[a.name].foodPoints)[0]
  }

  async eat () {
    const food = this.bestFood()
    if (!food) return false
    this.lastMeal = Date.now()
    await this.bot.equip(food, 'hand')
    await this.bot.consume()
    return true
  }

  async equipBest (kinds) {
    const tiers = ['netherite', 'diamond', 'iron', 'copper', 'stone', 'golden', 'wooden']
    for (const kind of kinds) {
      const found = this.bot.inventory.items().filter(i => i.name.endsWith('_' + kind))
        .sort((a, b) => tiers.findIndex(t => a.name.startsWith(t)) - tiers.findIndex(t => b.name.startsWith(t)))[0]
      if (found) { await this.bot.equip(found, 'hand'); return true }
    }
    return false
  }

  async wearArmor () {
    const tiers = ['leather', 'golden', 'chainmail', 'iron', 'diamond', 'netherite']
    const rank = i => i ? tiers.findIndex(t => i.name.startsWith(t)) : -1
    if (this.bot.targetDigBlock) return
    for (const [part, dest] of [['helmet', 'head'], ['chestplate', 'torso'], ['leggings', 'legs'], ['boots', 'feet']]) {
      const worn = this.bot.inventory.slots[this.bot.getEquipmentDestSlot(dest)]
      const best = this.bot.inventory.items().filter(i => i.name.endsWith('_' + part)).sort((a, b) => rank(b) - rank(a))[0]
      if (best && rank(best) > rank(worn)) await this.bot.equip(best, dest)
    }
  }
}

// Одно задание. Любой шаг сначала проверяет отмену и ждёт конца драки.
class Context {
  constructor (friend, token) { this.friend = friend; this.token = token }
  get bot () { return this.friend.bot }
  get team () { return this.friend.team }
  say (t) { this.friend.say(t) }
  fail (t) { throw new Problem(t) }
  check () { if (this.token.cancelled || !this.friend.ready) throw new Cancelled() }
  async sleep (ms) { await sleep(ms); this.check() }
  async calm () { this.check(); while (this.friend.busy) { await sleep(100); this.check() } }

  async goto (goal, timeout = 60000) {
    for (let attempt = 0; ; attempt++) {
      await this.calm()
      let timer
      const walk = this.bot.pathfinder.goto(goal)
      const late = new Promise((resolve, reject) => { 
        const started = Date.now(); let still = started; let at = this.bot.entity.position.clone()
        timer = setInterval(() => {
          const pos = this.bot.entity.position
          if (this.bot.targetDigBlock || this.friend.busy || pos.distanceTo(at) > 1.5) { at = pos.clone(); still = Date.now() }
          if (Date.now() - still > 12000) reject(new Error(`застрял на ${pos.floored()}`))
          else if (Date.now() - started > timeout) reject(new Error('слишком долго иду'))
        }, 500)
      })
      try {
        await Promise.race([walk, late])
        this.check(); return
      } catch (e) {
        walk.catch(() => {})
        this.check()
        // драка перебила маршрут: дождёмся и пойдём снова
        const interrupted = this.friend.busy || e.name === 'GoalChanged' || e.name === 'PathStopped'
        if (interrupted && attempt < 5) continue
        this.bot.pathfinder.setGoal(null)
        throw e
      } finally { clearInterval(timer) }
    }
  }
}

function readable (r) {
  if (typeof r === 'string') { try { r = JSON.parse(r) } catch { return r } }
  const out = []
  const walk = v => {
    if (typeof v === 'string') out.push(v)
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (Array.isArray(v) || ['text', 'translate', 'extra', 'with', 'value'].includes(k)) walk(x)
      }
    }
  }
  walk(r)
  return out.filter(t => t.trim()).join(' ') || JSON.stringify(r)
}

module.exports = { Friend, readable }
