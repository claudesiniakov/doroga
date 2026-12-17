package ru.absolutins.doroga.util;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class EmailMaskerTest {
    @Test
    void masksStandardEmailAndLowercasesDomain() {
        assertEquals("98\u2219\u2219\u2219\u221927@kiasrepabsolutins.ru",
                EmailMasker.mask("98541527@KIASREPabsolutins.ru"));
        assertEquals("ab\u2219\u2219\u2219\u2219de@example.com",
                EmailMasker.mask("abcde@Example.COM"));
    }

    @Test
    void masksShortLocalPartsOfThreeOrFourChars() {
        assertEquals("ab\u2219\u2219\u2219\u2219@dom.ru", EmailMasker.mask("abcd@DOM.RU"));
        assertEquals("ab\u2219\u2219\u2219\u2219@dom.ru", EmailMasker.mask("abc@dom.ru"));
    }

    @Test
    void masksVeryShortLocalPartsOfOneOrTwoChars() {
        assertEquals("a\u2219\u2219\u2219\u2219@dom.ru", EmailMasker.mask("ab@dom.ru"));
        assertEquals("a\u2219\u2219\u2219\u2219@dom.ru", EmailMasker.mask("a@dom.ru"));
    }
}
