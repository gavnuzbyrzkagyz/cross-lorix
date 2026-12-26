'use strict'
const fs = require('fs')
// Общая память друзей: кто какой блок копает, где дом, какую стройку делаем вместе.
class Team {
  constructor (config, memoryFile) {
    this.config = config
    this.friends = []
    this.claims = new Map()
    this.projects = []
    this.file = memoryFile
    this.memory = { home: null, houses: [] }
    try { Object.assign(this.memory, JSON.parse(fs.readFileSync(memoryFile, 'utf8'))) } catch {}
  }

  save () { if (this.file) fs.writeFileSync(this.file, JSON.stringify(this.memory, null, 2)) }
  online () { return this.friends.filter(f => f.ready) }
  isOwner (name) { return this.config.owners.some(o => o.toLowerCase() === String(name).toLowerCase()) }
  claim (pos, who) {
    const k = String(pos); const c = this.claims.get(k)
    if (c && c.who !== who && c.until > Date.now()) return false
    this.claims.set(k, { who, until: Date.now() + 60000 }); return true
  }

  claimed (pos, who) { const c = this.claims.get(String(pos)); return !!c && c.who !== who && c.until > Date.now() }
  release (pos) { this.claims.delete(String(pos)) }

  inHouse (p) {
    return this.memory.houses.some(h => p.x >= h.min[0] && p.x <= h.max[0] && p.y >= h.min[1] && p.y <= h.max[1] && p.z >= h.min[2] && p.z <= h.max[2])
  }
}
module.exports = { Team }
