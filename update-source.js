import MinecraftAssets from "minecraft-asset-loader"
import { Canvas, loadImage } from "skia-canvas"
import path from "node:path"
import fs from "node:fs"

const [from, to] = process.argv.slice(2)
if (!from || !to) {
  console.log("Usage: node update-source.js <from version> <to version>")
  process.exit(1)
}

const sourceDir = "./source"
const templateGreen = "C:/Users/ewanh/AppData/Roaming/.minecraft/resourcepacks/Template Green/assets/minecraft/textures/block"
const redstoneSheet = path.join(templateGreen, "redstone.png")

const textureFolders = ["block", "entity", "environment", "item", "map", "misc", "mob_effect", "painting", "particle"]

const ignoredTextures = [
  "block/debug.png",
  "block/debug2.png",
  "block/redstone_dust_overlay.png",
  "block/redstone_dust_line0.png",
  "block/redstone_dust_line1.png",
  "block/melon_stem.png",
  "block/pumpkin_stem.png",
  "environment/clouds.png",
  "item/leather_chestplate_overlay.png"
]

const miscTextures = [
  "enchanted_glint_armor.png",
  "enchanted_glint_item.png",
  "forcefield.png",
  "powder_snow_outline.png",
  "spyglass_scope.png",
  "underwater.png"
]

const untintedModels = [
  "bush",
  "fern",
  "flowerbed_1",
  "flowerbed_2",
  "flowerbed_3",
  "flowerbed_4",
  "grass_block",
  "large_fern_bottom",
  "large_fern_top",
  "leaves",
  "lily_pad",
  "potted_fern",
  "short_grass",
  "stem_fruit",
  "stem_growth0",
  "stem_growth1",
  "stem_growth2",
  "stem_growth3",
  "stem_growth4",
  "stem_growth5",
  "stem_growth6",
  "stem_growth7",
  "sugar_cane",
  "tall_grass_bottom",
  "tall_grass_top",
  "template_cauldron_full",
  "template_cauldron_level1",
  "template_cauldron_level2",
  "template_leaf_litter_1",
  "template_leaf_litter_2",
  "template_leaf_litter_3",
  "template_leaf_litter_4",
  "vine"
]

const stemFruits = ["melon", "pumpkin"]

const redstoneTextures = ["redstone_dust_dot", "redstone_dust_line0", "redstone_dust_line1"]
const redstoneModels = ["redstone_dust_dot", "redstone_dust_side", "redstone_dust_side_alt", "redstone_dust_up"]

const assets = new MinecraftAssets()
const texturesPath = "assets/minecraft/textures/"
const modelsPath = path.join(sourceDir, "assets/minecraft/models/block")

function included(p) {
  const rel = p.slice(texturesPath.length)
  const [folder] = rel.split("/")
  if (!textureFolders.includes(folder)) return false
  const base = rel.replace(/\.mcmeta$/, "")
  if (ignoredTextures.includes(base)) return false
  if (folder === "misc" && !miscTextures.includes(base.slice(5))) return false
  return true
}

function stripNamespace(json) {
  return JSON.parse(JSON.stringify(json), (key, value) => typeof value === "string" ? value.replace(/^minecraft:/, "") : value)
}

function writeFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}

function writeModel(id, model) {
  const file = path.join(modelsPath, `${id}.json`)
  const json = JSON.stringify(stripNamespace(model))
  if (fs.existsSync(file) && JSON.stringify(JSON.parse(fs.readFileSync(file, "utf8"))) === json) return false
  writeFile(file, json)
  return true
}

function untint(model) {
  const untinted = JSON.parse(JSON.stringify(model), (key, value) => key === "tintindex" ? undefined : value)
  if (untinted.parent) untinted.parent = untinted.parent.replace(/block\/tinted_/, "block/")
  return untinted
}

const oldFiles = new Map((await assets.list("assets/minecraft/textures", { version: from })).filter(f => included(f.path)).map(f => [f.path, f]))
const newFiles = new Map((await assets.list("assets/minecraft/textures", { version: to })).filter(f => included(f.path)).map(f => [f.path, f]))

const removed = Array.from(oldFiles.keys()).filter(p => !newFiles.has(p))
const added = Array.from(newFiles.keys()).filter(p => !oldFiles.has(p))
const changed = Array.from(newFiles.keys()).filter(p => oldFiles.has(p) && oldFiles.get(p).crc !== newFiles.get(p).crc)

for (const p of removed) fs.rmSync(path.join(sourceDir, p), { force: true })
for (const p of added.concat(changed)) writeFile(path.join(sourceDir, p), await newFiles.get(p).read())

console.log(`${from} -> ${to}: ${removed.length} removed, ${added.length} added, ${changed.length} changed`)
if (removed.length) console.log(`  removed: ${removed.map(p => p.slice(texturesPath.length)).join(" ")}`)
if (added.length) console.log(`  added: ${added.map(p => p.slice(texturesPath.length)).join(" ")}`)
if (changed.length) console.log(`  changed: ${changed.map(p => p.slice(texturesPath.length)).join(" ")}`)

const pretinted = []
const mismatched = []
for (const file of fs.readdirSync(templateGreen).filter(f => f.endsWith(".png"))) {
  const p = `${texturesPath}block/${file}`
  if (!newFiles.has(p)) continue
  const tinted = await loadImage(path.join(templateGreen, file))
  const vanilla = await loadImage(Buffer.from(await newFiles.get(p).read()))
  if (tinted.width !== vanilla.width || tinted.height !== vanilla.height) {
    writeFile(path.join(sourceDir, p), await newFiles.get(p).read())
    mismatched.push(file.slice(0, -4))
    continue
  }
  writeFile(path.join(sourceDir, p), fs.readFileSync(path.join(templateGreen, file)))
  pretinted.push(file.slice(0, -4))
}
console.log(`Copied ${pretinted.length} pre-tinted textures from Template Green`)
if (mismatched.length) console.log(`  kept vanilla for ${mismatched.join(" ")}, the Template Green size does not match`)

const updatedModels = []
for (const id of untintedModels) {
  const model = await assets.getModel(`block/${id}`, { version: to })
  if (!model) {
    console.log(`  model block/${id} does not exist in ${to}`)
    continue
  }
  if (writeModel(id, untint(model))) updatedModels.push(id)
}

function retexture(model, from, to) {
  return JSON.parse(JSON.stringify(stripNamespace(model)), (key, value) => value === `block/${from}` ? `block/${to}` : value)
}

for (const fruit of stemFruits) {
  const strip = await loadImage(path.join(templateGreen, `${fruit}_stem.png`))
  for (let age = 0; age < 8; age++) {
    const canvas = new Canvas(16, 16)
    canvas.getContext("2d").drawImage(strip, age * 16, 0, 16, 16, 0, 0, 16, 16)
    writeFile(path.join(sourceDir, `${texturesPath}block/${fruit}_stem_age_${age}.png`), await canvas.toBuffer("png"))
    const id = `${fruit}_stem_stage${age}`
    if (writeModel(id, retexture(await assets.getModel(`block/${id}`, { version: to }), `${fruit}_stem`, `${fruit}_stem_age_${age}`))) updatedModels.push(id)
  }
  const attached = `attached_${fruit}_stem`
  if (writeModel(attached, retexture(await assets.getModel(`block/${attached}`, { version: to }), `${fruit}_stem`, `${fruit}_stem_age_7`))) updatedModels.push(attached)
}

const sheet = await loadImage(redstoneSheet)
for (const [row, name] of redstoneTextures.entries()) {
  for (let power = 0; power < 16; power++) {
    const canvas = new Canvas(16, 16)
    canvas.getContext("2d").drawImage(sheet, power * 16, (row + 1) * 16, 16, 16, 0, 0, 16, 16)
    writeFile(path.join(sourceDir, `${texturesPath}block/${name}_power_${power}.png`), await canvas.toBuffer("png"))
  }
}

for (const id of redstoneModels) {
  if (writeModel(id, untint(await assets.getModel(`block/${id}`, { version: to })))) updatedModels.push(id)
}

const wire = await assets.getBlockstate("redstone_wire", { version: to })
const multipart = []
for (let power = 0; power < 16; power++) {
  for (const part of wire.multipart) {
    const id = part.apply.model.replace(/^minecraft:block\//, "")
    const model = await assets.getModel(`block/${id}`, { version: to })
    const lineTexture = model.textures?.line
    const line = (typeof lineTexture === "object" ? lineTexture.sprite : lineTexture).replace(/^minecraft:block\//, "").replace(/^block\//, "")
    const powered = `block/${line}_power_${power}`
    if (writeModel(`${id}_power_${power}`, { parent: `block/${id}`, textures: { line: typeof lineTexture === "object" ? Object.assign({}, lineTexture, { sprite: powered }) : powered } })) updatedModels.push(`${id}_power_${power}`)
    multipart.push({
      apply: Object.assign({}, part.apply, { model: `block/${id}_power_${power}` }),
      when: part.when ? { AND: [part.when, { power: String(power) }] } : { power: String(power) }
    })
  }
}
writeFile(path.join(sourceDir, "assets/minecraft/blockstates/redstone_wire.json"), JSON.stringify({ multipart }))

console.log(`Updated ${updatedModels.length} models${updatedModels.length && updatedModels.length <= 20 ? `: ${updatedModels.join(" ")}` : ""}`)

for (const dir of fs.readdirSync(sourceDir, { recursive: true }).map(d => path.join(sourceDir, d)).filter(d => fs.statSync(d).isDirectory()).sort((a, b) => b.length - a.length)) {
  if (!fs.readdirSync(dir).length) fs.rmdirSync(dir)
}
