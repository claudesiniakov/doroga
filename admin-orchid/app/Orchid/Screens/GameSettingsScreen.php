<?php

declare(strict_types=1);

namespace App\Orchid\Screens;

use App\Models\GameSetting;
use App\Services\JavaBackendClient;
use Illuminate\Http\Request;
use Orchid\Screen\Actions\Button;
use Orchid\Screen\Fields\Input;
use Orchid\Screen\Screen;
use Orchid\Support\Facades\Layout;
use Orchid\Support\Facades\Toast;

class GameSettingsScreen extends Screen
{
    public function query(): iterable
    {
        $settings = GameSetting::query()->find(1);
        if (!$settings) {
            $settings = new GameSetting([
                'osago_start_price' => 10,
                'kasko_start_price' => 40,
                'fine_no_osago' => 8,
                'fine_chase_first' => 10,
                'fine_chase_second' => 18,
                'repair_price_base' => 2,
                'charge_price' => 1,
                'tow_price' => 25,
            ]);
        }

        return [
            'settings' => $settings,
        ];
    }

    public function name(): ?string
    {
        return 'Настройки игры «Автогод»';
    }

    public function description(): ?string
    {
        return 'Стартовые цены полисов ОСАГО и каско, штрафы ДПС и тарифы СТО. После сохранения кэш Java-бэкенда сбрасывается автоматически.';
    }

    public function commandBar(): iterable
    {
        return [
            Button::make('Сохранить и обновить кэш')
                ->icon('bs.check-circle')
                ->method('save'),
        ];
    }

    public function layout(): iterable
    {
        return [
            Layout::block(Layout::rows([
                Input::make('settings.osago_start_price')
                    ->title('Стартовая цена ОСАГО (монет, класс 3 / КБМ 1,17)')
                    ->type('number')
                    ->min(1)
                    ->max(500)
                    ->required()
                    ->help('По умолчанию: 10 монет. Базовый тариф пересчитывается пропорционально.'),

                Input::make('settings.kasko_start_price')
                    ->title('Стартовая цена каско (монет)')
                    ->type('number')
                    ->min(1)
                    ->max(500)
                    ->required()
                    ->help('По умолчанию: 40 монет. При ДТП за год цена на следующий год растёт ×1,5.'),
            ]))
                ->title('Полисы страхования')
                ->description('Стартовые цены ОСАГО и каско в 1-м страховом году.'),

            Layout::block(Layout::rows([
                Input::make('settings.fine_no_osago')
                    ->title('Штраф за езду без ОСАГО (ч. 2 ст. 12.37 КоАП РФ)')
                    ->type('number')
                    ->min(1)
                    ->max(500)
                    ->required()
                    ->help('По умолчанию: 8 монет.'),

                Input::make('settings.fine_chase_first')
                    ->title('Штраф за 1-ю неостановку по требованию (ч. 2 ст. 12.25 КоАП РФ)')
                    ->type('number')
                    ->min(1)
                    ->max(500)
                    ->required()
                    ->help('По умолчанию: 10 монет.'),

                Input::make('settings.fine_chase_second')
                    ->title('Штраф за повторную неостановку (ч. 4 ст. 12.25 КоАП РФ)')
                    ->type('number')
                    ->min(1)
                    ->max(500)
                    ->required()
                    ->help('По умолчанию: 18 монет.'),
            ]))
                ->title('Штрафы ДПС')
                ->description('Суммы штрафов в игровых монетах.'),

            Layout::block(Layout::rows([
                Input::make('settings.repair_price_base')
                    ->title('Базовая стоимость ремонта 10 % кузова на СТО (1-й год)')
                    ->type('number')
                    ->min(1)
                    ->max(100)
                    ->required()
                    ->help('По умолчанию: 2 монеты (+1 монета каждый следующий страховой год).'),

                Input::make('settings.charge_price')
                    ->title('Стоимость зарядки +10 % батареи на СТО')
                    ->type('number')
                    ->min(1)
                    ->max(100)
                    ->required()
                    ->help('По умолчанию: 1 монета.'),

                Input::make('settings.tow_price')
                    ->title('Стоимость эвакуации до СТО')
                    ->type('number')
                    ->min(1)
                    ->max(500)
                    ->required()
                    ->help('По умолчанию: 25 монет. Также входит в агрегатный лимит каско на 3-й год с ДТП.'),
            ]))
                ->title('Автосервис (СТО) и эвакуация')
                ->description('Тарифы обслуживания автомобиля.'),
        ];
    }

    public function save(Request $request, JavaBackendClient $javaClient): void
    {
        $data = $request->validate([
            'settings.osago_start_price' => ['required', 'integer', 'min:1', 'max:500'],
            'settings.kasko_start_price' => ['required', 'integer', 'min:1', 'max:500'],
            'settings.fine_no_osago' => ['required', 'integer', 'min:1', 'max:500'],
            'settings.fine_chase_first' => ['required', 'integer', 'min:1', 'max:500'],
            'settings.fine_chase_second' => ['required', 'integer', 'min:1', 'max:500'],
            'settings.repair_price_base' => ['required', 'integer', 'min:1', 'max:100'],
            'settings.charge_price' => ['required', 'integer', 'min:1', 'max:100'],
            'settings.tow_price' => ['required', 'integer', 'min:1', 'max:500'],
        ])['settings'];

        $data['updated_at'] = now();

        GameSetting::query()->updateOrCreate(['id' => 1], $data);
        $cacheCleared = $javaClient->invalidateCache();

        Toast::info($cacheCleared
            ? 'Настройки сохранены в PostgreSQL, кэш Java API обновлён.'
            : 'Настройки сохранены в PostgreSQL (кэш Java API обновится по TTL).'
        );
    }
}
