# Настройка клиентов на macOS и Windows

Установщик предлагает выбор в терминале:
- **macOS:** `./setup.sh` (или напрямую `./setup.sh chrome claude-desktop`, справка `./setup.sh --help`).
- **Windows (PowerShell):** `.\setup.cmd` (или напрямую `.\setup.cmd brave opencode`, справка `.\setup.cmd --help`). В `cmd.exe` префикс `.\` не обязателен.

| Браузер | Аргумент | Страница расширений | Регистрация Native Messaging (Windows `HKCU`) |
|---|---|---|---|
| Google Chrome | `chrome` | `chrome://extensions` | `HKCU\SOFTWARE\Google\Chrome\NativeMessagingHosts\local.poe2_trade` |
| Brave Stable | `brave` | `brave://extensions` | `HKCU\SOFTWARE\BraveSoftware\Brave-Browser\NativeMessagingHosts\local.poe2_trade`, а также `HKCU\SOFTWARE\Chromium\NativeMessagingHosts\local.poe2_trade` и `HKCU\SOFTWARE\Google\Chrome\NativeMessagingHosts\local.poe2_trade` (Brave на Windows ищет хост в ключах Chromium/Chrome) |
| Chromium | `chromium` | `chrome://extensions` | `HKCU\SOFTWARE\Chromium\NativeMessagingHosts\local.poe2_trade` |
| Microsoft Edge | `edge` | `edge://extensions` | `HKCU\SOFTWARE\Microsoft\Edge\NativeMessagingHosts\local.poe2_trade` |
| Vivaldi | `vivaldi` | `vivaldi://extensions` | `HKCU\SOFTWARE\Vivaldi\NativeMessagingHosts\local.poe2_trade`, а также `HKCU\SOFTWARE\Chromium\NativeMessagingHosts\local.poe2_trade` и `HKCU\SOFTWARE\Google\Chrome\NativeMessagingHosts\local.poe2_trade` (Vivaldi на Windows ищет хост в ключах Chromium/Chrome) |

| Клиент | Аргумент | Куда записывается `poe2-trade` | Как применить |
|---|---|---|---|
| [OpenCode v2](https://opencode.ai/docs/mcp-servers/) | `opencode` | `opencode.json` проекта | Откройте папку проекта в OpenCode, проверьте `/mcps`, при необходимости `/reload`. На Windows запускайте нативный OpenCode (Desktop `.exe` или `npm i -g @opencode/cli`), а не из WSL. |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `claude-code` | `.mcp.json` проекта | Подтвердите подключение в проекте, проверьте `/mcp`. |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | `claude-desktop` | macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`<br>Windows: `%APPDATA%\Claude\claude_desktop_config.json` | Перезапустите приложение. |
| [Antigravity](https://antigravity.google/docs/mcp) | `antigravity` | `.agents/mcp_config.json` проекта | Откройте доверенную папку в клиенте с поддержкой конфигурации проекта. |

## Что делает установщик

При установке выполняются `npm ci` и `npm run build`. Это обновляет `node_modules/` и `dist/` до запроса о записи настроек. Код запускается от вашего пользователя без `sudo` / прав администратора. После сверки ID скрипт показывает планируемые изменения. Подтверждение разрешает записать:

- **macOS:**
  - файл запуска `~/.poe2-trade-mcp/launchers/<браузер>.sh` с ID и путём Node.js;
  - `local.poe2_trade.json` в `~/Library/Application Support/<Браузер>/NativeMessagingHosts/`;
  - запись `poe2-trade` в конфигурации выбранного клиента.
- **Windows:**
  - файл запуска `%USERPROFILE%\.poe2-trade-mcp\launchers\<браузер>.cmd` с ID и путём `node.exe`;
  - манифест `%USERPROFILE%\.poe2-trade-mcp\hosts\<браузер>.json`;
  - строковое значение по умолчанию в реестре `HKCU` (см. таблицу выше, через штатный `reg.exe`);
  - запись `poe2-trade` в конфигурации выбранного клиента.

Копии изменяемых файлов сохраняются рядом с суффиксом `.bak-…`. При ошибке записи скрипт откатывает изменённые файлы и ключи реестра. Остальные записи JSON сохраняются. Формат с комментариями не поддерживается. При переносе папки проекта или смене пути к Node.js повторите установку. Не отправляйте локальные конфиги и `.bak-…` в Git.

У каждого браузера может быть свой ID. Скрипт предлагает значение, рассчитанное по пути `extension/` (UTF-8 на macOS, UTF-16LE с нормализацией буквы диска на Windows); **источник фактического ID — карточка расширения**. Если значения отличаются, проверьте папку и вставьте фактический ID. `--check` проверяет локальные файлы и ключ реестра без записи.

## Если не подключается

- **`CONNECT_EXTENSION`** — выполните `./setup.sh --check` (macOS) или `.\setup.cmd --check` (Windows) для нужной пары. В расширении нажмите **Открыть рынок** и включите переключатель **MCP** на открывшейся вкладке `www.pathofexile.com` (иконка расширения станет золотой). После обновления расширения перезагрузите его на странице расширений и включите переключатель заново. На Windows убедитесь, что OpenCode запущен нативно в Windows, а не внутри WSL.
- **`BUSY`** — завершите предыдущий запрос или выключите переключатель MCP в другом браузере. Все клиенты одного пользователя обращаются к одному локальному каналу (`~/.poe2-trade-mcp/chrome.sock` на macOS, Named Pipe `\\.\pipe\poe2-trade-mcp-…` на Windows).
- **`CHALLENGE`, `LOGIN_REQUIRED`** — пройдите проверку и вход вручную на вкладке рынка. Не передавайте cookies агенту.
- **`RATE_LIMITED`** — дождитесь окончания паузы. **`EXPIRED`** — повторите поиск и выберите лот заново.
- **`MANUAL`** — сверьте предмет и продавца на сайте. При **`UNKNOWN`** проверьте игру без повторной отправки.
