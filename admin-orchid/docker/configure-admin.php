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
        "/'name'\s*=>\s*env\('ADMIN_BRAND_NAME',\s*'Admin'\),/",
        "'name' => env('ADMIN_BRAND_NAME', env('APP_NAME', 'Автогод Админка')),",
    ],
    'brand.mark' => [
        "/'mark'\s*=>\s*env\('ADMIN_BRAND_MARK'\),/",
        "'mark' => env('ADMIN_BRAND_MARK', 'АГ'),",
    ],
    'ui.default_locale' => [
        "/'default_locale'\s*=>\s*env\('ADMIN_LOCALE'\),/",
        "'default_locale' => env('ADMIN_LOCALE', 'ru'),",
    ],
    'navigation.groups_expanded' => [
        "/'groups_expanded'\s*=>\s*false,/",
        "'groups_expanded' => true,",
    ],
    'api_docs.enabled' => [
        "/'enabled'\s*=>\s*env\('ADMIN_API_DOCS_ENABLED'\),/",
        "'enabled' => env('ADMIN_API_DOCS_ENABLED', false),",
    ],
    'plugins' => [
        "/'plugins'\s*=>\s*\[[^\]]*\],/",
        "'plugins' => [\n        \\App\\Admin\\DorogaAdminPlugin::class,\n    ],",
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

echo "Configured config/admin.php successfully.\n";
