'use strict'
const test = require('node:test')
const assert = require('node:assert')
const { Friend } = require('../src/friend')

const make = () => {
  const sent = []
  const f = new Friend({ friends: [], config: { owners: ['Boss'] }, isOwner: n => n === 'Boss' }, { name: 'Lorik' }, { password: 'pw' }, () => {})
  f.bot = { chat: m => sent.push(m) }
  return { f, sent }
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('регистрация и вход по просьбе сервера', async () => {
  const a = make(); a.f.login('Use /register <password> <password>'); await wait(800)
  assert.deepEqual(a.sent, ['/register pw pw'])
  const b = make(); b.f.login('Войдите: /login <пароль>'); await wait(800)
  assert.deepEqual(b.sent, ['/login pw'])
})
test('чужих не слушается', () => {
  const { f } = make(); f.ready = true; let got = 0; f.command = () => got++
  f.hear('Vasya', 'стоп'); f.hear('Boss', 'стоп')
  assert.equal(got, 1)
})
