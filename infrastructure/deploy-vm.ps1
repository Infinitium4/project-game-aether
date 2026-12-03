# Déploie AETHER sur la VM (Debian/Ubuntu avec Docker, git et git-lfs) depuis GitHub.
#   powershell -File infrastructure\deploy-vm.ps1 -Target debian@1.2.3.4
#   powershell -File infrastructure\deploy-vm.ps1 -Target debian@1.2.3.4 -Domain aether.exemple.fr
# La VM clone (ou met à jour) le dépôt, récupère les modèles 3D (Git LFS), puis construit et lance
# les conteneurs. La première fois, un mot de passe de base aléatoire est créé dans ~/aether/.env.
param(
  [Parameter(Mandatory = $true)][string]$Target,
  [string]$Domain = "",
  [string]$Branch = "fusion/proto-codex",
  [string]$Repo = "https://github.com/Infinitium4/project-game-aether.git",
  [string]$RemoteDir = "aether"
)
$ErrorActionPreference = "Stop"
$site = if ($Domain) { $Domain } else { ":80" }
$remote = @"
set -e
if [ ! -d $RemoteDir/.git ]; then git clone --branch $Branch $Repo $RemoteDir; fi
cd $RemoteDir
git fetch origin $Branch
git checkout $Branch
git reset --hard origin/$Branch
git lfs install --local
git lfs pull
if [ ! -f .env ]; then
  echo "POSTGRES_PASSWORD=`$(head -c 32 /dev/urandom | base64 | tr -dc A-Za-z0-9)" > .env
fi
grep -v '^SITE_ADDRESS=' .env > .env.tmp || true
echo "SITE_ADDRESS=$site" >> .env.tmp && mv .env.tmp .env && chmod 600 .env
docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
curl -fsS http://localhost:5080/api/ready
"@
$remote = $remote -replace "`r", ""
Write-Host "Déploiement de $Branch sur $Target (quelques minutes la première fois)..."
ssh $Target $remote
if ($LASTEXITCODE -ne 0) { throw "Le déploiement a échoué (voir les messages ci-dessus)." }
$hostName = ($Target -split "@")[-1]
if ($Domain) { Write-Host "En ligne : https://$Domain" } else { Write-Host "En ligne : http://$hostName" }
