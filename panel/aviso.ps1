# Muestra el aviso del día en Windows y lo manda al iPhone (app ntfy, suscrita al tema de ntfy_tema.local.txt).
param([string]$Texto)
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Texto) { $Texto = [IO.File]::ReadAllText((Join-Path $aqui 'aviso_hoy.txt'), [Text.Encoding]::UTF8).Trim() }
$titulo = 'WhatTheChat'

# Windows: notificación del sistema
try {
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
  $x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastImageAndText02)
  [void]$x.GetElementsByTagName('image').Item(0).SetAttribute('src', 'file:///' + (Join-Path $aqui 'icono.png').Replace('\','/'))
  $tx = $x.GetElementsByTagName('text')
  [void]$tx.Item(0).AppendChild($x.CreateTextNode($titulo))
  [void]$tx.Item(1).AppendChild($x.CreateTextNode($Texto))
  $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))
} catch { }

# iPhone: ntfy
$temaF = Join-Path (Split-Path -Parent $aqui) 'ntfy_tema.local.txt'
if (Test-Path $temaF) {
  $tema = (Get-Content $temaF -Raw).Trim()
  # Con el icono de la app adjunto: el iPhone lo enseña como miniatura del aviso.
  $u = "https://ntfy.sh/$tema" + '?title=' + [uri]::EscapeDataString($titulo) + '&message=' + [uri]::EscapeDataString($Texto) + '&filename=whatthechat.png&priority=high'
  # Si falla con el icono, se reintenta y al final se manda solo el texto.
  $ok = $false
  foreach ($i in 1..2) { try { Invoke-RestMethod -Method Put -Uri $u -InFile (Join-Path $aqui 'icono.png') -TimeoutSec 30 | Out-Null; $ok = $true; break } catch { Start-Sleep 5 } }
  if (-not $ok) { try { Invoke-RestMethod -Method Post -Uri "https://ntfy.sh/$tema" -Body ([Text.Encoding]::UTF8.GetBytes($Texto)) -Headers @{ Title = $titulo; Priority = 'high' } -TimeoutSec 20 | Out-Null } catch { } }
}
