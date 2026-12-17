<?php

declare(strict_types=1);

namespace App\Admin;

use App\Admin\Resources\GameRunResource;
use App\Admin\Resources\LeaderboardEntryResource;
use App\Admin\Screens\GameSettingsScreen;
use App\Admin\Screens\LeaderboardScreen;
use App\Admin\Screens\OverviewDashboardScreen;
use Dskripchenko\LaravelAdmin\Admin;
use Dskripchenko\LaravelAdmin\Menu\MenuNode;
use Dskripchenko\LaravelAdmin\Permission\ItemPermission;
use Dskripchenko\LaravelAdmin\Plugin\AdminPlugin;

final class DorogaAdminPlugin implements AdminPlugin
{
    public function name(): string
    {
        return 'doroga-admin';
    }

    public function version(): string
    {
        return '1.0.0';
    }

    public function register(): void {}

    public function boot(Admin $admin): void
    {
        $admin->permissions([
            ItemPermission::group('Автогод')
                ->addPermission('admin.doroga.overview', 'Просмотр сводки')
                ->addPermission('admin.doroga.settings', 'Редактирование настроек игры')
                ->addPermission('admin.doroga.runs.view', 'Просмотр заездов и аналитики')
                ->addPermission('admin.doroga.runs.update', 'Модерация и цензура заездов')
                ->addPermission('admin.doroga.leaderboard.view', 'Просмотр турнирной таблицы')
                ->addPermission('admin.doroga.leaderboard.manage', 'Пересчёт турнирной таблицы'),
        ]);

        $admin->resources([
            GameRunResource::class,
            LeaderboardEntryResource::class,
        ]);

        $admin->screen([
            OverviewDashboardScreen::class,
            GameSettingsScreen::class,
            LeaderboardScreen::class,
        ]);

        $admin->menu()
            ->withAuto(false)
            ->add(
                MenuNode::section('Автогод', [
                    MenuNode::dashboard('overview')
                        ->label('Обзор')
                        ->icon('layout-dashboard'),
                    MenuNode::resource('game-runs')
                        ->label('Заезды игроков')
                        ->icon('gauge'),
                    MenuNode::screen('leaderboard')
                        ->label('Турнирная таблица')
                        ->icon('trophy'),
                    MenuNode::screen('game-settings')
                        ->label('Настройки игры')
                        ->icon('sliders-horizontal'),
                ], 'section.doroga'),
            );
    }
}
