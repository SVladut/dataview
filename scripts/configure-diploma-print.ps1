param(
    [string]$ProfileDirectory = (Join-Path $env:LOCALAPPDATA 'VictoryCup/EdgePrint')
)

$ErrorActionPreference = 'Stop'
$profilePath = [IO.Path]::GetFullPath($ProfileDirectory)
$preferencesPath = Join-Path $profilePath 'Default/Preferences'
if (-not (Test-Path -LiteralPath $preferencesPath)) {
    throw 'Profilul VictoryCup nu exista. Deschide o data scurtatura VictoryCup - Printare, apoi inchide fereastra.'
}

# Never race Edge: it rewrites Preferences on exit. Only inspect the dedicated profile.
$running = Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.IndexOf($profilePath, [StringComparison]::OrdinalIgnoreCase) -ge 0
}
if ($running) {
    throw 'Inchide fereastra VictoryCup - Printare, apoi ruleaza din nou scriptul. Nu este necesar sa inchizi celelalte profile Edge.'
}

function Set-Setting($Object, [string]$Name, $Value) {
    $Object | Add-Member -NotePropertyName $Name -NotePropertyValue $Value -Force
}

$preferences = Get-Content -LiteralPath $preferencesPath -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $preferences.PSObject.Properties['printing']) {
    Set-Setting $preferences 'printing' ([pscustomobject]@{})
}
$printing = $preferences.printing
if (-not $printing.PSObject.Properties['print_preview_sticky_settings']) {
    Set-Setting $printing 'print_preview_sticky_settings' ([pscustomobject]@{})
}
$sticky = $printing.print_preview_sticky_settings
$state = if ($sticky.PSObject.Properties['appState'] -and $sticky.appState) {
    $sticky.appState | ConvertFrom-Json
} else { [pscustomobject]@{ version = 2 } }

Set-Setting $state 'mediaSize' ([pscustomobject]@{
    name = 'ISO_A4'; custom_display_name = 'A4'; width_microns = 210000; height_microns = 297000
})
Set-Setting $state 'isLandscapeEnabled' $true
Set-Setting $state 'duplexType' 'NO_DUPLEX'
Set-Setting $state 'isDuplexEnabled' $false
Set-Setting $state 'isDuplexShortEdge' $false
Set-Setting $state 'marginsType' 1
Set-Setting $state 'isHeaderFooterEnabled' $false
Set-Setting $state 'scaling' '100'
Set-Setting $state 'scalingType' 0
Set-Setting $state 'scalingTypePdf' 0
Set-Setting $state 'pagesPerSheet' 1
Set-Setting $state 'copies' 1

# Keep the last selected printer and remove a conflicting old destination rule.
if ($state.PSObject.Properties['recentDestinations'] -and $state.recentDestinations.Count -gt 0) {
    $destination = $state.recentDestinations[0]
    if ($destination.origin -eq 'local' -and $destination.id) {
        Set-Setting $printing 'default_destination_selection_rules' (@{
            kind = 'local'; namePattern = '^' + [regex]::Escape($destination.id) + '$'
        } | ConvertTo-Json -Compress)
    }
}
Set-Setting $sticky 'appState' ($state | ConvertTo-Json -Depth 100 -Compress)
$backup = $preferencesPath + '.victorycup-' + (Get-Date -Format 'yyyyMMdd-HHmmssfff') + '.bak'
Copy-Item -LiteralPath $preferencesPath -Destination $backup
$temporary = $preferencesPath + '.victorycup.tmp'
[IO.File]::WriteAllText($temporary, ($preferences | ConvertTo-Json -Depth 100 -Compress), (New-Object Text.UTF8Encoding($false)))
Move-Item -LiteralPath $temporary -Destination $preferencesPath -Force
Write-Output 'Configurat: A4 orizontal, o singura fata, 100%, fara margini si antete/subsoluri.'
Write-Output 'Redeschide VictoryCup - Printare. La imprimanta, tava trebuie configurata pentru A4.'
