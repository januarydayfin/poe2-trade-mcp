import {createHash, randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {accessSync, constants, copyFileSync, lstatSync, mkdirSync,
  readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname, join} from 'node:path'
import {createInterface} from 'node:readline'
import {isDeepStrictEqual} from 'node:util'

const root = process.cwd()
const support = join(homedir(), 'Library/Application Support')
const browsers = {
  chrome: ['Google/Chrome', 'chrome'],
  brave: ['BraveSoftware/Brave-Browser', 'brave'],
  chromium: ['Chromium', 'chrome'],
  edge: ['Microsoft Edge', 'edge'],
  vivaldi: ['Vivaldi', 'vivaldi']
}
const clients = {
  opencode: join(root, 'opencode.json'),
  'claude-code': join(root, '.mcp.json'),
  'claude-desktop': join(support, 'Claude/claude_desktop_config.json'),
  antigravity: join(root, '.agents/mcp_config.json')
}
const main = join(root, 'dist/main.js')
const native = join(root, 'dist/native.js')
const extension = join(root, 'extension')
const expectedId = createHash('sha256').update(extension).digest('hex').slice(0,32)
  .replace(/./g, c => String.fromCharCode(97 + parseInt(c,16)))
const hostName = 'local.poe2_trade'
const usage = `./setup.sh [--check] [${Object.keys(browsers).join('|')}] [${Object.keys(clients).join('|')}]`

let lines, input
async function ask(prompt) {
  if (!input) {
    lines = createInterface({input: process.stdin, crlfDelay: Infinity})
    input = lines[Symbol.asyncIterator]()
  }
  process.stdout.write(prompt + ' ')
  const {value, done} = await input.next()
  if (done) throw Error('Ввод прерван.')
  return value.trim()
}

async function consent(prompt) {
  if (!/^(y|yes|д|да)$/i.test(await ask(prompt + ' [y/N]'))) throw Error('Отменено.')
}

function read(path) {
  const stat = lstatSync(path, {throwIfNoEntry:false})
  if (!stat) return undefined
  if (!stat.isFile()) throw Error(`Ожидается обычный файл: ${path}`)
  return readFileSync(path,'utf8')
}
function object(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(`Ожидается объект JSON: ${path}`)
  return value
}
function parse(text, path) {
  if (text === undefined) return {}
  let value
  try { value = object(JSON.parse(text), path) }
  catch { throw Error(`Нужен корректный JSON без комментариев: ${path}. Файл не изменён.`) }
  // Every colon outside a string is one property. JSON.parse drops duplicate keys.
  const keys = s => s.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length - 1
  if (keys(text) !== keys(JSON.stringify(value))) throw Error(`Повторяющиеся ключи JSON: ${path}`)
  return value
}
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
const json = value => JSON.stringify(value,null,2) + '\n'

function configureClient(client, config, entry) {
  const path = clients[client]
  if (client === 'opencode') {
    if (config.mcp === undefined) config.mcp = {}
    const mcp = object(config.mcp,path)
    if (mcp.servers === undefined) {
      if (Object.keys(mcp).length) throw Error(`Проверьте формат mcp.servers в ${path}`)
      mcp.servers = {}
    }
    object(mcp.servers,path)['poe2-trade'] = entry
  } else {
    if (config.mcpServers === undefined) config.mcpServers = {}
    object(config.mcpServers,path)['poe2-trade'] = entry
  }
}

function save(changes) {
  const applied = []
  const verify = ({path,before}) => {
    if (read(path) !== before) throw Error(`Файл изменился во время установки: ${path}`)
  }
  changes.forEach(verify)
  try {
    for (const change of changes) {
      const {path,before,after,mode} = change
      mkdirSync(dirname(path), {recursive:true,mode:0o700})
      change.tmp = `${path}.tmp-${randomUUID()}`
      writeFileSync(change.tmp,after,{flag:'wx',mode})
      if (before !== undefined) {
        change.backup = `${path}.bak-${randomUUID()}`
        copyFileSync(path,change.backup,constants.COPYFILE_EXCL)
        console.log(`Копия: ${change.backup}`)
      }
    }
    for (const change of changes) {
      verify(change)
      renameSync(change.tmp,change.path)
      applied.push(change)
    }
  } catch (error) {
    for (const {path,after,backup} of applied.reverse()) {
      try {
        if (read(path) !== after) throw Error('Файл изменён извне')
        if (backup) renameSync(backup,path)
        else rmSync(path)
      } catch { console.error(`Не удалось откатить ${path}. Проверьте файл вручную.`) }
    }
    throw error
  } finally {
    for (const {tmp} of changes) if (tmp) rmSync(tmp,{force:true})
  }
}

function build() {
  for (const args of [['ci','--no-audit','--no-fund'],['run','build']]) {
    const result = spawnSync('npm',args,{stdio:['ignore','inherit','inherit']})
    if (result.status !== 0) throw Error(`Не удалось выполнить npm ${args.join(' ')}. Проверьте npm и зависимости.`)
  }
}

async function setup() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) return console.log(usage)
  const check = args[0] === '--check'
  if (check) args.shift()
  if (process.platform !== 'darwin') throw Error('Установщик предназначен для macOS.')
  if (process.getuid() === 0) throw Error('Запустите от своего пользователя без sudo.')
  const browser = args[0] ?? await ask(`Браузер (${Object.keys(browsers).join(', ')}):`)
  if (!Object.hasOwn(browsers,browser) || args.length > 2) throw Error(usage)
  const client = args[1] ?? await ask(`Клиент (${Object.keys(clients).join(', ')}):`)
  if (!Object.hasOwn(clients,client)) throw Error(usage)
  const [dir,scheme] = browsers[browser]
  const manifestPath = join(support,dir,'NativeMessagingHosts',hostName+'.json')
  const launcher = join(homedir(),'.poe2-trade-mcp','launchers',browser+'.sh')
  const configPath = clients[client]
  const original = read(configPath)
  const config = parse(original,configPath)
  const entry = client === 'opencode'
    ? {type:'local',command:[process.execPath,main],environment:{POE2_BROWSER:'extension'}}
    : {...(client==='claude-code'?{type:'stdio'}:{}),command:process.execPath,args:[main]}
  configureClient(client,config,entry)
  const hostText = read(manifestPath)
  const registered = parse(hostText,manifestPath)
  const savedId = registered.allowed_origins?.[0]?.match?.(/^chrome-extension:\/\/([a-p]{32})\/$/)?.[1]
  accessSync(join(extension,'manifest.json'),constants.R_OK)
  if (!check) {
    build()
    console.log(`Откройте ${scheme}://extensions → Режим разработчика → Загрузить распакованное расширение.\nПапка: ${extension}`)
  }
  for (const path of [main,native]) {
    if (!lstatSync(path,{throwIfNoEntry:false})?.isFile()) throw Error(`Нет файла ${path}. Выполните ./setup.sh ${browser} ${client}`)
    accessSync(path,constants.R_OK)
  }
  const id = check ? savedId : (await ask(`ID с карточки расширения [Enter = ${expectedId}]:`)) || expectedId
  if (!id || !/^[a-p]{32}$/.test(id)) throw Error(`Нужен ID из 32 букв a–p. Регистрация: ${manifestPath}`)
  if (id !== expectedId) {
    console.warn(`ID ${id} отличается от расчётного ${expectedId}. Сверьте папку расширения.`)
    if (!check) await consent('Использовать указанный ID?')
  }
  const script = `#!/bin/sh\nexport POE2_EXTENSION_ID=${id}\nexec ${quote(process.execPath)} ${quote(native)} "$@"\n`
  const manifest = {name:hostName,description:'PoE 2 Trade MCP',path:launcher,type:'stdio',allowed_origins:[`chrome-extension://${id}/`]}
  const changes = []
  const current = read(launcher)
  let executable = true
  try { accessSync(launcher,constants.X_OK) } catch { executable = false }
  if (current !== script || !executable) changes.push({path:launcher,before:current,after:script,mode:0o700})
  if (!isDeepStrictEqual(registered,manifest)) changes.push({path:manifestPath,before:hostText,after:json(manifest),mode:0o600})
  if (!isDeepStrictEqual(parse(original,configPath),config)) changes.push({path:configPath,before:original,after:json(config),mode:0o600})
  console.log(`${browser} → ${client}; ID: ${id}`)
  if (changes.length) {
    console.log('Требуют настройки:\n'+changes.map(c=>c.path).join('\n'))
    if (check) throw Error(`Выполните ./setup.sh ${browser} ${client}`)
    await consent('Записать эти файлы с резервными копиями?')
    save(changes)
  }
  console.log('Настройки проверены. В расширении нажмите «Открыть рынок» и включите свич MCP. В клиенте вызовите check_auth: ожидается SIGNED_IN.')
}
try { await setup() }
catch (e) { console.error(e.message); process.exitCode = 1 }
finally { lines?.close() }
