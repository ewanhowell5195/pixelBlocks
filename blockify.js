import { Canvas, loadImage, ImageData } from "skia-canvas"
import path from "node:path"
import fs from "node:fs"

const mode = "sidecreative"
const dithering = true

const getFiles = async function*(dir) {
  const dirents = await fs.promises.readdir(dir, { withFileTypes: true })
  for (const dirent of dirents) {
    const res = path.resolve(dir, dirent.name)
    if (dirent.isDirectory()) {
      yield* getFiles(res)
    } else {
      yield res
    }
  }
}

const blockifyTypes = {}

const blockifyFiles = []
for await (const f of getFiles("./blocks")) {
  if (!f.endsWith(".png")) continue
  const folders = path.relative("./blocks", f).split(/\\|\//).slice(0, -1)
  const creative = folders.at(-1) === "creative"
  if (creative) folders.pop()

  let categories
  if (folders[1] === "all") {
    categories = fs.readdirSync(`./blocks/${folders[0]}`, { withFileTypes: true }).filter(f => f.isDirectory()).map(f => f.name)
  } else {
    categories = Array.from(new Set(folders))
  }

  blockifyFiles.push([f, categories, creative])
}

const creativeCategories = new Set(blockifyFiles.filter(e => e[2]).flatMap(e => e[1]))
const categoryNames = {}
for (const [f, baseCategories, creative] of blockifyFiles) {
  const name = path.basename(f)
  const categories = (creative ? baseCategories.map(c => c + "creative") : baseCategories.flatMap(c => creativeCategories.has(c) ? [c, c + "creative"] : [c])).filter(c => {
    categoryNames[c] ??= new Set()
    if (categoryNames[c].has(name)) return false
    categoryNames[c].add(name)
    return true
  })
  if (!categories.length) continue

  const img = await loadImage(f)
  const h = Math.floor(img.height / 16)

  const textures = []

  for (let i = 0; i < h; i++) {
    const canvas = new Canvas(16, 16)
    const ctx = canvas.getContext("2d")
    ctx.drawImage(img, 0, -(i * 16))
    const data = ctx.getImageData(0, 0, 16, 16).data
    let r = 0, g = 0, b = 0, x = 0, transparent = false
    for (let i = 0; i < data.length; i += 4) {
      if (!transparent && data[i + 3] !== 255) transparent = true
      if (data[i + 3] === 0) {
        throw new Error(`Tried to load transparent blockify texture "${f}"`)
      }
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      x++
    }
    r = Math.floor(r / x)
    g = Math.floor(g / x)
    b = Math.floor(b / x)
    if (transparent) {
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 255) data[i + 3] = 255
      }
      ctx.putImageData(new ImageData(data, 16, 16), 0, 0)
    }
    const rgb = `${r},${g},${b}`
    textures.push([canvas, [r, g, b], path.basename(f, ".png"), i > 0])
  }

  for (const category of categories) {
    blockifyTypes[category] ??= { textures: [] }
    blockifyTypes[category].textures.push(...textures)
  }
}

for (const type of Object.values(blockifyTypes)) {
  type.colours = type.textures.map(e => e[1])
}

const distance = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

const ditherScale = 3
const ditherDelta = 1 << (5 - ditherScale)
const dither = Array(8*8).fill(0).map((e, i) => {
  const q = i ^ (i >> 3)
  return ((
     (i & 4) >> 2 | (q & 4) >> 1
   | (i & 2) << 1 | (q & 2) << 2
   | (i & 1) << 4 | (q & 1) << 5
  ) >> ditherScale) - ditherDelta
})

export default (img, mode = "all", dithering = true) => {
  const blockTextures = blockifyTypes[mode].textures
  const blockColours = blockifyTypes[mode].colours

  const imgCanvas = new Canvas(img.width, img.height)
  const imgCtx = imgCanvas.getContext("2d")
  imgCtx.drawImage(img, 0, 0, img.width, img.height)

  const data = imgCtx.getImageData(0, 0, img.width, img.height).data

  const canvas = new Canvas(img.width * 16, img.height * 16)
  const ctx = canvas.getContext("2d")

  const colourMap = new Map()
  const used = {}

  const nearestColour = colour => blockColours.reduce((a, v, i) => distance(colour, v) < a[0] ? [distance(colour, v), i] : a, [Infinity, 0])[1]

  const width = img.width
  const height = img.height
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 0) {
      const col = data.slice(i, i + 3)
      if (dithering && width > 32 && height > 32) {
        const d = dither[(((i / 4 / width) | 0) & 7) << 3 | ((i / 4 % width) & 7)]
        col[0] += d
        col[1] += d
        col[2] += d
      }
      const colString = col.toString()
      const tex = colourMap.get(colString) ?? blockTextures[nearestColour(col)]
      colourMap.set(colString, tex)
      ctx.drawImage(tex[0], (i / 4 % img.width) * 16, Math.floor(i / 4 / img.width) * 16)
      used[tex[2]] = used[tex[2]] ? used[tex[2]] + 1 : 1
    }
  }

  ctx.imageSmoothingEnabled = false
  ctx.globalCompositeOperation = "destination-in"
  ctx.drawImage(imgCanvas, 0, 0, canvas.width, canvas.height)

  return canvas
}