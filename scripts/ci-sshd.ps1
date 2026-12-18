# Prepares OpenSSH Server and two accounts on a THROW-AWAY Windows CI machine for scripts/validate-ssh.mjs.
$ErrorActionPreference = 'Stop'
if ($env:CI -ne 'true') { throw 'only for a throw-away CI machine' }
if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
  Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' | Out-Null
}
$pass = 'Ls-' + [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(12)) + 'x9!'
Write-Output "::add-mask::$pass"
New-LocalUser -Name lstest -Password (ConvertTo-SecureString $pass -AsPlainText -Force) | Out-Null
Add-LocalGroupMember -SID 'S-1-5-32-545' -Member lstest -ErrorAction SilentlyContinue
$key = "$env:RUNNER_TEMP\ls_key"
& "$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe" -q -t ed25519 -N '""' -f $key
if (-not (Test-Path $key)) { throw 'no key' }
Start-Service sshd   # the first start creates C:\ProgramData\ssh and the server keys
$conf = "$env:ProgramData\ssh\sshd_config"
(@('PasswordAuthentication yes') + (Get-Content $conf | Where-Object { $_ -notmatch '^\s*AllowGroups' })) | Set-Content $conf -Encoding ascii
$ak = "$env:ProgramData\ssh\administrators_authorized_keys"
Get-Content "$key.pub" | Add-Content $ak -Encoding ascii
icacls $ak /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' | Out-Null
Restart-Service sshd
& "$env:SystemRoot\System32\OpenSSH\ssh.exe" -i $key -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o BatchMode=yes "$env:USERNAME@127.0.0.1" 'ver && ssh -V'
if ($LASTEXITCODE -ne 0) { throw "ssh failed: $LASTEXITCODE" }
"LS_SSH_USER=$env:USERNAME", "LS_SSH_KEY=$key", 'LS_TEST_USER=lstest', "LS_TEST_PASS=$pass" | Add-Content $env:GITHUB_ENV
