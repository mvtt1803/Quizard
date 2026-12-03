import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDirectory = fileURLToPath(new URL('../', import.meta.url))
const packageJson = JSON.parse(await readFile(join(rootDirectory, 'package.json'), 'utf8'))
const installerName = `Quizard_${packageJson.version}_x64-setup.exe`
const sourcePath = join(rootDirectory, 'src-tauri', 'target', 'release', 'bundle', 'nsis', installerName)
const targetPath = join(rootDirectory, 'Quizard-Setup.exe')

await copyFile(sourcePath, targetPath)
console.log(`Copied installer to ${targetPath}`)
