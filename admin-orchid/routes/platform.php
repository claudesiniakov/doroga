<?php

declare(strict_types=1);

use App\Orchid\Screens\GameSettingsScreen;
use App\Orchid\Screens\LeaderboardScreen;
use App\Orchid\Screens\RunDetailScreen;
use App\Orchid\Screens\RunsListScreen;
use Illuminate\Support\Facades\Route;
use Tabuna\Breadcrumbs\Trail;

Route::screen('/main', GameSettingsScreen::class)
    ->name('platform.main')
    ->breadcrumbs(fn (Trail $trail) => $trail->push('Настройки игры', route('platform.main')));

Route::screen('/settings', GameSettingsScreen::class)
    ->name('platform.doroga.settings')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.index')
        ->push('Настройки игры', route('platform.doroga.settings')));

Route::screen('/runs', RunsListScreen::class)
    ->name('platform.doroga.runs')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.index')
        ->push('Заезды игроков', route('platform.doroga.runs')));

Route::screen('/runs/{run}', RunDetailScreen::class)
    ->name('platform.doroga.runs.detail')
    ->breadcrumbs(fn (Trail $trail, $run) => $trail
        ->parent('platform.doroga.runs')
        ->push("Заезд #{$run}", route('platform.doroga.runs.detail', $run)));

Route::screen('/leaderboard', LeaderboardScreen::class)
    ->name('platform.doroga.leaderboard')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.index')
        ->push('Турнирная таблица', route('platform.doroga.leaderboard')));
