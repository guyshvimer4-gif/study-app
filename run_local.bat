@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8765

where py >nul 2>nul
if %errorlevel%==0 (
  echo Opening http://localhost:%PORT% ...
  start "" http://localhost:%PORT%
  py -3 -m http.server %PORT%
  goto :end
)

where python >nul 2>nul
if %errorlevel%==0 (
  echo Opening http://localhost:%PORT% ...
  start "" http://localhost:%PORT%
  python -m http.server %PORT%
  goto :end
)

where python3 >nul 2>nul
if %errorlevel%==0 (
  echo Opening http://localhost:%PORT% ...
  start "" http://localhost:%PORT%
  python3 -m http.server %PORT%
  goto :end
)

echo Python 3 was not found on this computer.
echo Please install Python 3 from https://www.python.org/downloads/ and run this file again.
echo (Or open the online version directly: https://guyshvimer4-gif.github.io/study-app/)
pause

:end
