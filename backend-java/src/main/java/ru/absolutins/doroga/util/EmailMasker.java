package ru.absolutins.doroga.util;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Правило маскирования эл. почты:
 * 98541527@KIASREPabsolutins.ru -> 98∙∙∙∙27@kiasrepabsolutins.ru
 *
 * - local > 4 символов: первые 2 + "∙∙∙∙" + последние 2
 * - local 3..4 символа: первые 2 + "∙∙∙∙"
 * - local <= 2 символа: первый 1 + "∙∙∙∙"
 * - домен целиком в нижнем регистре.
 */
public final class EmailMasker {
    private static final String MASK = "\u2219\u2219\u2219\u2219"; // ∙∙∙∙
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    private EmailMasker() {}

    public static boolean isValid(String raw) {
        if (raw == null) return false;
        String trimmed = raw.trim();
        return !trimmed.isEmpty() && trimmed.length() <= 120 && EMAIL_PATTERN.matcher(trimmed).matches();
    }

    public static String normalize(String raw) {
        return raw == null ? null : raw.trim().toLowerCase(Locale.ROOT);
    }

    public static String mask(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        int at = trimmed.lastIndexOf('@');
        if (at <= 0 || at == trimmed.length() - 1) return trimmed;
        String local = trimmed.substring(0, at);
        String domain = trimmed.substring(at + 1).toLowerCase(Locale.ROOT);
        int[] codePoints = local.codePoints().toArray();
        String maskedLocal;
        if (codePoints.length > 4) {
            maskedLocal = new String(codePoints, 0, 2) + MASK + new String(codePoints, codePoints.length - 2, 2);
        } else if (codePoints.length >= 3) {
            maskedLocal = new String(codePoints, 0, 2) + MASK;
        } else {
            maskedLocal = new String(codePoints, 0, 1) + MASK;
        }
        return maskedLocal + "@" + domain;
    }
}
