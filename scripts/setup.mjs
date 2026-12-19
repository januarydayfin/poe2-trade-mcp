import {createHash, randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {accessSync, constants, copyFileSync, lstatSync, mkdirSync,
  readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname, join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'

const browsers = {
  chrome: {darwin: 'Google/Chrome', win32: ['HKCU\\SOFTWARE\\Google\\Chrome\\NativeMessagingHosts'], scheme: 'chrome'},
  // Brave and Vivaldi on Windows use Chromium's unpatched registry lookup (Chromium -> Google\Chrome).
  brave: {darwin: 'BraveSoftware/Brave-Browser', win32: [
    'HKCU\\SOFTWARE\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts',
    'HKCU\\SOFTWARE\\Chromium\\NativeMessagingHosts',
    'HKCU\\SOFTWARE\\Google\\Chrome\\NativeMessagingHosts'
  ], scheme: 'brave'},
  chromium: {darwin: 'Chromium', win32: ['HKCU\\SOFTWARE\\Chromium\\NativeMessagingHosts'], scheme: 'chrome'},
  edge: {darwin: 'Microsoft Edge', win32: ['HKCU\\SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts'], scheme: 'edge'},
  vivaldi: {darwin: 'Vivaldi', win32: [
    'HKCU\\SOFTWARE\\Vivaldi\\NativeMessagingHosts',
    'HKCU\\SOFTWARE\\Chromium\\NativeMessagingHosts',
    'HKCU\\SOFTWARE\\Google\\Chrome\\NativeMessagingHosts'
  ], scheme: 'vivaldi'}
}
const hostName = 'local.poe2_trade'

export function calcExpectedId(extensionPath, platform = process.platform) {
  const normalized = platform === 'win32'
    ? extensionPath.replace(/^[a-z]:/, s => s.toUpperCase())
    : extensionPath
  const bytes = Buffer.from(normalized, platform === 'win32' ? 'utf16le' : 'utf8')
  return createHash('sha256').update(bytes).digest('hex').slice(0, 32)
    .replace(/./g, c => String.fromCharCode(97 + parseInt(c, 16)))
}

function read(path) {
  const stat = lstatSync(path, {throwIfNoEntry: false})
  if (!stat) return undefined
  if (!stat.isFile()) throw Error(`Ожидается обычный файл: ${path}`)
  return readFileSync(path, 'utf8')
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
  const keys = s => s.replace(/"(?:[^"\\]|\\.)*"/g, '').split(':').length - 1
  if (keys(text) !== keys(JSON.stringify(value))) throw Error(`Повторяющиеся ключи JSON: ${path}`)
  return value
}
const shQuote = value => "'" + value.replaceAll("'", "'\\''") + "'"
function winQuote(value) {
  if (/["\r\n]/.test(value)) throw Error(`Недопустимый символ в пути Windows: ${value}`)
  return '"' + value.replaceAll('%', '%%') + '"'
}
const json = value => JSON.stringify(value, null, 2) + '\n'

function readRegistry(regKey, env) {
  const res = spawnSync('reg', ['query', regKey, '/ve'], {encoding: 'utf8', env})
  if (res.status !== 0) return undefined
  return res.stdout.match(/\sREG_SZ\s+([^\r\n]+)/)?.[1]?.trim()
}
function writeRegistry(regKey, value, env) {
  const args = value === undefined
    ? ['delete', regKey, '/f']
    : ['add', regKey, '/ve', '/t', 'REG_SZ', '/d', value, '/f']
  const res = spawnSync('reg', args, {encoding: 'utf8', env})
  if (res.status !== 0) throw Error(`Не удалось обновить реестр Windows: ${regKey}`)
}

function configureClient(client, clients, config, entry) {
  const path = clients[client]
  if (client === 'opencode') {
    if (config.mcp === undefined) config.mcp = {}
    const mcp = object(config.mcp, path)
    if (mcp.servers === undefined) {
      if (Object.keys(mcp).length) throw Error(`Проверьте формат mcp.servers в ${path}`)
      mcp.servers = {}
    }
    object(mcp.servers, path)['poe2-trade'] = entry
  } else {
    if (config.mcpServers === undefined) config.mcpServers = {}
    object(config.mcpServers, path)['poe2-trade'] = entry
  }
}

function save(changes, regChanges = []) {
  const applied = []
  const regApplied = []
  const verify = ({path, before}) => {
    if (read(path) !== before) throw Error(`Файл изменился во время установки: ${path}`)
  }
  const verifyReg = ({regKey, before, env}) => {
    if (readRegistry(regKey, env) !== before) throw Error(`Ключ реестра изменился во время установки: ${regKey}`)
  }
  changes.forEach(verify)
  regChanges.forEach(verifyReg)
  try {
    for (const change of changes) {
      const {path, before, after, mode} = change
      mkdirSync(dirname(path), {recursive: true, mode: 0o700})
      change.tmp = `${path}.tmp-${randomUUID()}`
      writeFileSync(change.tmp, after, {flag: 'wx', mode})
      if (before !== undefined) {
        change.backup = `${path}.bak-${randomUUID()}`
        copyFileSync(path, change.backup, constants.COPYFILE_EXCL)
        console.log(`Копия: ${change.backup}`)
      }
    }
    for (const change of changes) {
      verify(change)
      renameSync(change.tmp, change.path)
      applied.push(change)
    }
    for (const regChange of regChanges) {
      verifyReg(regChange)
      writeRegistry(regChange.regKey, regChange.after, regChange.env)
      regApplied.push(regChange)
    }
  } catch (error) {
    for (const {regKey, before, env} of regApplied.reverse()) {
      try { writeRegistry(regKey, before, env) }
      catch { console.error(`Не удалось откатить ключ реестра ${regKey}`) }
    }
    for (const {path, after, backup} of applied.reverse()) {
      try {
        if (read(path) !== after) throw Error('Файл изменён извне')
        if (backup) renameSync(backup, path)
        else rmSync(path)
      } catch { console.error(`Не удалось откатить ${path}. Проверьте файл вручную.`) }
    }
    throw error
  } finally {
    for (const {tmp} of changes) if (tmp) rmSync(tmp, {force: true})
  }
}

function build(cwd, platform, env) {
  for (const args of [['ci', '--no-audit', '--no-fund'], ['run', 'build']]) {
    const cmd = platform === 'win32' ? 'cmd.exe' : 'npm'
    const fullArgs = platform === 'win32' ? ['/d', '/s', '/c', 'npm.cmd', ...args] : args
    const result = spawnSync(cmd, fullArgs, {cwd, env, stdio: ['ignore', 'inherit', 'inherit']})
    if (result.status !== 0) throw Error(`Не удалось выполнить npm ${args.join(' ')}. Проверьте npm и зависимости.`)
  }
}

export async function setup({
  argv = process.argv.slice(2),
  cwd = process.cwd(),
  home = homedir(),
  platform = process.platform,
  execPath = process.execPath,
  env = process.env,
  stdin = process.stdin,
  stdout = process.stdout
} = {}) {
  const isWin = platform === 'win32'
  const runner = isWin ? 'setup.cmd' : './setup.sh'
  const clients = {
    opencode: join(cwd, 'opencode.json'),
    'claude-code': join(cwd, '.mcp.json'),
    'claude-desktop': join(
      isWin ? (env.APPDATA || join(home, 'AppData', 'Roaming')) : join(home, 'Library', 'Application Support'),
      'Claude',
      'claude_desktop_config.json'
    ),
    antigravity: join(cwd, '.agents', 'mcp_config.json')
  }
  const usage = `${runner} [--check] [${Object.keys(browsers).join('|')}] [${Object.keys(clients).join('|')}]`

  let lines, input
  async function ask(prompt) {
    if (!input) {
      lines = createInterface({input: stdin, crlfDelay: Infinity})
      input = lines[Symbol.asyncIterator]()
    }
    stdout.write(prompt + ' ')
    const {value, done} = await input.next()
    if (done) throw Error('Ввод прерван.')
    return value.trim()
  }
  async function consent(prompt) {
    if (!/^(y|yes|д|да)$/i.test(await ask(prompt + ' [y/N]'))) throw Error('Отменено.')
  }

  try {
    const args = [...argv]
    if (args.includes('--help') || args.includes('-h')) return console.log(usage)
    const check = args[0] === '--check'
    if (check) args.shift()
    if (platform !== 'darwin' && platform !== 'win32') throw Error('Установщик поддерживает macOS и Windows.')
    if (platform === 'darwin' && process.getuid?.() === 0) throw Error('Запустите от своего пользователя без sudo.')
    const browser = args[0] ?? await ask(`Браузер (${Object.keys(browsers).join(', ')}):`)
    if (!Object.hasOwn(browsers, browser) || args.length > 2) throw Error(usage)
    const client = args[1] ?? await ask(`Клиент (${Object.keys(clients).join(', ')}):`)
    if (!Object.hasOwn(clients, client)) throw Error(usage)

    const main = join(cwd, 'dist', 'main.js')
    const native = join(cwd, 'dist', 'native.js')
    const extension = join(cwd, 'extension')
    const expectedId = calcExpectedId(extension, platform)
    const spec = browsers[browser]
    const manifestPath = isWin
      ? join(home, '.poe2-trade-mcp', 'hosts', browser + '.json')
      : join(home, 'Library', 'Application Support', spec.darwin, 'NativeMessagingHosts', hostName + '.json')
    const launcher = join(home, '.poe2-trade-mcp', 'launchers', browser + (isWin ? '.cmd' : '.sh'))
    const regKeys = isWin ? spec.win32.map(base => `${base}\\${hostName}`) : []
    const configPath = clients[client]
    const original = read(configPath)
    const config = parse(original, configPath)
    const entry = client === 'opencode'
      ? {type: 'local', command: [execPath, main], environment: {POE2_BROWSER: 'extension'}}
      : {...(client === 'claude-code' ? {type: 'stdio'} : {}), command: execPath, args: [main]}
    configureClient(client, clients, config, entry)

    const hostText = read(manifestPath)
    const registered = parse(hostText, manifestPath)
    const savedId = registered.allowed_origins?.[0]?.match?.(/^chrome-extension:\/\/([a-p]{32})\/$/)?.[1]
    accessSync(join(extension, 'manifest.json'), constants.R_OK)
    if (!check) {
      build(cwd, platform, env)
      console.log(`Откройте ${spec.scheme}://extensions → Режим разработчика → Загрузить распакованное расширение.\nПапка: ${extension}`)
    }
    for (const path of [main, native]) {
      if (!lstatSync(path, {throwIfNoEntry: false})?.isFile()) throw Error(`Нет файла ${path}. Выполните ${runner} ${browser} ${client}`)
      accessSync(path, constants.R_OK)
    }
    const id = check ? savedId : (await ask(`ID с карточки расширения [Enter = ${expectedId}]:`)) || expectedId
    if (!id || !/^[a-p]{32}$/.test(id)) throw Error(`Нужен ID из 32 букв a–p. Регистрация: ${manifestPath}`)
    if (id !== expectedId) {
      console.warn(`ID ${id} отличается от расчётного ${expectedId}. Сверьте папку расширения.`)
      if (!check) await consent('Использовать указанный ID?')
    }
    const script = isWin
      ? `@echo off\r\nset "POE2_EXTENSION_ID=${id}"\r\n${winQuote(execPath)} ${winQuote(native)} %*\r\n`
      : `#!/bin/sh\nexport POE2_EXTENSION_ID=${id}\nexec ${shQuote(execPath)} ${shQuote(native)} "$@"\n`
    const manifest = {name: hostName, description: 'PoE 2 Trade MCP', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`]}
    const changes = []
    const current = read(launcher)
    let executable = true
    if (!isWin) {
      try { accessSync(launcher, constants.X_OK) } catch { executable = false }
    }
    if (current !== script || !executable) changes.push({path: launcher, before: current, after: script, mode: 0o700})
    if (!isDeepStrictEqual(registered, manifest)) changes.push({path: manifestPath, before: hostText, after: json(manifest), mode: 0o600})
    if (!isDeepStrictEqual(parse(original, configPath), config)) changes.push({path: configPath, before: original, after: json(config), mode: 0o600})

    const regChanges = isWin
      ? regKeys.map(regKey => ({regKey, before: readRegistry(regKey, env), after: manifestPath, env}))
        .filter(change => change.before !== change.after)
      : []
    const planned = [...changes.map(c => c.path), ...regChanges.map(change => change.regKey)]

    console.log(`${browser} → ${client}; ID: ${id}`)
    if (planned.length) {
      console.log('Требуют настройки:\n' + planned.join('\n'))
      if (check) throw Error(`Выполните ${runner} ${browser} ${client}`)
      await consent('Записать эти файлы с резервными копиями?')
      save(changes, regChanges)
    }
    console.log('Настройки проверены. В расширении нажмите «Открыть рынок» и включите свич MCP. В клиенте вызовите check_auth: ожидается SIGNED_IN.')
  } finally {
    lines?.close()
  }
}

const isMain = process.argv[1] && (() => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) }
  catch { return false }
})()
if (isMain) {
  try { await setup() }
  catch (e) { console.error(e.message); process.exitCode = 1 }
}
