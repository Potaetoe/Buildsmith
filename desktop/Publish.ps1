# Only for the owner of the original Buildsmith repository.
# Publish committed main with GitHub CLI, with no force push or staging.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$repo = 'Potaetoe/Buildsmith'
$env:GH_HOST = 'github.com'
$url = "https://github.com/$repo.git"
$origin = git remote get-url --push --all origin
if ($LASTEXITCODE -ne 0 -or @($origin).Count -ne 1 -or $origin -cne $url) { throw "Expected origin $url." }
if ((git branch --show-current) -ne 'main') { throw 'Switch to the reviewed main branch.' }
$status = git status --porcelain
if ($LASTEXITCODE -ne 0 -or $status) { throw 'Review and commit any pending work before publishing.' }
$sha = git rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0) { throw 'The local branch has no commit.' }
$account = gh api --hostname github.com user --jq .login
if ($LASTEXITCODE -ne 0 -or $account -ne 'Potaetoe') {
    throw 'Sign in as Potaetoe with gh auth login in your usual PowerShell window, then try again.'
}
$ErrorActionPreference = 'Continue'
$visibility = gh repo view $repo --json visibility --jq .visibility 2>$null
$missing = $LASTEXITCODE -ne 0
$ErrorActionPreference = 'Stop'
if ($missing) {
    gh repo create $repo --public --description 'Windows companion for Path of Exile 2 builds using Path of Building 2 and Codex'
    if ($LASTEXITCODE -ne 0) { throw 'GitHub could not create the public repository.' }
    $visibility = gh repo view $repo --json visibility --jq .visibility
}
if ($LASTEXITCODE -ne 0 -or $visibility -ne 'PUBLIC') { throw 'Could not verify the public repository. No code was pushed.' }
git -c 'credential.https://github.com.helper=' -c 'credential.https://github.com.helper=!gh auth git-credential' push --set-upstream origin main:main
if ($LASTEXITCODE -ne 0) { throw 'Push failed. Check that your account can publish workflows and the remote has no conflicting edits.' }
$remote = gh api --hostname github.com "repos/$repo/git/ref/heads/main" --jq .object.sha
if ($LASTEXITCODE -ne 0 -or $remote -ne $sha) { throw 'Could not verify main on GitHub.' }
Write-Output "Published $sha to https://github.com/$repo"
Write-Output "Check build and release progress at https://github.com/$repo/actions"
