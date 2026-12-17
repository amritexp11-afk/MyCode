@echo off
setlocal EnableDelayedExpansion
cd /d "C:\Users\Gurdeep Singh\Desktop\MyScript2"

:: 1. Require Administrator rights
net session >nul 2>&1
if %errorlevel% neq 0 (
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs -WindowStyle Hidden"
    exit /b
)

:: 2. Stop & disable IIS (W3SVC + WAS) so port 80 isn't hijacked
net stop W3SVC /y >nul 2>&1
net stop WAS /y >nul 2>&1
sc config W3SVC start= disabled >nul 2>&1
sc config WAS start= disabled >nul 2>&1

:: 3. Register mycode.local and www.mycode.local in hosts using attrib -r
set "HOSTS=C:\Windows\System32\drivers\etc\hosts"
attrib -r "%HOSTS%" >nul 2>&1
powershell -NoProfile -Command ^
  "$p = '%HOSTS%';" ^
  "$lines = @([System.IO.File]::ReadAllLines($p) | Where-Object { $_ -notmatch 'mycode\.local|mycode\.mc' });" ^
  "$lines += '127.0.0.2 mycode.local www.mycode.local';" ^
  "[System.IO.File]::WriteAllLines($p, [string[]]$lines, [System.Text.Encoding]::ASCII)"
ipconfig /flushdns >nul

:: 4. Forward 127.0.0.2:80 -> 127.0.0.1:8080
netsh interface portproxy delete v4tov4 listenaddress=127.0.0.2 listenport=80 >nul 2>&1
netsh interface portproxy add v4tov4 listenaddress=127.0.0.2 listenport=80 connectaddress=127.0.0.1 connectport=8080

:: 5. Start Docker container if Docker is ready; otherwise launch Python servers directly
docker info >nul 2>&1
if %errorlevel% equ 0 (
    docker build -t my-site . >nul 2>&1
    docker rm -f my-site-test >nul 2>&1
    docker run -d --restart unless-stopped --name my-site-test -p 8080:80 -p 5000:5000 -p 5001:5001 my-site >nul 2>&1
) else (
    if exist "PlayerPresenceServer.py" (
        powershell -NoProfile -Command "Start-Process -FilePath 'python' -ArgumentList 'PlayerPresenceServer.py --host 0.0.0.0 --port 8080' -WorkingDirectory 'C:\Users\Gurdeep Singh\Desktop\MyScript2' -WindowStyle Hidden"
    )
    if exist "AuthServer.py" (
        powershell -NoProfile -Command "Start-Process -FilePath 'python' -ArgumentList 'AuthServer.py --host 0.0.0.0 --port 8000 --directory \"C:\Users\Gurdeep Singh\Desktop\MyScript2\"' -WorkingDirectory 'C:\Users\Gurdeep Singh\Desktop\MyScript2' -WindowStyle Hidden"
    )
)

:: 6. Detect active 192.168.x.x LAN IPv4 address
set "LAN_192="
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4 Address"') do (
    set "CANDIDATE=%%a"
    set "CANDIDATE=!CANDIDATE: =!"
    if "!CANDIDATE:~0,8!"=="192.168." if not defined LAN_192 (
        set "LAN_192=!CANDIDATE!"
    )
)
if not defined LAN_192 set "LAN_192=192.168.1.185"

set "THINGS=Home.html?checks.games=true&isMobile=false"
set "FALLBACK_192_URL=http://%LAN_192%:8080/%THINGS%"

timeout /t 2 >nul

:: 7. Check https://www.mycode.local; if it fails, open http://192.168.x.x:8080/<things>
powershell -NoProfile -Command ^
  "$ok = $false; try { $r = Invoke-WebRequest -Uri 'https://www.mycode.local/' -TimeoutSec 2 -UseBasicParsing; if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400) { $ok = $true } } catch {}; if ($ok) { exit 0 } else { exit 1 }"

if %errorlevel% equ 0 (
    start "" "https://www.mycode.local/"
) else (
    start "" "%FALLBACK_192_URL%"
)

(
    echo HTTPS Check Target: https://www.mycode.local/
    echo Fallback 192.168 URL: %FALLBACK_192_URL%
) > "LastOfflineUrls.txt"

exit /b 0