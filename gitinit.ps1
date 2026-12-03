# Optional helper: initialise a local git repository with the settings
# suggested by GitHub's "create repository" screen.
#   - .gitignore: present (see .gitignore)
#   - License: MIT (see LICENSE)
#   - hash algorithm: sha256 (see .gitattributes, GIT_DEFAULT_HASH)
# Windows PowerShell 5.1 does not support GIT_DEFAULT_HASH, so the helper also
# runs "git init" and then "git clean" style checks.

$root = $PSScriptRoot
Set-Location $root

git init --object-format=sha256 2>&1 | Out-String
git config user.name "AstrBot WebChat" | Out-Null
git config user.email "webchat@example.com" | Out-Null
git add -A
git commit -m "Initial commit" 2>&1 | Out-String
git log --oneline -1 2>&1 | Out-String
Write-Host "Done. Add a remote and push:"
Write-Host "  git remote add origin https://github.com/<you>/astrbot-webchat.git"
Write-Host "  git branch -M main"
Write-Host "  git push -u origin main"
