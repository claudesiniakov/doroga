<?php

declare(strict_types=1);

/**
 * Configures the published config/admin.php of dskripchenko/laravel-admin
 * during Docker build, preserving all package defaults and failing loudly
 * if an expected key shape changes in a future release.
 */
$path = '/var/www/html/config/admin.php';
$source = file_get_contents($path);
if ($source === false) {
    fwrite(STDERR, "Failed to read {$path}\n");
    exit(1);
}

$replacements = [
    'brand.name' => [
        "/^([ \t]+)'name'\s*=>\s*env\('ADMIN_BRAND_NAME',\s*'Admin'\),/m",
        "$1'name' => env('ADMIN_BRAND_NAME', env('APP_NAME', 'Автогод Админка')),",
    ],
    'brand.mark' => [
        "/^([ \t]+)'mark'\s*=>\s*env\('ADMIN_BRAND_MARK'\),/m",
        "$1'mark' => env('ADMIN_BRAND_MARK', 'АГ'),",
    ],
    'ui.default_locale' => [
        "/^([ \t]+)'default_locale'\s*=>\s*env\('ADMIN_LOCALE'\),/m",
        "$1'default_locale' => env('ADMIN_LOCALE', 'ru'),",
    ],
    'navigation.groups_expanded' => [
        "/^([ \t]+)'groups_expanded'\s*=>\s*false,/m",
        "$1'groups_expanded' => true,",
    ],
    'api_docs.enabled' => [
        "/^([ \t]+)'enabled'\s*=>\s*env\('ADMIN_API_DOCS_ENABLED'\),/m",
        "$1'enabled' => env('ADMIN_API_DOCS_ENABLED', false),",
    ],
    'plugins' => [
        "/^([ \t]+)'plugins'\s*=>\s*\[[^\]]*\],/m",
        "$1'plugins' => [\n$1    \\App\\Admin\\DorogaAdminPlugin::class,\n$1],",
    ],
];

foreach ($replacements as $label => [$pattern, $replacement]) {
    $updated = preg_replace($pattern, $replacement, $source, 1, $count);
    if (! is_string($updated) || $count !== 1) {
        fwrite(STDERR, "Failed to patch config/admin.php key: {$label}\n");
        exit(1);
    }
    $source = $updated;
}

if (file_put_contents($path, $source) === false) {
    fwrite(STDERR, "Failed to write {$path}\n");
    exit(1);
}

require '/var/www/html/vendor/autoload.php';
$cfg = require $path;
$plugins = $cfg['plugins'] ?? [];
if (! is_array($plugins) || ! in_array(\App\Admin\DorogaAdminPlugin::class, $plugins, true)) {
    fwrite(STDERR, "Verification failed: DorogaAdminPlugin is not in config('admin.plugins')\n");
    exit(1);
}
if (($cfg['ui']['default_locale'] ?? null) !== 'ru') {
    fwrite(STDERR, "Verification failed: ui.default_locale is not 'ru'\n");
    exit(1);
}

echo "Configured and verified config/admin.php successfully.\n";
