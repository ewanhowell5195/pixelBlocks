import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { PNG } from "pngjs"
import path from "node:path"
import os from "node:os"
import fs from "node:fs"

const run = promisify(execFile)

const tools = "C:/Program Files (x86)/PNGGauntlet/support"
const packDir = "pack"
const ref = process.argv[2] ?? "HEAD"

async function git(...args) {
  const { stdout } = await run("git", args, { maxBuffer: 1 << 28 })
  return stdout.split("\n").filter(Boolean)
}

async function tool(exe, args, okCodes = [0]) {
  try {
    await run(path.join(tools, exe), args)
  } catch (err) {
    if (!okCodes.includes(err.code)) throw new Error(`${exe} failed on ${args.at(-1)}: ${err.stderr || err.message}`)
  }
}

function pixels(buffer) {
  const png = PNG.sync.read(buffer)
  return { width: png.width, height: png.height, data: png.data }
}

function samePixels(a, b) {
  return a.width === b.width && a.height === b.height && Buffer.compare(a.data, b.data) === 0
}

const changed = await git("diff", "--name-only", "--no-renames", "--diff-filter=AM", ref, "--", packDir)
const untracked = await git("ls-files", "--others", "--exclude-standard", "--", packDir)
const files = Array.from(new Set(changed.concat(untracked))).filter(f => f.endsWith(".png") && fs.existsSync(f))

console.log(`${files.length} changed PNGs since ${ref}`)

const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pixelblocks-compress-"))
let before = 0
let after = 0
let done = 0
const rejected = []

async function compress(file, slot) {
  const original = await fs.promises.readFile(file)
  const tmp = path.join(tmpDir, `${slot}.png`)
  await fs.promises.writeFile(tmp, original)

  await tool("pngout.exe", ["/y", "/q", tmp], [0, 2])
  await tool("optipng.exe", ["-o7", "-quiet", tmp])
  await tool("DeflOpt.exe", ["/s", tmp])

  const result = await fs.promises.readFile(tmp)
  before += original.length
  if (result.length < original.length) {
    if (samePixels(pixels(original), pixels(result))) {
      await fs.promises.writeFile(file, result)
      after += result.length
    } else {
      rejected.push(file)
      after += original.length
    }
  } else {
    after += original.length
  }
  done++
  if (done % 50 === 0 || done === files.length) console.log(`${done}/${files.length}`)
}

const queue = files.slice()
await Promise.all(Array.from({ length: os.availableParallelism() }, async (e, slot) => {
  while (queue.length) await compress(queue.shift(), slot)
}))

await fs.promises.rm(tmpDir, { recursive: true, force: true })

console.log(`${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`)
if (rejected.length) console.log(`Kept ${rejected.length} originals whose compressed pixels did not match:\n  ${rejected.join("\n  ")}`)
