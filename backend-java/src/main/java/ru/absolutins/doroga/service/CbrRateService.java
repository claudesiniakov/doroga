package ru.absolutins.doroga.service;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.Charset;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import ru.absolutins.doroga.config.CacheConfig;
import ru.absolutins.doroga.dto.ApiDtos.CbrRateDto;
import ru.absolutins.doroga.model.CbrRateCacheEntity;
import ru.absolutins.doroga.repository.CbrRateCacheRepository;

@Service
public class CbrRateService {
    private static final Logger log = LoggerFactory.getLogger(CbrRateService.class);
    private static final Pattern RATE_TAG = Pattern.compile("<Rate>\\s*([0-9]+[.,]?[0-9]*)\\s*</Rate>");

    private final CbrRateCacheRepository repository;
    private final String soapUrl;
    private final double fallbackRate;
    private final long cacheHours;
    private final HttpClient httpClient;

    public CbrRateService(
            CbrRateCacheRepository repository,
            @Value("${doroga.cbr.soap-url:https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx}") String soapUrl,
            @Value("${doroga.cbr.fallback-rate:21.0}") double fallbackRate,
            @Value("${doroga.cbr.cache-hours:6}") long cacheHours
    ) {
        this.repository = repository;
        this.soapUrl = soapUrl;
        this.fallbackRate = fallbackRate;
        this.cacheHours = cacheHours;
        this.httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(6)).build();
    }

    @Cacheable(value = CacheConfig.CACHE_CBR_RATE, key = "'current'")
    public CbrRateDto getRate() {
        Instant now = Instant.now();
        Optional<CbrRateCacheEntity> cached = repository.findById((short) 1);
        if (cached.isPresent() && cached.get().getFetchedAt().isAfter(now.minus(Duration.ofHours(cacheHours)))) {
            return new CbrRateDto(cached.get().getRatePct().doubleValue(), "cache", cached.get().getFetchedAt());
        }
        try {
            Double fetched = fetchFromCbr();
            if (fetched != null && fetched > 0 && fetched <= 100) {
                CbrRateCacheEntity entity = cached.orElseGet(CbrRateCacheEntity::new);
                entity.setRatePct(BigDecimal.valueOf(fetched));
                entity.setFetchedAt(now);
                repository.save(entity);
                return new CbrRateDto(fetched, "cbr", now);
            }
        } catch (Exception ex) {
            log.warn("CBR SOAP request failed, using cached/fallback rate: {}", ex.getMessage());
        }
        return cached
                .map(c -> new CbrRateDto(c.getRatePct().doubleValue(), "stale-cache", c.getFetchedAt()))
                .orElseGet(() -> new CbrRateDto(fallbackRate, "fallback", now));
    }

    private Double fetchFromCbr() throws Exception {
        LocalDate to = LocalDate.now();
        LocalDate from = to.minusDays(30);
        String body = """
                <?xml version="1.0" encoding="utf-8"?>
                <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
                  <soap:Body>
                    <KeyRateXML xmlns="http://web.cbr.ru/">
                      <fromDate>%sT00:00:00</fromDate>
                      <ToDate>%sT00:00:00</ToDate>
                    </KeyRateXML>
                  </soap:Body>
                </soap:Envelope>
                """.formatted(from, to);

        HttpRequest req = HttpRequest.newBuilder(URI.create(soapUrl))
                .timeout(Duration.ofSeconds(8))
                .header("Content-Type", "text/xml; charset=utf-8")
                .header("SOAPAction", "\"http://web.cbr.ru/KeyRateXML\"")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        HttpResponse<byte[]> res = httpClient.send(req, HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() != 200) return null;
        String xml = new String(res.body(), Charset.forName("UTF-8"));
        Matcher m = RATE_TAG.matcher(xml);
        if (m.find()) {
            return Double.parseDouble(m.group(1).replace(',', '.'));
        }
        return null;
    }
}
