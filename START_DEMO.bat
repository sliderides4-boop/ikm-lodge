@echo off
setlocal
cd /d "%~dp0"
echo IKM Lodge - temporary local demo. Python 3.12+ required.
where py >nul 2>nul
if %errorlevel%==0 (
  set "PYTHON_CMD=py -3"
) else (
  set "PYTHON_CMD=python"
)
if not exist ".venv-local\Scripts\python.exe" (
  %PYTHON_CMD% -m venv .venv-local
  if errorlevel 1 goto fail
)
".venv-local\Scripts\python.exe" -m pip install -r requirements-local.txt
if errorlevel 1 goto fail
".venv-local\Scripts\python.exe" run_demo.py
if errorlevel 1 goto fail
exit /b 0
:fail
echo Setup failed. Install Python 3.12+ and check your internet connection.
pause
exit /b 1
