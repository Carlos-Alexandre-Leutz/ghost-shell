@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText('%~f0',[Text.Encoding]::UTF8); $i=$t.IndexOf('#'+'<PS>'); & ([scriptblock]::Create($t.Substring($i+6)))"
echo.
pause
exit /b
#<PS>
# Ghost Shell - instalador e atualizador (Windows, PowerShell 5.1+)
# Rodar de novo atualiza o programa e PRESERVA seus modulos e dados.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}

$Repo        = 'Carlos-Alexandre-Leutz/ghost-shell'
$Ramo        = 'main'
$PagesOrigem = 'https://carlos-alexandre-leutz.github.io'
$Porta       = 47831
$PythonUrl   = 'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe'

$Base  = Join-Path $env:LOCALAPPDATA 'GhostShell'
$App   = Join-Path $Base 'app'
$Ext   = Join-Path $Base 'extensao'
$Venv  = Join-Path $App 'venv'
$Atualizando = Test-Path (Join-Path $App 'ghost_shell')

function Passo($t) { Write-Host ''; Write-Host ">> $t" -ForegroundColor Cyan }
function Ok($t)    { Write-Host "   $t" -ForegroundColor Green }

function Achar-Python {
    $candidatos = @()
    foreach ($nome in @('py', 'python', 'python3')) {
        $cmd = Get-Command $nome -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source -notlike '*\WindowsApps\*') { $candidatos += $cmd.Source }
    }
    $candidatos += Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Programs\Python') -Filter python.exe -Recurse -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
    foreach ($c in $candidatos) {
        try {
            if ((Split-Path $c -Leaf) -eq 'py.exe') { $v = & $c -3 -c "import sys;print('%d.%d'%sys.version_info[:2])" 2>$null }
            else { $v = & $c -c "import sys;print('%d.%d'%sys.version_info[:2])" 2>$null }
            if ($v -match '^3\.(\d+)$' -and [int]$Matches[1] -ge 10) {
                if ((Split-Path $c -Leaf) -eq 'py.exe') { return (& $c -3 -c 'import sys;print(sys.executable)').Trim() }
                return $c
            }
        } catch {}
    }
    return $null
}

try {
    Write-Host ''
    Write-Host '  GHOST SHELL' -ForegroundColor Cyan
    if ($Atualizando) { Write-Host '  Atualizando (seus modulos e dados serao preservados)' } else { Write-Host '  Instalando' }

    # 1. Python
    Passo 'Verificando o Python'
    $py = Achar-Python
    if (-not $py) {
        Write-Host '   Python 3.10+ nao encontrado. Instalando (so para o seu usuario)...'
        $instalou = $false
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            try {
                & winget install --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements | Out-Null
                $instalou = $true
            } catch {}
        }
        $py = Achar-Python
        if (-not $py) {
            $exe = Join-Path $env:TEMP 'python-instalador.exe'
            Invoke-WebRequest -Uri $PythonUrl -OutFile $exe -UseBasicParsing
            $p = Start-Process -FilePath $exe -ArgumentList '/quiet', 'InstallAllUsers=0', 'PrependPath=0', 'Include_launcher=0', 'Include_test=0' -Wait -PassThru
            Remove-Item $exe -ErrorAction SilentlyContinue
            $py = Achar-Python
        }
        if (-not $py) { throw 'Nao consegui instalar o Python automaticamente. Instale em https://www.python.org/downloads/ e rode este instalador de novo.' }
    }
    Ok "Python: $py"

    # 2. Parar o servidor se estiver rodando
    Passo 'Preparando'
    Stop-ScheduledTask -TaskName 'GhostShell' -ErrorAction SilentlyContinue
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -like "$Venv*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
    New-Item -ItemType Directory -Force -Path $Base, (Join-Path $Base 'modulos'), (Join-Path $Base 'dados') | Out-Null

    # 3. Baixar o programa
    Passo 'Baixando a versao mais recente'
    $zip = Join-Path $env:TEMP 'ghost-shell.zip'
    $tmp = Join-Path $env:TEMP 'ghost-shell-extraido'
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Invoke-WebRequest -Uri "https://github.com/$Repo/archive/refs/heads/$Ramo.zip" -OutFile $zip -UseBasicParsing
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $raiz = Get-ChildItem $tmp -Directory | Select-Object -First 1
    if (-not (Test-Path (Join-Path $raiz.FullName 'servidor\ghost_shell'))) { throw 'O pacote baixado esta incompleto.' }

    # Troca somente o codigo. modulos/, dados/ e config.json nao sao tocados.
    New-Item -ItemType Directory -Force -Path $App | Out-Null
    $destCodigo = Join-Path $App 'ghost_shell'
    if (Test-Path $destCodigo) { Remove-Item $destCodigo -Recurse -Force }
    Copy-Item (Join-Path $raiz.FullName 'servidor\ghost_shell') $destCodigo -Recurse
    Copy-Item (Join-Path $raiz.FullName 'servidor\requirements.txt') (Join-Path $App 'requirements.txt') -Force
    if (Test-Path $Ext) { Remove-Item $Ext -Recurse -Force }
    Copy-Item (Join-Path $raiz.FullName 'extensao') $Ext -Recurse
    Copy-Item (Join-Path $raiz.FullName 'instalador\instalar.ps1') (Join-Path $Base 'instalar.ps1') -Force
    Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Ok 'Arquivos copiados'

    # 4. Ambiente Python isolado
    Passo 'Instalando dependencias'
    if (-not (Test-Path (Join-Path $Venv 'Scripts\python.exe'))) { & $py -m venv $Venv; if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar o ambiente Python.' } }
    $vpy  = Join-Path $Venv 'Scripts\python.exe'
    $vpyw = Join-Path $Venv 'Scripts\pythonw.exe'
    & $vpy -m pip install --disable-pip-version-check --quiet -r (Join-Path $App 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar as dependencias (verifique a internet).' }
    Ok 'Dependencias prontas'

    # 5. Configuracao e codigo de pareamento
    $env:PYTHONPATH = $App
    $env:GHOSTSHELL_HOME = $Base
    & $vpy -m ghost_shell --pages-origem $PagesOrigem | Out-Null
    $codigo = (& $vpy -m ghost_shell --codigo).Trim()

    # 6. Iniciar com o Windows
    Passo 'Configurando para iniciar com o Windows'
    $registrou = $false
    try {
        $acao = New-ScheduledTaskAction -Execute $vpyw -Argument '-m ghost_shell' -WorkingDirectory $App
        $gatilho = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
        $conf = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
        Register-ScheduledTask -TaskName 'GhostShell' -Action $acao -Trigger $gatilho -Settings $conf -Description 'Servidor local do Ghost Shell' -Force | Out-Null
        $registrou = $true
    } catch {}
    if (-not $registrou) {
        $cmdRun = "`"$vpyw`" -m ghost_shell"
        Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'GhostShell' -Value "cmd /c `"cd /d $App && $cmdRun`""
        Ok 'Registrado na inicializacao do Windows (modo alternativo)'
    } else { Ok 'Tarefa agendada criada' }

    # Atalhos auxiliares
    Set-Content -Path (Join-Path $Base 'GhostShell-Codigo.cmd') -Encoding ASCII -Value "@echo off`r`nset PYTHONPATH=%~dp0app`r`nset GHOSTSHELL_HOME=%~dp0`r`n`"%~dp0app\venv\Scripts\python.exe`" -m ghost_shell --codigo`r`npause"
    Set-Content -Path (Join-Path $Base 'Atualizar-GhostShell.cmd') -Encoding ASCII -Value "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0instalar.ps1`"`r`npause"
    Set-Content -Path (Join-Path $Base 'Painel.url') -Encoding ASCII -Value "[InternetShortcut]`r`nURL=http://127.0.0.1:$Porta/"
    try {
        $menu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Ghost Shell'
        New-Item -ItemType Directory -Force -Path $menu | Out-Null
        Copy-Item (Join-Path $Base 'Painel.url') (Join-Path $menu 'Ghost Shell.url') -Force
        $sh = New-Object -ComObject WScript.Shell
        foreach ($par in @(@('Atualizar Ghost Shell', 'Atualizar-GhostShell.cmd'), @('Codigo do Ghost Shell', 'GhostShell-Codigo.cmd'))) {
            $l = $sh.CreateShortcut((Join-Path $menu ($par[0] + '.lnk')))
            $l.TargetPath = Join-Path $Base $par[1]
            $l.WorkingDirectory = $Base
            $l.Save()
        }
    } catch {}

    # 7. Iniciar agora e conferir
    Passo 'Iniciando o servidor'
    if ($registrou) { Start-ScheduledTask -TaskName 'GhostShell' }
    else { Start-Process -FilePath $vpyw -ArgumentList '-m', 'ghost_shell' -WorkingDirectory $App -WindowStyle Hidden }
    $no_ar = $false
    for ($i = 0; $i -lt 25; $i++) {
        try { $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Porta/api/ping" -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $no_ar = $true; break } } catch {}
        Start-Sleep -Seconds 1
    }
    if (-not $no_ar) { throw "O servidor nao respondeu em 127.0.0.1:$Porta. Veja $Base\dados\ghost.log" }
    Ok 'Servidor no ar'

    # 8. Final
    try { Set-Clipboard -Value $codigo } catch {}
    Write-Host ''
    Write-Host '  ============================================' -ForegroundColor Green
    if ($Atualizando) { Write-Host '  Atualizado! Modulos e dados preservados.' -ForegroundColor Green }
    else { Write-Host '  Instalado!' -ForegroundColor Green }
    Write-Host "  Seu codigo de pareamento:  $codigo" -ForegroundColor Yellow
    Write-Host '  (ja foi copiado para a area de transferencia)'
    Write-Host '  ============================================' -ForegroundColor Green
    if (-not $Atualizando) {
        Write-Host ''
        Write-Host '  Proximos passos:'
        Write-Host '   1. Instale a extensao: vou abrir a pasta "extensao".'
        Write-Host '      No Chrome/Edge: abra chrome://extensions, ligue o Modo do desenvolvedor,'
        Write-Host '      clique em "Carregar sem compactacao" e escolha essa pasta.'
        Write-Host '   2. Clique no icone da extensao e digite o codigo acima.'
        Write-Host '   3. Entre no WhatsApp Web (vou abri-lo) e va para a pagina de Chat do site.'
        Start-Process explorer.exe -ArgumentList $Ext
        Start-Process 'https://web.whatsapp.com/'
    }
    Start-Process "http://127.0.0.1:$Porta/#c=$codigo"
}
catch {
    Write-Host ''
    Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Nada foi apagado. Corrija o problema e rode o instalador de novo.'
}
