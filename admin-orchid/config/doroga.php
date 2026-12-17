<?php

return [
    'java_api_url' => env('DOROGA_JAVA_API_URL', 'http://doroga-api:8094'),
    'internal_token' => env('INTERNAL_API_TOKEN', 'change-me-internal-secret'),
    'public_leaderboard_url' => env('DOROGA_LEADERBOARD_URL', '/leaderboard'),
];
