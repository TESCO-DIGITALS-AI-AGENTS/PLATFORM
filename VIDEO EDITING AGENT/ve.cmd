@echo off
node "%~dp0..\node_modules\tsx\dist\cli.mjs" "%~dp0agent\cli.ts" %*
