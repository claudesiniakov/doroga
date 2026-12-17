<?php

declare(strict_types=1);

namespace App\Services;

/**
 * Правило маскирования email (идентично EmailMasker.java и src/email-mask.ts):
 * 98541527@KIASREPabsolutins.ru -> 98∙∙∙∙27@kiasrepabsolutins.ru
 */
final class EmailMasker
{
    private const MASK = '∙∙∙∙';

    public static function mask(?string $raw): string
    {
        $trimmed = trim((string) $raw);
        if ($trimmed === '') {
            return '—';
        }
        $at = mb_strrpos($trimmed, '@');
        if ($at === false || $at === 0 || $at === mb_strlen($trimmed) - 1) {
            return $trimmed;
        }
        $local = mb_substr($trimmed, 0, $at);
        $domain = mb_strtolower(mb_substr($trimmed, $at + 1));
        $len = mb_strlen($local);
        if ($len > 4) {
            $maskedLocal = mb_substr($local, 0, 2) . self::MASK . mb_substr($local, -2);
        } elseif ($len >= 3) {
            $maskedLocal = mb_substr($local, 0, 2) . self::MASK;
        } else {
            $maskedLocal = mb_substr($local, 0, 1) . self::MASK;
        }

        return "{$maskedLocal}@{$domain}";
    }
}
