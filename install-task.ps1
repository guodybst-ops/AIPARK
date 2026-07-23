$ErrorActionPreference = 'Stop'
$taskName = 'WechatArticleMonitor'
$scriptPath = Join-Path $PSScriptRoot 'monitor.mjs'
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$config = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'sources.json') | ConvertFrom-Json
$hours = [Math]::Max(1, [int]$config.poll_interval_hours)
$action = New-ScheduledTaskAction -Execute $nodePath -Argument ('"{0}" check' -f $scriptPath) -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Hours $hours)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Monitor WeChat official account articles and save selected notes to Obsidian.' -Force | Out-Null
Write-Host "Wechat article monitor installed. Interval: every $hours hour(s)." -ForegroundColor Green
Write-Host "Task name: $taskName"
