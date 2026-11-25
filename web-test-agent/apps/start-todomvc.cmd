@echo off
rem Starts the local TodoMVC app (second RQ1 app) on http://127.0.0.1:8282/
cd /d "%~dp0"
node serve-todomvc.js
