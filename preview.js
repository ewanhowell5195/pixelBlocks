import { Canvas, loadImage } from "skia-canvas"
import { execFileSync } from "node:child_process"
import path from "node:path"
import fs from "node:fs"

const textures = process.argv.slice(2)
if (!textures.length) {
  console.log("Usage: node preview.js <texture path under source/assets/minecraft/textures> ...")
  process.exit(1)
}

const outDir = "./output"
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, "blockify-old.js"), execFileSync("git", ["show", "HEAD:blockify.js"]))

const { default: blockify } = await import("./blockify.js")
const { default: oldBlockify } = await import("./output/blockify-old.js")

const variants = JSON.parse(process.env.VARIANTS ?? "[{}]")

const panel = Number(process.env.PANEL ?? 384)
const label = 20
const sheet = new Canvas(panel * (2 + variants.length), textures.length * (panel + label))
const ctx = sheet.getContext("2d")
ctx.fillStyle = "#3c3c3c"
ctx.fillRect(0, 0, sheet.width, sheet.height)
ctx.imageSmoothingEnabled = false
ctx.font = "14px sans-serif"

for (const [row, texture] of textures.entries()) {
  const img = await loadImage(path.join("./source/assets/minecraft/textures", texture))
  const scale = Math.min(panel / img.width, panel / img.height)
  const w = img.width * scale
  const h = img.height * scale
  const y = row * (panel + label)
  const panels = [img, oldBlockify(img, "allcreative")].concat(variants.map(v => blockify(img, v.mode ?? "allcreative", v.dithering ?? true, v.options)))
  for (const [col, image] of panels.entries()) ctx.drawImage(image, col * panel, y, w, h)
  ctx.fillStyle = "#ffffff"
  ctx.fillText(`${texture}    source / old / ${variants.map((v, i) => v.label ?? i + 1).join(" / ")}`, 4, y + panel + 15)
  ctx.fillStyle = "#3c3c3c"
}

await sheet.saveAs(path.join(outDir, "preview.png"))
console.log(`Saved ${path.join(outDir, "preview.png")}`)
