<?php

/**
 * PHP built-in server router with byte-range support.
 *
 * `php -S` serves existing files as a whole and ignores Range. Feed video
 * prefetch and ExoPlayer then pull multi-dozen-MB MP4s in one response, and
 * React Native's networking layer can OOM while base64-encoding that body.
 */
$publicPath = realpath(__DIR__.'/public') ?: (__DIR__.'/public');
$storagePublicPath = realpath(__DIR__.'/storage/app/public') ?: (__DIR__.'/storage/app/public');

$uri = urldecode(
    parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?? '/'
);

$serveFile = static function (string $file): void {
    $size = filesize($file);
    if ($size === false) {
        http_response_code(404);
        return;
    }

    $mime = mime_content_type($file) ?: 'application/octet-stream';
    $start = 0;
    $end = $size > 0 ? $size - 1 : 0;
    $status = 200;

    $rangeHeader = $_SERVER['HTTP_RANGE'] ?? '';
    if ($rangeHeader !== '' && preg_match('/bytes=(\d*)-(\d*)/', $rangeHeader, $matches)) {
        if ($matches[1] === '' && $matches[2] !== '') {
            $suffix = (int) $matches[2];
            $start = max(0, $size - $suffix);
            $end = $size - 1;
        } else {
            $start = $matches[1] === '' ? 0 : (int) $matches[1];
            $end = $matches[2] === '' ? $size - 1 : (int) $matches[2];
        }
        if ($start > $end || $start >= $size) {
            http_response_code(416);
            header("Content-Range: bytes */{$size}");
            return;
        }
        $end = min($end, $size - 1);
        $status = 206;
    }

    $length = $size > 0 ? ($end - $start + 1) : 0;
    http_response_code($status);
    header('Content-Type: '.$mime);
    header('Accept-Ranges: bytes');
    header('Content-Length: '.$length);
    header('Cache-Control: public, max-age=3600');
    if ($status === 206) {
        header("Content-Range: bytes {$start}-{$end}/{$size}");
    }

    if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'HEAD' || $length === 0) {
        return;
    }

    $handle = fopen($file, 'rb');
    if ($handle === false) {
        http_response_code(404);
        return;
    }
    if ($start > 0) {
        fseek($handle, $start);
    }
    $remaining = $length;
    while ($remaining > 0 && !feof($handle)) {
        $chunk = fread($handle, min(8192, $remaining));
        if ($chunk === false) {
            break;
        }
        echo $chunk;
        $remaining -= strlen($chunk);
    }
    fclose($handle);
};

if ($uri !== '/') {
    $candidate = $publicPath.$uri;
    $real = realpath($candidate);
    $allowed = false;
    if (is_string($real) && is_file($real)) {
        $allowed =
            str_starts_with($real, $publicPath.DIRECTORY_SEPARATOR) ||
            str_starts_with($real, $storagePublicPath.DIRECTORY_SEPARATOR);
    }
    if ($allowed) {
        $serveFile($real);
        return true;
    }
}

$formattedDateTime = date('D M j H:i:s Y');
$requestMethod = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$remoteAddress = ($_SERVER['REMOTE_ADDR'] ?? '-').':'.($_SERVER['REMOTE_PORT'] ?? '-');
file_put_contents('php://stdout', "[$formattedDateTime] $remoteAddress [$requestMethod] URI: $uri\n");

require_once $publicPath.'/index.php';
