@echo off
setlocal
pushd "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Не найден Node.js. Установите Node.js LTS с https://nodejs.org 1>&2
  popd
  exit /b 1
)
node scripts\setup.mjs %*
set "CODE=%ERRORLEVEL%"
popd
exit /b %CODE%
