<?php

declare(strict_types=1);

use App\Orchid\Screens\GameSettingsScreen;
use App\Orchid\Screens\LeaderboardScreen;
use App\Orchid\Screens\Role\RoleEditScreen;
use App\Orchid\Screens\Role\RoleListScreen;
use App\Orchid\Screens\RunDetailScreen;
use App\Orchid\Screens\RunsListScreen;
use App\Orchid\Screens\User\UserEditScreen;
use App\Orchid\Screens\User\UserListScreen;
use App\Orchid\Screens\User\UserProfileScreen;
use Illuminate\Support\Facades\Route;
use Tabuna\Breadcrumbs\Trail;

// Стандартный профиль и управление доступом Orchid (нужны шаблону partials/profile.blade.php)
Route::screen('profile', UserProfileScreen::class)
    ->name('platform.profile')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.index')
        ->push('Профиль', route('platform.profile')));

Route::screen('users/{user}/edit', UserEditScreen::class)
    ->name('platform.systems.users.edit')
    ->breadcrumbs(fn (Trail $trail, $user) => $trail
        ->parent('platform.systems.users')
        ->push($user->name, route('platform.systems.users.edit', $user)));

Route::screen('users/create', UserEditScreen::class)
    ->name('platform.systems.users.create')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.systems.users')
        ->push('Создать', route('platform.systems.users.create')));

Route::screen('users', UserListScreen::class)
    ->name('platform.systems.users')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.index')
        ->push('Пользователи', route('platform.systems.users')));

Route::screen('roles/{role}/edit', RoleEditScreen::class)
    ->name('platform.systems.roles.edit')
    ->breadcrumbs(fn (Trail $trail, $role) => $trail
        ->parent('platform.systems.roles')
        ->push($role->name, route('platform.systems.roles.edit', $role)));

Route::screen('roles/create', RoleEditScreen::class)
    ->name('platform.systems.roles.create')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.systems.roles')
        ->push('Создать', route('platform.systems.roles.create')));

Route::screen('roles', RoleListScreen::class)
    ->name('platform.systems.roles')
    ->breadcrumbs(fn (Trail $trail) => $trail
        ->parent('platform.index')
        ->push('Роли', route('platform.systems.roles')));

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
