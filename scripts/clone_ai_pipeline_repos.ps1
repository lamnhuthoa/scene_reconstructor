param(
    [switch]$PullIfExists
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$aiPipelineDir = Join-Path $repoRoot "ai_pipeline"
$colmapDir = Join-Path $aiPipelineDir "colmap"
$grutDir = Join-Path $aiPipelineDir "3dgrut"

function Assert-GitInstalled {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        throw "git was not found on PATH. Install Git first."
    }
}

function Clone-Or-UpdateRepo {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$Url,
        [Parameter(Mandatory = $true)][string]$TargetDir,
        [switch]$Recursive
    )

    if (-not (Test-Path $TargetDir)) {
        Write-Host "Cloning $Name into $TargetDir ..."
        if ($Recursive) {
            git clone --recursive $Url $TargetDir
        } else {
            git clone $Url $TargetDir
        }
        return
    }

    Write-Host "$Name already exists at $TargetDir"
    if ($PullIfExists) {
        Write-Host "Pulling latest changes for $Name ..."
        git -C $TargetDir pull --ff-only
    }
}

Assert-GitInstalled
New-Item -ItemType Directory -Path $aiPipelineDir -Force | Out-Null

Clone-Or-UpdateRepo -Name "COLMAP" -Url "https://github.com/colmap/colmap.git" -TargetDir $colmapDir
Clone-Or-UpdateRepo -Name "3DGRUT" -Url "https://github.com/nv-tlabs/3dgrut.git" -TargetDir $grutDir

Write-Host ""
Write-Host "Done."
Write-Host "COLMAP: $colmapDir"
Write-Host "3DGRUT: $grutDir"
Write-Host ""
Write-Host "Tip: rerun with -PullIfExists to update existing clones."
