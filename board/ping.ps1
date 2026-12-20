# board/ping.ps1 -- lab check of the UART link without the dashboard (Windows PowerShell 5.1, no extra modules).
# Sends the ping A5 00 00 at 115200 8N1 and checks the reply 5A 00 42 45 01 88.
# With -Demo it also sends the 4 demo runs (0xA3C5, burst at bit 12: none, 4, 8, 12 bits) and compares each reply byte
# with the reply recorded in Vivado xsim (board/uart_frames.txt). Those expected bytes are SIMULATION; only the bytes
# printed as "board reply" come from the board.
# Usage (from the project root):
#   powershell -ExecutionPolicy Bypass -File board\ping.ps1                 (lists the COM ports)
#   powershell -ExecutionPolicy Bypass -File board\ping.ps1 -Port COM5
#   powershell -ExecutionPolicy Bypass -File board\ping.ps1 -Port COM5 -Demo
# Exit code: 0 = every reply as expected, 1 = a reply was missing or wrong, 2 = no port given / port cannot be opened.
param(
    [string]$Port = "",
    [switch]$Demo,
    [int]$TimeoutMs = 500
)

function Format-Hex([byte[]]$b) { ($b | ForEach-Object { $_.ToString("x2") }) -join " " }

if ($Port -eq "") {
    Write-Output "No -Port given. COM ports on this PC:"
    $names = [System.IO.Ports.SerialPort]::GetPortNames()
    if ($names.Count -eq 0) { Write-Output "  (none: is the board plugged in and switched on?)" }
    Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match "\(COM\d+\)" } |
        ForEach-Object { Write-Output ("  " + $_.Name) }
    Write-Output "Run again with -Port COMn (the 'USB Serial Port (COMn)' of the board)."
    exit 2
}

$sp = New-Object System.IO.Ports.SerialPort $Port, 115200, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)
$sp.ReadTimeout = $TimeoutMs
$sp.Handshake = [System.IO.Ports.Handshake]::None
try { $sp.Open() } catch { Write-Output "CANNOT OPEN ${Port}: $($_.Exception.Message)"; exit 2 }

# send a frame, read n reply bytes (or until the timeout)
function Send-Frame([byte[]]$frame, [int]$n) {
    $sp.DiscardInBuffer()
    $sp.Write($frame, 0, $frame.Length)
    $got = New-Object System.Collections.Generic.List[byte]
    $deadline = [DateTime]::Now.AddMilliseconds($TimeoutMs)
    while ($got.Count -lt $n -and [DateTime]::Now -lt $deadline) {
        if ($sp.BytesToRead -gt 0) { $got.Add([byte]$sp.ReadByte()) } else { Start-Sleep -Milliseconds 2 }
    }
    return ,$got.ToArray()
}

function Test-Reply([string]$name, [byte[]]$frame, [byte[]]$expected, [string]$expSource) {
    $got = Send-Frame $frame $expected.Length
    $ok = ($got.Length -eq $expected.Length)
    for ($i = 0; $ok -and $i -lt $got.Length; $i++) { if ($got[$i] -ne $expected[$i]) { $ok = $false } }
    Write-Output ""
    Write-Output "$name"
    Write-Output ("  sent         : " + (Format-Hex $frame))
    Write-Output ("  board reply  : " + $(if ($got.Length) { Format-Hex $got } else { "(nothing within $TimeoutMs ms)" }))
    Write-Output ("  expected     : " + (Format-Hex $expected) + "  ($expSource)")
    if ($got.Length -ge 6) {
        $sum = 0; for ($i = 1; $i -lt $got.Length - 1; $i++) { $sum = ($sum + $got[$i]) % 256 }
        Write-Output ("  reply checksum " + $(if ($sum -eq $got[$got.Length - 1]) { "ok" } else { "WRONG (computed {0:x2})" -f $sum }))
    }
    Write-Output ("  " + $(if ($ok) { "MATCH" } else { "MISMATCH" }))
    return $ok
}

$allOk = Test-Reply "Ping" ([byte[]](0xA5, 0x00, 0x00)) ([byte[]](0x5A, 0x00, 0x42, 0x45, 0x01, 0x88)) "protocol: 'B' 'E' version 01"

if ($Demo) {
    $frames = Join-Path $PSScriptRoot "uart_frames.txt"
    foreach ($len in 0, 4, 8, 12) {
        $line = Get-Content $frames | Where-Object { $_ -like "2-demo-$len | cmd=01 *" } | Select-Object -First 1
        if (-not $line) { Write-Output "2-demo-$len not found in uart_frames.txt"; $allOk = $false; continue }
        $parts = $line -split " \| "
        $tx  = [byte[]](($parts[2] -replace "^TX ", "") -split " " | ForEach-Object { [Convert]::ToByte($_, 16) })
        $exp = [byte[]](($parts[4] -replace "^EXP ", "") -split " " | ForEach-Object { [Convert]::ToByte($_, 16) })
        $r = Test-Reply "Demo, $len-bit burst at bit 12 ($($parts[1]))" $tx $exp "Vivado xsim, board/uart_frames.txt"
        $allOk = $allOk -and $r
    }
}
$sp.Close()
Write-Output ""
if ($allOk) { Write-Output "ALL REPLIES MATCH"; exit 0 } else { Write-Output "SOME REPLIES MISSING OR WRONG"; exit 1 }
