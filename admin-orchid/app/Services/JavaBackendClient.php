<?php

declare(strict_types=1);

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class JavaBackendClient
{
    private string $baseUrl;
    private string $token;

    public function __construct()
    {
        $this->baseUrl = rtrim((string) config('doroga.java_api_url', 'http://doroga-api:8094'), '/');
        $this->token = (string) config('doroga.internal_token', '');
    }

    public function invalidateCache(): bool
    {
        try {
            $res = Http::timeout(5)
                ->withHeaders(['X-Internal-Token' => $this->token])
                ->post("{$this->baseUrl}/internal/cache/invalidate");
            return $res->successful();
        } catch (\Throwable $e) {
            Log::warning('Failed to invalidate Java backend cache', ['error' => $e->getMessage()]);
            return false;
        }
    }

    public function rebuildLeaderboard(bool $applyDelay = true): array
    {
        try {
            $res = Http::timeout(10)
                ->withHeaders(['X-Internal-Token' => $this->token])
                ->post("{$this->baseUrl}/internal/leaderboard/rebuild?applyDelay=" . ($applyDelay ? 'true' : 'false'));
            if ($res->successful()) {
                return ['ok' => true, 'data' => $res->json()];
            }
            return ['ok' => false, 'status' => $res->status()];
        } catch (\Throwable $e) {
            Log::warning('Failed to rebuild leaderboard in Java backend', ['error' => $e->getMessage()]);
            return ['ok' => false, 'error' => $e->getMessage()];
        }
    }
}
