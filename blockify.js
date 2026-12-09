import { Canvas, loadImage, ImageData } from "skia-canvas"
import path from "node:path"
import fs from "node:fs"

const mode = "sidecreative"
const dithering = true

const grid = 4
const cellSize = 16 / grid

export const defaults = {
  colourWeight: 1,
  spatialWeight: 0.5,
  edgeThreshold: 0.01,
  keepBlack: false
}

const sides = [
  [0, -1, i => i < grid],
  [0, 1, i => i >= grid * (grid - 1)],
  [-1, 0, i => i % grid === 0],
  [1, 0, i => i % grid === grid - 1]
]

const distance = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

const linear = Array.from({ length: 256 }, (e, c) => {
  c /= 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})

function oklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  ]
}

function average(colours) {
  const sum = [0, 0, 0]
  for (const c of colours) {
    sum[0] += c[0]
    sum[1] += c[1]
    sum[2] += c[2]
  }
  return sum.map(v => v / colours.length)
}

function tileFeatures(data) {
  const lab = []
  for (let i = 0; i < data.length; i += 4) lab.push(oklab(linear[data[i]], linear[data[i + 1]], linear[data[i + 2]]))
  const cells = []
  for (let cy = 0; cy < grid; cy++) {
    for (let cx = 0; cx < grid; cx++) {
      const pixels = []
      for (let y = cy * cellSize; y < (cy + 1) * cellSize; y++) {
        for (let x = cx * cellSize; x < (cx + 1) * cellSize; x++) pixels.push(lab[y * 16 + x])
      }
      cells.push(average(pixels))
    }
  }
  return { mean: average(lab), cells }
}

function targetFeatures(own, split) {
  const cells = new Float64Array(grid * grid * 3)
  const sum = [0, 0, 0]
  for (let i = 0; i < grid * grid; i++) {
    const c = split && split[0](i) ? split[1] : own
    cells[i * 3] = c[0]
    cells[i * 3 + 1] = c[1]
    cells[i * 3 + 2] = c[2]
    sum[0] += c[0]
    sum[1] += c[1]
    sum[2] += c[2]
  }
  return { mean: sum.map(v => v / (grid * grid)), cells }
}

function packFeatures(textures) {
  const order = Array.from(textures.keys()).sort((a, b) => textures[a][4].mean[0] - textures[b][4].mean[0])
  const means = new Float64Array(textures.length * 3)
  const cells = new Float64Array(textures.length * grid * grid * 3)
  for (let i = 0; i < order.length; i++) {
    means.set(textures[order[i]][4].mean, i * 3)
    cells.set(textures[order[i]][4].cells.flat(), i * grid * grid * 3)
  }
  return { textures: order.map(i => textures[i]), means, cells }
}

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
    textures.push([canvas, [r, g, b], path.basename(f, ".png"), i > 0, tileFeatures(data)])
  }

  for (const category of categories) {
    blockifyTypes[category] ??= { textures: [] }
    blockifyTypes[category].textures.push(...textures)
  }
}

const brightness = c => linear[c[0]] + linear[c[1]] + linear[c[2]]

const blackCanvas = new Canvas(16, 16)
const blackCtx = blackCanvas.getContext("2d")
blackCtx.fillStyle = "#000"
blackCtx.fillRect(0, 0, 16, 16)
const blackTile = [blackCanvas, [0, 0, 0], "black", false, tileFeatures(blackCtx.getImageData(0, 0, 16, 16).data)]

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

export default (img, mode = "all", dithering = true, options = {}) => {
  const { colourWeight, spatialWeight, edgeThreshold, keepBlack } = { ...defaults, ...options }
  const { textures: blockTextures, means, cells } = blockifyTypes[mode].packed ??= packFeatures(blockifyTypes[mode].textures)
  const darkest = Math.min(...blockTextures.map(t => brightness(t[1])))

  const imgCanvas = new Canvas(img.width, img.height)
  const imgCtx = imgCanvas.getContext("2d")
  imgCtx.drawImage(img, 0, 0, img.width, img.height)

  const data = imgCtx.getImageData(0, 0, img.width, img.height).data

  const canvas = new Canvas(img.width * 16, img.height * 16)
  const ctx = canvas.getContext("2d")

  const colourMap = new Map()
  const used = {}

  const width = img.width
  const height = img.height

  const pixels = []
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      pixels.push(null)
      continue
    }
    const col = data.slice(i, i + 3)
    if (dithering && width > 32 && height > 32) {
      const d = dither[(((i / 4 / width) | 0) & 7) << 3 | ((i / 4 % width) & 7)]
      col[0] += d
      col[1] += d
      col[2] += d
    }
    pixels.push(col)
  }

  function neighbour(x, y, dx, dy, own) {
    const nx = x + dx
    const ny = y + dy
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) return own
    return pixels[ny * width + nx] ?? own
  }

  const cellCount = grid * grid
  const stride = cellCount * 3
  let lastBest = -1

  function scoreTile(t, targets, limit) {
    const m = t * 3
    const base = t * stride
    let best = Infinity
    for (const target of targets) {
      const colour = colourWeight * ((means[m] - target.mean[0]) ** 2 + (means[m + 1] - target.mean[1]) ** 2 + (means[m + 2] - target.mean[2]) ** 2)
      if (colour >= limit || colour >= best) continue
      const targetCells = target.cells
      let spatial = 0
      for (let i = 0; i < stride; i++) spatial += (cells[base + i] - targetCells[i]) ** 2
      best = Math.min(best, colour + spatialWeight * spatial / cellCount)
    }
    return best
  }

  function bestTile(x, y) {
    const ownRgb = pixels[y * width + x]
    const around = sides.map(([dx, dy, on]) => [on, neighbour(x, y, dx, dy, ownRgb)])
    const key = [ownRgb].concat(around.map(e => e[1])).join(";")
    const cached = colourMap.get(key)
    if (cached) return cached

    const toLab = c => oklab(linear[c[0]], linear[c[1]], linear[c[2]])
    const own = toLab(ownRgb)
    const splits = around.map(([on, c]) => [on, toLab(c)]).filter(([, lab]) => distance(lab, own) > edgeThreshold)
    const targets = [targetFeatures(own)].concat(splits.map(split => targetFeatures(own, split)))

    if (keepBlack && brightness(ownRgb) < darkest / 2) {
      colourMap.set(key, blackTile)
      return blackTile
    }

    let best = lastBest
    let bestScore = Infinity
    if (lastBest !== -1) bestScore = scoreTile(lastBest, targets, Infinity)
    const low = Math.min(...targets.map(target => target.mean[0]))
    const high = Math.max(...targets.map(target => target.mean[0]))
    let start = 0
    while (start < blockTextures.length && means[start * 3] < low) start++
    for (let t = start; t < blockTextures.length; t++) {
      if (means[t * 3] > high && colourWeight * (means[t * 3] - high) ** 2 >= bestScore) break
      const score = scoreTile(t, targets, bestScore)
      if (score < bestScore) {
        bestScore = score
        best = t
      }
    }
    for (let t = start - 1; t >= 0; t--) {
      if (colourWeight * (low - means[t * 3]) ** 2 >= bestScore) break
      const score = scoreTile(t, targets, bestScore)
      if (score < bestScore) {
        bestScore = score
        best = t
      }
    }
    lastBest = best
    colourMap.set(key, blockTextures[best])
    return blockTextures[best]
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!pixels[y * width + x]) continue
      const tex = bestTile(x, y)
      ctx.drawImage(tex[0], x * 16, y * 16)
      used[tex[2]] = used[tex[2]] ? used[tex[2]] + 1 : 1
    }
  }

  ctx.imageSmoothingEnabled = false
  ctx.globalCompositeOperation = "destination-in"
  ctx.drawImage(imgCanvas, 0, 0, canvas.width, canvas.height)

  return canvas
}