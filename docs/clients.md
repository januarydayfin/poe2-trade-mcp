# Подключение MCP-клиента

Сначала выполните [настройку расширения и Native Messaging](../README.md#установка-на-macos). Во всех клиентах используется один и тот же локальный сервер `stdio`. Выбор Chrome, Brave или Chromium не меняет конфигурацию клиента.

Из корня проекта получите **два абсолютных пути**:

```sh
command -v node
pwd -P
```

В примерах замените `/ABS/NODE` на первый путь, `/ABS/PROJECT` — на второй. Проверьте наличие `dist/main.js` после `npm run build`. Файл `dist/native.js` запускает браузер, указывать его как MCP-сервер нельзя. Не заменяйте существующие настройки целиком: добавляйте только `poe2-trade` в соответствующий раздел.

## OpenCode v2

В корне проекта создайте или дополните `opencode.json`. Для доступа из других проектов используйте пользовательский конфиг только по явному запросу владельца.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "poe2-trade": {
        "type": "local",
        "command": ["/ABS/NODE", "/ABS/PROJECT/dist/main.js"],
        "environment": {"POE2_BROWSER": "extension"}
      }
    }
  }
}
```

Проверьте `/mcps`. Если список не обновился, выполните `/reload`. [Документация](https://opencode.ai/docs/mcp-servers/).

## Claude Code

Выполните команду в корне проекта. Она подставит пути из текущего окружения:

```sh
claude mcp add --transport stdio --scope local poe2-trade -- "$(command -v node)" "$(pwd -P)/dist/main.js"
```

Проверьте `/mcp`. Если сервер уже определён в `.mcp.json`, используйте эту запись без повторного добавления. [Документация](https://code.claude.com/docs/en/mcp).

## Claude Desktop

Откройте **Settings → Developer → Edit Config**. Добавьте сервер в `mcpServers` файла `claude_desktop_config.json` и перезапустите Claude Desktop. [Документация](https://modelcontextprotocol.io/docs/develop/connect-local-servers).

```json
{
  "mcpServers": {
    "poe2-trade": {
      "command": "/ABS/NODE",
      "args": ["/ABS/PROJECT/dist/main.js"]
    }
  }
}
```

## Antigravity

Используйте тот же блок `mcpServers`, что для Claude Desktop. Для проекта — `.agents/mcp_config.json` в доверенной папке. Если версия клиента не поддерживает конфиг проекта, проверьте путь через **MCP → Copy Config File Path**. Выберите локального агента на этом Mac и перезапустите подключение. [Документация](https://antigravity.google/docs/mcp).

## Проверка подключения

Ожидаются девять инструментов: `check_auth`, `get_leagues`, `get_currencies`, `get_filters`, `search_items`, `get_page`, `get_item`, `check_listing`, `teleport`. Если список виден, но `check_auth` не возвращает `SIGNED_IN`, проверьте [связь с браузером](../README.md#диагностика). Для проверки поиска есть [готовый пример](../AGENTS.md#проверка-чтения).
