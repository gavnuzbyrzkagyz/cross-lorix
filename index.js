'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const readline = require('readline')
const { Team } = require('./src/team')
const { Friend } = require('./src/friend')

const file = name => path.join(__dirname, name)
const load = (name, def) => { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')) } catch { return def } }
const save = (name, data) => fs.writeFileSync(file(name), JSON.stringify(data, null, 2), { mode: 0o600 })

const FRIENDS = [
  { name: 'Lorik', aliases: ['лорик'] },
  { name: 'Kross', aliases: ['кросс'] },
  { name: 'Veka', aliases: ['века'] }
]
const COLORS = [36, 33, 35]

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const ask = (q, def) => new Promise(resolve => rl.question(`\x1b[36m${q}${def ? ` [${def}]` : ''}: \x1b[0m`, a => resolve(a.trim() || def || '')))

async function setup () {
  const old = load('config.json', null)
  if (old && !process.argv.includes('--setup')) {
    const a = await ask(`Как в прошлый раз (${old.host}${old.port ? ':' + old.port : ''}, друзей: ${old.friends.length})? да/нет`, 'да')
    if (/^(д|y)/i.test(a)) return old
  }
  const [host, port] = (await ask('Адрес сервера', 'localhost')).split(':')
  let owner = ''
  while (!/^[A-Za-z0-9_.]{2,17}$/.test(owner)) owner = await ask('Твой ник в игре (друзья слушаются только тебя)')
  const n = Math.max(1, Math.min(3, parseInt(await ask('Сколько друзей позвать, 1-3', '3'), 10) || 3))
  const config = {
    host, port: port ? parseInt(port, 10) : undefined, version: null, owners: [owner], friends: FRIENDS.slice(0, n)
  }
  save('config.json', config)
  return config
}

async function main () {
  console.log('\x1b[34m\n  CROSS-LORIX: друзья навека\n\x1b[0m')
  const config = await setup()
  const accounts = load('accounts.json', {})
  const log = (name, text) => {
    const i = config.friends.findIndex(f => f.name === name)
    console.log(`\x1b[${COLORS[i] || 37}m[${name}]\x1b[0m ${text}`)
  }
  const team = new Team(config, file('memory.json'))
  config.friends.slice(0, 3).forEach((spec, i) => {
    accounts[spec.name] = accounts[spec.name] || { password: crypto.randomBytes(6).toString('hex') }
    const f = new Friend(team, spec, accounts[spec.name], log)
    setTimeout(() => f.connect(), i * 5000) // сервер не любит, когда заходят все сразу
  })
  save('accounts.json', accounts)
  console.log('Пиши команды в чат игры или сюда. Например: «Лорик, добудь дерево». «выход» закрывает программу.\n')

  const bye = () => { team.friends.forEach(f => f.quit()); setTimeout(() => process.exit(0), 500) }
  rl.on('line', line => {
    const text = line.trim()
    if (!text) return
    if (/^(выход|exit|quit)$/i.test(text)) return bye()
    const online = team.online()
    if (!online.length) return console.log('Друзья ещё не зашли на сервер')
    online.forEach(f => f.command(text))
  })
  rl.on('close', bye)
}

main().catch(e => { console.error(e); process.exit(1) })
