# PoE 2 Trade MCP

Локальный MCP-сервер для поиска предметов на [PoE 2 Trade](https://www.pathofexile.com/trade2/search/poe2). Можно попросить агента подобрать вещи, сравнить предложения и проверить, доступен ли выбранный лот. Телепортация требует отдельной команды и подтверждения в браузере. Покупку выполняет игрок.

**[Пользователю: установка](#установка-на-macos)** · **[Подключение клиентов](docs/clients.md)** · **[ИИ-агенту: настройка и проверка](AGENTS.md)**

Проверено на macOS с Node.js 26, Google Chrome и OpenCode: вход, поиск, сортировка, пагинация и проверка лота. Для Brave, Chromium и других клиентов ниже приведена настройка; сквозной тест в них пока не проводился. Реальная телепортация через MCP не проверена.

## Если Chrome уже работает и нужен Brave

1. В Chrome на вкладке Trade нажмите **Отключить MCP**. Один локальный компонент обслуживает один подключённый браузер одновременно.
2. В Brave откройте `brave://extensions`, включите **Режим разработчика** → **Загрузить распакованное расширение**. Выберите **ту же папку `extension/`** из проекта. Сравните ID на карточках расширения в Chrome и Brave.
3. Если ID одинаковый, скопируйте существующую регистрацию Chrome в Brave. Команда `cp -n` сохранит уже существующий файл, если он есть.

   ```sh
   base="$HOME/Library/Application Support"
   target="$base/BraveSoftware/Brave-Browser/NativeMessagingHosts"
   mkdir -p "$target"
   cp -n "$base/Google/Chrome/NativeMessagingHosts/local.poe2_trade.json" "$target/"
   ```

4. Если ID различается, копирование не подойдёт: см. [проверку ID](#2-загрузите-расширение-и-сверьте-id). Для поочерёдной работы проще использовать одну папку и одинаковый ID.
5. Войдите на сайт **в Brave**, откройте [поиск](https://www.pathofexile.com/trade2/search/poe2), выберите лигу и нажмите в расширении **Подключить MCP**. Попросите агента вызвать `check_auth`. Ожидаемый ответ — `SIGNED_IN`. Настройки MCP-клиента менять не нужно.

## Установка на macOS

Понадобятся Git, Node.js с npm, доступ к приватному репозиторию и браузер с поддержкой Manifest V3, `activeTab`, `scripting` и Native Messaging. Сам по себе движок Chromium не гарантирует поддержку всех этих возможностей. Для Windows и Linux потребуется адаптировать запуск локального компонента и его регистрацию.

### 1. Получите проект

```sh
git clone https://github.com/januarydayfin/poe2-trade-mcp.git
cd poe2-trade-mcp
npm ci
command -v node
```

Дальнейшие команды запускайте из корня проекта. Выберите постоянное расположение: после переноса папки могут измениться путь до сервера и ID расширения.

### 2. Загрузите расширение и сверьте ID

Откройте страницу расширений, включите **Режим разработчика** и через **Загрузить распакованное расширение** выберите `extension/` с файлом `manifest.json`. Подтвердите разрешение на обмен с локальным приложением. Скопируйте ID установленного расширения — 32 буквы от `a` до `p`.

| Браузер | Страница расширений | Значение `browser` для шага 3 |
|---|---|---|
| Chrome | `chrome://extensions` | `Google/Chrome` |
| Brave Stable | `brave://extensions` | `BraveSoftware/Brave-Browser` |
| Chromium | `chrome://extensions` | `Chromium` |
| Microsoft Edge | `edge://extensions` | `Microsoft Edge` |
| Vivaldi | `vivaldi://extensions` | `Vivaldi` |

Для другой сборки уточните каталог пользовательских Native Messaging Hosts у разработчика браузера. Папка расширения, профиль `Default` и каталог `NativeMessagingHosts` — разные места. [Документация Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging).

**Важно для нового клона:** в [src/native.ts](src/native.ts) есть две привязки к компьютеру. Сверьте первую строку `#!` с абсолютным путём из `command -v node`, а `chrome-extension://…/` в проверке `process.argv[2]` — с ID на карточке. Если отличаются, замените только путь и ID локально, сохранив `#!`, префикс и завершающий `/`. Проверку источника оставьте включённой. Не отправляйте локальные замены в Git.

```sh
npm run build
npm test
```

### 3. Зарегистрируйте локальный компонент

В примере выбран Brave. Замените `browser` по таблице, вставьте фактический ID вместо `YOUR_EXTENSION_ID` и выполните блок целиком. Он проверит ID и исполняемый файл, создаст манифест только для текущего пользователя и остановится, если файл уже существует.

```sh
browser='BraveSoftware/Brave-Browser'
extension_id='YOUR_EXTENSION_ID'
node --input-type=module - "$browser" "$extension_id" <<'NODE'
import { accessSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
const [browser, id] = process.argv.slice(2)
if (!/^[a-p]{32}$/.test(id)) throw Error('Проверьте ID расширения')
const path = resolve('dist/native.js')
accessSync(path, constants.X_OK)
const origin = `chrome-extension://${id}/`
const host = readFileSync(path, 'utf8')
if (!host.includes(origin)) throw Error('ID не совпадает с dist/native.js. Повторите шаг 2')
accessSync(host.split('\n')[0].slice(2), constants.X_OK)
const dir = join(homedir(), 'Library/Application Support', browser, 'NativeMessagingHosts')
mkdirSync(dir, {recursive:true, mode:0o700})
const file = join(dir, 'local.poe2_trade.json')
const manifest = {name:'local.poe2_trade', description:'PoE 2 Trade MCP', path,
  type:'stdio', allowed_origins:[origin]}
writeFileSync(file, JSON.stringify(manifest, null, 2), {flag:'wx', mode:0o600})
console.log(file)
NODE
```

При `EEXIST` проверьте `path` и `allowed_origins` в уже зарегистрированном файле. Если значения устарели, сделайте резервную копию перед заменой. Не используйте `sudo`.

### 4. Подключите браузер и клиента

1. Войдите в аккаунт на `https://www.pathofexile.com` в обычном браузере. В английской версии [Trade](https://www.pathofexile.com/trade2/search/poe2) выберите лигу. Не передавайте агенту логин, пароль, cookies или токены.
2. В меню расширений выберите **PoE 2 Trade** → **Подключить MCP**. Значок `ON` показывает связь с локальным компонентом. Оставьте вкладку открытой. Кнопка **Прочитать один лот** проверяет сайт отдельно от MCP.
3. [Настройте OpenCode, Claude Code, Claude Desktop или Antigravity](docs/clients.md). Попросите агента: «Проверь `check_auth`, затем покажи доступные лиги через `get_leagues`». Ожидается `SIGNED_IN` и список лиг.
4. Попробуйте: «Найди три шлема в текущей сезонной лиге. Требуемый уровень до 45, цена до 1 Exalted Orb, минимум 100 суммарного здоровья. Отсортируй по здоровью по убыванию. Не телепортируй».

### Как читать результат

Рынок может сообщать о тысячах совпадений и вернуть только часть ID. `total` — число совпадений по данным сайта, `availableIds` — доступные ID, `loaded` — загруженные лоты. Сервер показывает по три предложения. Локальный рейтинг учитывает предпочтения в пределах пакета до девяти лотов. Поиск и ссылки `ref` хранятся в памяти клиента до перезапуска сервера или вытеснения из последних 20 поисков.

При отдельной команде на переход проверьте предмет, продавца, цену и комиссию в диалоге. На подтверждение есть 45 секунд. Расширение может открыть поиск в подключённой вкладке. При `MANUAL` перейдите по ссылке и сверьте лот сами. При `UNKNOWN` сначала проверьте игру: автоматически повторять запрос нельзя.

## Диагностика

| Симптом | Что проверить |
|---|---|
| `CONNECT_EXTENSION` или нет значка `ON` | Нажмите **Подключить MCP** на вкладке Trade. Проверьте путь манифеста именно для этого браузера, ID в обоих местах, `dist/native.js` и путь Node в первой строке. |
| `BUSY` или второй браузер не подключается | Дождитесь завершения запроса, отключите прежний браузер. Все клиенты используют один `~/.poe2-trade-mcp/chrome.sock`. |
| `OPEN_TRADE`, `LOGIN_REQUIRED`, `CHALLENGE` | Откройте английскую страницу поиска, пройдите вход и проверку вручную. После смены вкладки подключите её заново. |
| `RATE_LIMITED` | Дождитесь окончания паузы, не повторяйте запросы в цикле. |
| `EXPIRED` | Повторите поиск и выберите лот заново. |
| После обновления нет кнопки или инструментов | `npm ci`, `npm run build`, перезагрузите расширение, подключите вкладку и перезапустите подключение MCP. |

Расширение использует сессию сайта внутри выбранной вкладки. Не запускайте недоверенные программы под тем же пользователем: им может быть доступен локальный сокет. Для отключения нажмите **Отключить MCP**. Для удаления уберите запись клиента, расширение и только его файл `local.poe2_trade.json` в каталоге выбранного браузера.

Проект частный. Используйте его в пределах собственного разрешения GGG и [условий площадки](https://www.pathofexile.com/legal/terms-of-use-and-privacy-policy). Внутренний формат Trade может меняться.
