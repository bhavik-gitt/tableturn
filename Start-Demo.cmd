@echo off
cd /d "%~dp0"
echo Open Docker Desktop first. Leave this window open while using the demo.
call npm.cmd exec --yes --package=node@22 --package=npm@10 -- npm run demo
pause
