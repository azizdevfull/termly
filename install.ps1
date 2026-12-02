# Installs (or updates) Termly on Windows.
#
# PowerShell:
#   irm https://raw.githubusercontent.com/azizdevfull/termly/main/install.ps1 | iex
# cmd:
#   powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/azizdevfull/termly/main/install.ps1 | iex"
#
# A specific version:  $env:TERMLY_VERSION = '0.7.0'; irm .../install.ps1 | iex
# Reinstall anyway:    $env:TERMLY_FORCE = '1'; irm .../install.ps1 | iex
# The installer is per-user, so no administrator rights are needed.
# macOS: see install.sh.

# A function, so `return` ends the install without closing the window
# when the script runs through `irm | iex`.
function Install-Termly {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $repo = 'https://github.com/azizdevfull/termly'

    function Fail([string]$message) {
        Write-Host "Termly: $message" -ForegroundColor Red
        throw $message
    }

    if ([Environment]::OSVersion.Platform -ne 'Win32NT') { Fail 'this installer is for Windows. On macOS run: curl -fsSL https://raw.githubusercontent.com/azizdevfull/termly/main/install.sh | sh' }
    if (-not [Environment]::Is64BitOperatingSystem) { Fail 'a 64-bit Windows is required.' }

    # Which version: the one asked for, or the latest release (from the updater manifest).
    $version = $env:TERMLY_VERSION
    if ($version) {
        $version = $version.TrimStart('v')
        if ($version -notmatch '^\d+\.\d+\.\d+$') { Fail "'$version' is not a version like 0.7.0." }
        $url = "$repo/releases/download/v$version/Termly_${version}_x64-setup.exe"
    } else {
        Write-Host 'Looking for the latest version...'
        try {
            $manifest = Invoke-RestMethod -UseBasicParsing -Uri "$repo/releases/latest/download/latest.json"
        } catch {
            Fail "could not reach GitHub ($($_.Exception.Message))."
        }
        $version = $manifest.version
        $url = $manifest.platforms.'windows-x86_64'.url
        if (-not $version -or -not $url) { Fail 'the release manifest has no Windows installer.' }
    }

    # The version already installed, from the installer's uninstall entry.
    $installed = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -eq 'Termly' } |
        Select-Object -ExpandProperty DisplayVersion -First 1 -ErrorAction SilentlyContinue
    if ($installed -and $installed -eq $version -and $env:TERMLY_FORCE -ne '1') {
        Write-Host "Termly $version is already installed. Nothing to do." -ForegroundColor Green
        Write-Host "(To reinstall it: `$env:TERMLY_FORCE = '1' and run the command again.)"
        return
    }
    if ($installed) { Write-Host "Installed: $installed. Installing: $version." }

    # The installer cannot replace the program while it is running.
    if (Get-Process -Name 'Termly', 'termly-app' -ErrorAction SilentlyContinue) {
        Fail 'Termly is running. Close it (and its tray icon, if any) and run this command again.'
    }

    $setup = Join-Path $env:TEMP "Termly_${version}_x64-setup.exe"
    Remove-Item $setup -Force -ErrorAction SilentlyContinue
    Write-Host "Downloading Termly $version..."
    # Windows PowerShell's Invoke-WebRequest can stall on GitHub's download
    # redirects. curl.exe ships with Windows 10 1803+ and shows progress;
    # WebClient is the fallback for older systems.
    $curl = Get-Command curl.exe -CommandType Application -ErrorAction SilentlyContinue
    if ($curl) {
        & $curl.Source -fL --progress-bar --connect-timeout 20 --retry 3 -o $setup $url
        if ($LASTEXITCODE -ne 0) { Fail "download failed (curl exit code $LASTEXITCODE)." }
    } else {
        try {
            (New-Object Net.WebClient).DownloadFile($url, $setup)
        } catch {
            Fail "download failed ($($_.Exception.Message))."
        }
    }

    try {
        # A truncated download or an HTML error page is not a Windows program.
        $head = [byte[]]::new(2)
        $stream = [IO.File]::OpenRead($setup)
        try { [void]$stream.Read($head, 0, 2) } finally { $stream.Dispose() }
        if ((Get-Item $setup).Length -lt 1MB -or $head[0] -ne 0x4D -or $head[1] -ne 0x5A) {
            Fail 'the downloaded file is not a valid installer. Try again later.'
        }

        Write-Host 'Installing...'
        $p = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
        if ($p.ExitCode -ne 0) { Fail "the installer stopped with code $($p.ExitCode)." }
    } finally {
        Remove-Item $setup -Force -ErrorAction SilentlyContinue
    }

    $exe = 'Termly.exe', 'termly-app.exe' |
        ForEach-Object { Join-Path $env:LOCALAPPDATA "Termly\$_" } |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    Write-Host "Termly $version is installed." -ForegroundColor Green
    if ($exe) {
        Write-Host "Open it from the Start menu, or run: & '$exe'"
    } else {
        Write-Host 'Open it from the Start menu.'
    }
    Write-Host 'Later versions install themselves from inside the app.'
}

Install-Termly
