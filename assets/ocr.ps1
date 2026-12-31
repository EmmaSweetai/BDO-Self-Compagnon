param([Parameter(Mandatory=$true)][string]$Path, [switch]$Boxes)
# Windows built-in OCR (Windows.Media.Ocr) -> prints a JSON array of text lines (UTF-8).
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]

  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  function Await($op, $type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    $task.Wait(-1) | Out-Null
    return $task.Result
  }

  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) {
    Write-Output '[]'
    exit 0
  }
  $res = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines = @()
  foreach ($l in $res.Lines) {
    $txt = ($l.Words | ForEach-Object { $_.Text }) -join ' '
    if (-not $txt) { continue }
    if ($Boxes) {
      # -Boxes: one object per line with its bounding box (pixels of the OCR'd image), so the
      # storage scanner can pair an item name with the quantity printed in the next column
      $minx = [int](($l.Words | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum)
      $miny = [int](($l.Words | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum)
      $maxx = [int](($l.Words | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum)
      $maxy = [int](($l.Words | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum)
      $lines += [pscustomobject]@{ t = $txt; x = $minx; y = $miny; w = [Math]::Max(1, $maxx - $minx); h = [Math]::Max(1, $maxy - $miny) }
    } else {
      $lines += $txt
    }
  }
  Write-Output (ConvertTo-Json -InputObject @($lines) -Compress)
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  Write-Output '[]'
}
