$ErrorActionPreference = 'Stop'
$taskName = 'WechatArticleMonitor'
$scriptPath = Join-Path $PSScriptRoot 'monitor.mjs'
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$config = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'sources.json') | ConvertFrom-Json
$hours = [Math]::Max(1, [int]$config.poll_interval_hours)
$action = New-ScheduledTaskAction -Execute $nodePath -Argument ('"{0}" check' -f $scriptPath) -WorkingDirectory $PSScriptRoot
$now = Get-Date
$firstRun = $now.Date.AddMinutes(50)
while ($firstRun -le $now) { $firstRun = $firstRun.AddHours($hours) }
$trigger = New-ScheduledTaskTrigger -Once -At $firstRun -RepetitionInterval (New-TimeSpan -Hours $hours)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 90)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Monitor WeChat official account articles and save selected notes to Obsidian.' -Force | Out-Null
 $bridgeTaskName = 'AiparkMonitorBridge'
$bridgePath = Join-Path $PSScriptRoot 'dashboard-bridge.mjs'
$bridgeAction = New-ScheduledTaskAction -Execute $nodePath -Argument ('"{0}"' -f $bridgePath) -WorkingDirectory $PSScriptRoot
$bridgeTrigger = New-ScheduledTaskTrigger -AtLogOn
$bridgeSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $bridgeTaskName -Action $bridgeAction -Trigger $bridgeTrigger -Settings $bridgeSettings -Description 'Start the local AIPARK data bridge after sign-in.' -Force | Out-Null
Write-Host "Wechat article monitor installed. Interval: every $hours hour(s), starting at $($firstRun.ToString('HH:mm'))." -ForegroundColor Green
Write-Host "Task name: $taskName"
Write-Host "Bridge task: $bridgeTaskName (starts at sign-in)"
