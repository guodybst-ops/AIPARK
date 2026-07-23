param(
  [Parameter(Mandatory = $true)][string]$Endpoint,
  [Parameter(Mandatory = $true)][ValidateSet('GET', 'POST', 'PUT', 'DELETE')][string]$Method
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$headers = @{
  'Accept' = 'application/json, text/plain, */*'
  'Content-Type' = 'application/json'
  'x-monitor-token' = $env:WAM_DASHBOARD_TOKEN
}

if ($env:WAM_DASHBOARD_ACCESS_TOKEN) {
  $headers['OAI-Sites-Authorization'] = "Bearer $($env:WAM_DASHBOARD_ACCESS_TOKEN)"
}

$parameters = @{
  Uri = "$($env:WAM_DASHBOARD_URL.TrimEnd('/'))$Endpoint"
  Method = $Method
  Headers = $headers
  UseBasicParsing = $true
  UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
  TimeoutSec = 60
}

$body = [Console]::In.ReadToEnd()
if ($body) {
  $parameters.Body = [Text.Encoding]::UTF8.GetBytes($body)
}

try {
  $response = Invoke-WebRequest @parameters
  if ($response.RawContentLength -gt 0) {
    $response.RawContentStream.Position = 0
    $reader = New-Object System.IO.StreamReader($response.RawContentStream, [Text.Encoding]::UTF8, $true)
    $content = $reader.ReadToEnd()
    $reader.Dispose()
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    [Console]::Out.Write($content)
  }
} catch {
  [Console]::Error.Write($_.Exception.Message)
  exit 1
}
