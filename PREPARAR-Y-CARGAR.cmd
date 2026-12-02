@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0INSTALAR.ps1"
if errorlevel 1 (
  echo.
  echo ERROR: La validacion del paquete fallo. No se abrio Chrome.
  pause
  exit /b 1
)
echo.
echo Paquete integro. No hay puente nativo de transcripcion que instalar.
echo En Chrome, selecciona "Cargar descomprimida" y elige esta carpeta raiz.
start "" "chrome://extensions"
start "" explorer.exe "%~dp0"
pause
