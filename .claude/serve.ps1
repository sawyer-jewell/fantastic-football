# Minimal static file server for local play-testing (no Python/Node needed).
param([int]$Port = 8000)
$root = Split-Path -Parent $PSScriptRoot
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Serving $root at http://localhost:$Port/"
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript'; '.css'='text/css'; '.json'='application/json'; '.png'='image/png'; '.jpg'='image/jpeg'; '.svg'='image/svg+xml'; '.mp3'='audio/mpeg'; '.wav'='audio/wav' }
while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
    # Dev only: POST /__snap with a JPEG data URL saves it to .claude/snap.jpg (frames rendered by the
    # game for checking animation when the preview pane isn't drawing)
    if ($ctx.Request.HttpMethod -eq 'POST' -and $path -eq '__snap') {
        $body = (New-Object IO.StreamReader($ctx.Request.InputStream)).ReadToEnd()
        $b64 = $body.Substring($body.IndexOf(',') + 1)
        [IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'snap.jpg'), [Convert]::FromBase64String($b64))
        $ctx.Response.StatusCode = 204; $ctx.Response.Close(); continue
    }
    if ($path -eq '') { $path = 'index.html' }
    $file = Join-Path $root $path
    $full = [IO.Path]::GetFullPath($file)
    if ($full.StartsWith($root) -and (Test-Path $full -PathType Leaf)) {
        $bytes = [IO.File]::ReadAllBytes($full)
        $ext = [IO.Path]::GetExtension($full).ToLower()
        $ctx.Response.ContentType = if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' }
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
        $ctx.Response.StatusCode = 404
    }
    $ctx.Response.Close()
    Write-Host "$($ctx.Response.StatusCode) /$path"
}
