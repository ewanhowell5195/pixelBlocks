import { Canvas, loadImage } from "skia-canvas"
import blockify from "./blockify.js"
import path from "node:path"
import fs from "node:fs"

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

const inDir = "./source"
const outDir = "./pack"
const backupDir = "./backup"

const passthrough = [
  "assets/minecraft/optifine/colormap/water.png"
]

if (fs.existsSync(backupDir)) {
  await fs.promises.rm(backupDir, { recursive: true, force: true })
}

if (fs.existsSync(outDir)) {
  console.log(`Creating backup of "${outDir}" created at "${backupDir}"`)
  await fs.promises.mkdir(backupDir, { recursive: true })
  for (const dirent of fs.readdirSync(outDir)) {
    if (dirent === ".git") continue
    await fs.promises.cp(path.join(outDir, dirent), path.join(backupDir, dirent), { recursive: true })
  }
  console.log(`Backup of "${outDir}" created at "${backupDir}"`)
}

if (fs.existsSync(outDir)) {
  const dirents = await fs.promises.readdir(outDir, { withFileTypes: true })
  for (const dirent of dirents) {
    const fullPath = path.join(outDir, dirent.name)
    if (dirent.name === ".git") continue
    if (dirent.isDirectory()) {
      await fs.promises.rm(fullPath, { recursive: true, force: true })
    } else {
      await fs.promises.unlink(fullPath)
    }
  }
}

const files = []

for await (const file of getFiles(inDir)) {
  files.push(file)
}

for (let i = 0; i < files.length; i += 50) {
  await Promise.all(
    files.slice(i, i + 50).map(async (file) => {
      const input = path.relative(inDir, file)
      const output = path.join(outDir, input)
      await fs.promises.mkdir(path.dirname(output), { recursive: true })

      if (file.endsWith(".png") && !passthrough.includes(input.replaceAll("\\", "/"))) {
        let img = await loadImage(file)
        if (input === "pack.png") {
          const downscaled = new Canvas(img.width / 4, img.height / 4)
          const ctx = downscaled.getContext("2d")
          ctx.imageSmoothingQuality = "high"
          ctx.drawImage(img, 0, 0, downscaled.width, downscaled.height)
          img = downscaled
        }
        const blockified = blockify(img, "allcreative", true, { keepBlack: input.replaceAll("\\", "/").startsWith("assets/minecraft/textures/environment/celestial/moon/") })
        return blockified.saveAs(output).then(() => {
          console.log(`Blockified "${input}"`)  
        }).catch(() => {
          fs.promises.copyFile(file, output)
          console.log(`Failed to blockify "${input}", copied instead`)
        })
      } else if (file.endsWith(".json") || file.endsWith(".mcmeta")) {
        const json = JSON.parse((await fs.promises.readFile(file, "utf8")).replace(/^﻿/, ""))
        return fs.promises.writeFile(output, JSON.stringify(json)).then(() => {
          console.log(`Minified "${input}"`)
        })
      } else {
        return fs.promises.copyFile(file, output).then(e => {
          console.log(`Copied "${input}"`)
        })
      }
    })
  )
}

if (fs.existsSync(backupDir)) {
  const files = []

  for await (const file of getFiles(outDir)) {
    if (!file.endsWith(".png")) continue
    files.push(file)
  }

  for (let i = 0; i < files.length; i += 50) {
    await Promise.all(files.slice(i, i + 50).map(async (file) => {
      const relativePath = path.relative(outDir, file)
      const backupFilePath = path.join(backupDir, relativePath)

      if (!fs.existsSync(backupFilePath)) return
      
      const currentImage = await loadImage(file)
      const backupImage = await loadImage(backupFilePath)
      const currentCanvas = new Canvas(currentImage.width, currentImage.height)
      const backupCanvas = new Canvas(backupImage.width, backupImage.height)
      const currentCtx = currentCanvas.getContext("2d")
      const backupCtx = backupCanvas.getContext("2d")
      currentCtx.drawImage(currentImage, 0, 0)
      backupCtx.drawImage(backupImage, 0, 0)

      const currentPixelData = currentCtx.getImageData(0, 0, currentImage.width, currentImage.height).data
      const backupPixelData = backupCtx.getImageData(0, 0, backupImage.width, backupImage.height).data

      if (Buffer.compare(Buffer.from(currentPixelData), Buffer.from(backupPixelData)) === 0) {
        await fs.promises.copyFile(backupFilePath, file)
        console.log(`Replaced with original from backup: "${relativePath}"`)
      } else {
        console.log(`Keeping as it is unique: "${relativePath}"`)
      }
    }))
  }
}