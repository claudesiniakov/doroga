<?php

declare(strict_types=1);

namespace App\Orchid;

use Illuminate\Support\Facades\URL;
use Orchid\Platform\Dashboard;
use Orchid\Platform\ItemPermission;
use Orchid\Platform\OrchidServiceProvider;
use Orchid\Screen\Actions\Menu;

class PlatformProvider extends OrchidServiceProvider
{
    public function boot(Dashboard $dashboard): void
    {
        if (app()->environment('production') && str_starts_with((string) config('app.url'), 'https://')) {
            URL::forceScheme('https');
        }
        parent::boot($dashboard);
    }

    public function menu(): array
    {
        return [
            Menu::make('Настройки игры')
                ->icon('bs.sliders')
                ->title('Автогод (doroga)')
                ->route('platform.doroga.settings'),

            Menu::make('Заезды игроков')
                ->icon('bs.speedometer2')
                ->route('platform.doroga.runs'),

            Menu::make('Турнирная таблица')
                ->icon('bs.trophy')
                ->route('platform.doroga.leaderboard'),

            Menu::make('Публичный лидерборд')
                ->icon('bs.box-arrow-up-right')
                ->url((string) config('doroga.public_leaderboard_url', '/leaderboard'))
                ->target('_blank'),
        ];
    }

    public function permissions(): array
    {
        return [
            ItemPermission::group('Автогод')
                ->addPermission('platform.doroga.settings', 'Редактирование настроек игры')
                ->addPermission('platform.doroga.runs', 'Просмотр заездов и аналитики')
                ->addPermission('platform.doroga.leaderboard', 'Модерация лидерборда'),
        ];
    }
}
