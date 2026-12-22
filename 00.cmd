@echo off
chcp 65001 >nul
node "%~dp0tools\progress\00.js" %*
