FROM mlocati/php-extension-installer:2 AS ext-installer

FROM php:8.3-cli-alpine

COPY --from=ext-installer /usr/bin/install-php-extensions /usr/local/bin/

RUN apk add --no-cache --virtual .build-deps git unzip curl \
    && install-php-extensions pdo_pgsql intl mbstring zip bcmath opcache \
    && curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer \
    && mkdir -p /var/www/html \
    && cd /var/www/html \
    && COMPOSER_ALLOW_SUPERUSER=1 composer create-project laravel/laravel:^12.0 . --no-interaction --prefer-dist --no-progress \
    && COMPOSER_ALLOW_SUPERUSER=1 composer require orchid/platform --no-interaction --no-progress \
    && php artisan orchid:install --no-interaction \
    && php -r '$f="bootstrap/app.php"; $s=file_get_contents($f); if (strpos($s,"trustProxies")===false) { $s=preg_replace("/->withMiddleware\(function\s*\(Middleware\s*\\\$middleware\)(?::\s*void)?\s*\{/", "$0\n        \$middleware->trustProxies(at: \"*\");", $s, 1); file_put_contents($f,$s); }' \
    && rm -rf /usr/local/bin/composer /usr/local/bin/install-php-extensions /root/.composer /tmp/* \
    && apk del .build-deps

WORKDIR /var/www/html

COPY config/doroga.php config/doroga.php
COPY app/ app/
COPY routes/platform.php routes/platform.php
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh \
    && chmod +x /usr/local/bin/entrypoint.sh \
    && chmod -R 775 storage bootstrap/cache

EXPOSE 8095
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
