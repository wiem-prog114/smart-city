@echo off
rem Lance l'ETL depuis etl\, avec le Python du venv s'il existe.
rem Usage : lancer_etl.cmd charger   |   lancer_etl.cmd rapport
cd /d "%~dp0.."
if exist ".venv\Scripts\python.exe" (set "PY=.venv\Scripts\python.exe") else (set "PY=python")
"%PY%" -m smartcity_etl %*
exit /b %ERRORLEVEL%
