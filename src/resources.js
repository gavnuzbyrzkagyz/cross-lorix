'use strict'
// Названия блоков менялись в 1.13 и 1.17, поэтому всё описано шаблонами, а не точными именами.
// tier: какая кирка нужна (0 деревянная, 1 каменная, 2 железная). level: на какой высоте искать.
const R = {
  wood: { title: 'дерево', block: /^(log2?|(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak)_log)$/, drop: /^(log2?|[a-z_]+_log)$/, count: 16 },
  stone: { title: 'камень', block: /^(stone|cobblestone|deepslate)$/, drop: /^(cobblestone|cobbled_deepslate)$/, count: 32, tier: 0, tool: 'pickaxe', level: null },
  coal: { title: 'уголь', block: /^(deepslate_)?coal_ore$/, drop: /^coal$/, count: 8, tier: 0, level: 45 },
  copper: { title: 'медь', block: /^(deepslate_)?copper_ore$/, drop: /^(raw_copper|copper_ore)$/, count: 16, tier: 1, level: 48 },
  iron: { title: 'железо', block: /^(deepslate_)?iron_ore$/, drop: /^(raw_iron|iron_ore)$/, count: 8, tier: 1, level: 16 },
  gold: { title: 'золото', block: /^(deepslate_)?gold_ore$/, drop: /^(raw_gold|gold_ore)$/, count: 8, tier: 2, level: [12, -16] },
  lapis: { title: 'лазурит', block: /^(deepslate_)?lapis_ore$/, drop: /^(lapis_lazuli|dye)$/, count: 8, tier: 1, level: [12, 0] },
  redstone: { title: 'редстоун', block: /^(deepslate_|lit_)?redstone_ore$/, drop: /^redstone$/, count: 16, tier: 2, level: [12, -54] },
  diamond: { title: 'алмазы', block: /^(deepslate_)?diamond_ore$/, drop: /^diamond$/, count: 3, tier: 2, level: [12, -54] },
  emerald: { title: 'изумруды', block: /^(deepslate_)?emerald_ore$/, drop: /^emerald$/, count: 2, tier: 2, level: 60 },
  dirt: { title: 'землю', block: /^(dirt|grass_block|grass)$/, drop: /^dirt$/, count: 32 },
  sand: { title: 'песок', block: /^sand$/, drop: /^sand$/, count: 32 },
  gravel: { title: 'гравий', block: /^gravel$/, drop: /^(gravel|flint)$/, count: 16 },
  clay: { title: 'глину', block: /^clay$/, drop: /^(clay_ball|clay)$/, count: 16 }
}
const LEAVES = /^(leaves2?|[a-z_]+_leaves)$/
const PLANKS = /^(planks|[a-z_]+_planks)$/
// То, что построил человек: сквозь это боты не копают.
const MANMADE = /(planks|glass|door|chest|barrel|shulker|bed$|wool|brick|fence|gate|torch|lantern|rail|furnace|crafting_table|anvil|enchant|bookshelf|ladder|sign|carpet|slab|stairs|concrete|terracotta|hopper|piston|farmland|wheat|carrots|potatoes|beetroots|beacon|spawner)/
const PLANTS = /^(air|cave_air|void_air|tallgrass|grass|short_grass|tall_grass|fern|large_fern|double_plant|snow|snow_layer|vine|dead_bush|deadbush)$/
// Место, куда можно поставить блок. До 1.13 «grass» это твёрдый блок земли с травой, а не растение.
const isFree = b => PLANTS.test(b.name) && !(b.name === 'grass' && b.boundingBox === 'block')

module.exports = { R, LEAVES, PLANKS, MANMADE, isFree }
