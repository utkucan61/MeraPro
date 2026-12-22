param(
    [string]$Token = "",
    [string]$RepoName = "MeraPro",
    [switch]$Public
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host ""
Write-Host "==============================================" -ForegroundColor Cyan
Write-Host "   MeraPro -> GitHub Bulut Yukleyici (Git Yok)" -ForegroundColor Cyan
Write-Host "==============================================" -ForegroundColor Cyan
Write-Host ""

if ([string]::IsNullOrWhiteSpace($Token)) {
    $sec = Read-Host "GitHub Personal Access Token (repo + workflow izinli) yapistirin" -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
        $Token = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

if ([string]::IsNullOrWhiteSpace($Token)) {
    throw "Token bos birakilamaz."
}

$headers = @{
    Authorization = "Bearer $Token"
    Accept        = "application/vnd.github+json"
    "User-Agent"  = "MeraPro-Uploader"
    "X-GitHub-Api-Version" = "2022-11-28"
}

Write-Host "[1/4] GitHub hesabi dogrulaniyor..." -ForegroundColor Yellow
$user = Invoke-RestMethod -Uri "https://api.github.com/user" -Headers $headers -Method Get
$owner = $user.login
Write-Host "      Giris yapilan hesap: $owner" -ForegroundColor Green

Write-Host "[2/4] '$owner/$RepoName' deposu kontrol ediliyor..." -ForegroundColor Yellow
$repoExists = $false
try {
    $repo = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName" -Headers $headers -Method Get
    $repoExists = $true
    Write-Host "      Mevcut depo bulundu: $($repo.html_url)" -ForegroundColor Green
    if ($repo.private -eq $true) {
        Write-Host ""
        Write-Host "  [NOT] Depo su an GIZLI (Private)." -ForegroundColor Yellow
        Write-Host "  Uygulama ici 'Guncellemeyi Kontrol Et' (2 sn'de canli guncelleme) icin" -ForegroundColor Gray
        Write-Host "  deponun Public olmasi gerekir (depoda hicbir sifren/verin yok)." -ForegroundColor Gray
        $makePub = Read-Host "  Depo simdi otomatik Public yapilsin mi? (E/H)"
        if ($makePub -match "^[EeYy]") {
            $visBody = @{ private = $false } | ConvertTo-Json
            $repo = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName" -Headers $headers -Method Patch -Body $visBody -ContentType "application/json; charset=utf-8"
            Write-Host "      Depo Public yapildi — canli uygulama ici guncellemeler aktif!" -ForegroundColor Green
        }
    }
} catch {
    $isPrivate = -not $Public.IsPresent
    $createBody = @{
        name        = $RepoName
        description = "MeraPro - Turkiye Akilli Balikcilik & Deniz Tahmini (Android APK)"
        private     = $isPrivate
        auto_init   = $true
    } | ConvertTo-Json
    $repo = Invoke-RestMethod -Uri "https://api.github.com/user/repos" -Headers $headers -Method Post -Body $createBody -ContentType "application/json; charset=utf-8"
    Write-Host "      Yeni depo olusturuldu ($(if ($isPrivate) {'Gizli'} else {'Herkese Acik'})): $($repo.html_url)" -ForegroundColor Green
    Start-Sleep -Seconds 2
}

$branch = $repo.default_branch
if ([string]::IsNullOrWhiteSpace($branch)) { $branch = "main" }

Write-Host "[3/4] Proje dosyalari GitHub bulutuna yukleniyor (tek commit)..." -ForegroundColor Yellow
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

# Ensure initial commit exists on default branch
$ref = $null
try {
    $ref = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/git/ref/heads/$branch" -Headers $headers -Method Get
} catch {
    # Empty repo with no initial commit: bootstrap README via Contents API
    $initContent = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("# MeraPro`n"))
    $initBody = @{ message = "Initial commit"; content = $initContent; branch = $branch } | ConvertTo-Json
    Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/contents/README.md" -Headers $headers -Method Put -Body $initBody -ContentType "application/json; charset=utf-8" | Out-Null
    Start-Sleep -Seconds 1
    $ref = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/git/ref/heads/$branch" -Headers $headers -Method Get
}

$headSha = $ref.object.sha
$headCommit = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/git/commits/$headSha" -Headers $headers -Method Get
$baseTreeSha = $headCommit.tree.sha

# Collect all project source files (including dotfiles like .github/workflows & .gitignore)
$excludeRegex = '\\(node_modules|dist|android|\.git|\.keystore)\\'
$files = Get-ChildItem -Path $projectRoot -Recurse -File -Force | Where-Object {
    $_.FullName -notmatch $excludeRegex
}

$treeItems = @()
$idx = 0
$total = $files.Count
foreach ($f in $files) {
    $idx++
    $relPath = $f.FullName.Substring($projectRoot.Length + 1).Replace('\', '/')
    Write-Host ("      [{0}/{1}] {2}" -f $idx, $total, $relPath) -ForegroundColor DarkGray
    $bytes = [IO.File]::ReadAllBytes($f.FullName)
    $b64 = [Convert]::ToBase64String($bytes)
    $blobBody = @{
        content  = $b64
        encoding = "base64"
    } | ConvertTo-Json
    $blob = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/git/blobs" -Headers $headers -Method Post -Body $blobBody -ContentType "application/json; charset=utf-8"
    $treeItems += @{
        path = $relPath
        mode = "100644"
        type = "blob"
        sha  = $blob.sha
    }
}

Write-Host "[4/4] Commit olusturuluyor ve APK derlemesi tetikleniyor..." -ForegroundColor Yellow
$treeBody = @{
    base_tree = $baseTreeSha
    tree      = $treeItems
} | ConvertTo-Json -Depth 5
$newTree = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/git/trees" -Headers $headers -Method Post -Body $treeBody -ContentType "application/json; charset=utf-8"

$commitBody = @{
    message = "MeraPro v4.4 Final - Uygulama ici 2 sn canli OTA guncelleme (Guncellemeyi Kontrol Et), 60fps akicilik & derinlik gercekciligi"
    tree    = $newTree.sha
    parents = @($headSha)
} | ConvertTo-Json
$newCommit = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/git/commits" -Headers $headers -Method Post -Body $commitBody -ContentType "application/json; charset=utf-8"

$patchBody = @{
    sha   = $newCommit.sha
    force = $false
} | ConvertTo-Json
Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$RepoName/git/refs/heads/$branch" -Headers $headers -Method Patch -Body $patchBody -ContentType "application/json; charset=utf-8" | Out-Null

Write-Host ""
Write-Host "==============================================" -ForegroundColor Green
Write-Host "  BASARILI! MeraPro GitHub'a yuklendi!" -ForegroundColor Green
Write-Host "==============================================" -ForegroundColor Green
Write-Host ""
Write-Host "GitHub Actions su an bulutta Android APK'yi derliyor (~3-4 dakika surer)." -ForegroundColor White
Write-Host ""
Write-Host "Derleme Durumu : https://github.com/$owner/$RepoName/actions" -ForegroundColor Cyan
Write-Host "APK Indirme    : https://github.com/$owner/$RepoName/releases/latest" -ForegroundColor Yellow
Write-Host ""
Write-Host "Not: Derleme bitince Releases sayfasindan 'MeraPro-latest.apk' dosyasini indirip" -ForegroundColor Gray
Write-Host "hem kendi telefonuna hem arkadasina WhatsApp'tan atip kurabilirsin." -ForegroundColor Gray
Write-Host ""
