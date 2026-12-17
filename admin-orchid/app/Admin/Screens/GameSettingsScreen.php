<?php

declare(strict_types=1);

namespace App\Admin\Screens;

use App\Models\GameSetting;
use App\Services\JavaBackendClient;
use Dskripchenko\LaravelAdmin\Action\Button;
use Dskripchenko\LaravelAdmin\Field\Number;
use Dskripchenko\LaravelAdmin\Layout\Layout;
use Dskripchenko\LaravelAdmin\Screen\Screen;

final class GameSettingsScreen extends Screen
{
    private const DEFAULTS = [
        'osago_start_price' => 10,
        'kasko_start_price' => 40,
        'fine_no_osago' => 8,
        'fine_chase_first' => 10,
        'fine_chase_second' => 18,
        'repair_price_base' => 2,
        'charge_price' => 1,
        'tow_price' => 25,
    ];

    public static function slug(): string
    {
        return 'game-settings';
    }

    public function name(): string
    {
        return 'Настройки игры «Автогод»';
    }

    public function description(): ?string
    {
        return 'Стартовые цены полисов ОСАГО и каско, штрафы ДПС и тарифы СТО. После сохранения кэш Java API сбрасывается автоматически.';
    }

    public function permission(): array|string|null
    {
        return 'admin.doroga.settings';
    }

    public function saveMethod(): ?string
    {
        return 'save';
    }

    public function query(mixed ...$params): array
    {
        $settings = GameSetting::query()->find(1);
        if (! $settings) {
            return self::DEFAULTS;
        }

        return [
            'osago_start_price' => (int) $settings->osago_start_price,
            'kasko_start_price' => (int) $settings->kasko_start_price,
            'fine_no_osago' => (int) $settings->fine_no_osago,
            'fine_chase_first' => (int) $settings->fine_chase_first,
            'fine_chase_second' => (int) $settings->fine_chase_second,
            'repair_price_base' => (int) $settings->repair_price_base,
            'charge_price' => (int) $settings->charge_price,
            'tow_price' => (int) $settings->tow_price,
        ];
    }

    public function commandBar(): array
    {
        return [
            Button::make('Сохранить и обновить кэш')
                ->withName('save-settings')
                ->icon('check-circle')
                ->method('save')
                ->primary(),
        ];
    }

    public function layout(): array
    {
        return [
            Layout::block('Полисы страхования', [
                Layout::rows([
                    Number::make('osago_start_price')
                        ->title('Стартовая цена ОСАГО (монет, класс 3 / КБМ 1,17)')
                        ->integer()
                        ->min(1)
                        ->max(500)
                        ->required()
                        ->span(6)
                        ->help('По умолчанию: 10 монет. Базовый тариф пересчитывается пропорционально.'),

                    Number::make('kasko_start_price')
                        ->title('Стартовая цена каско (монет)')
                        ->integer()
                        ->min(1)
                        ->max(500)
                        ->required()
                        ->span(6)
                        ->help('По умолчанию: 40 монет. При ДТП за год цена на следующий год растёт ×1,5.'),
                ]),
            ])
                ->icon('shield')
                ->description('Стартовые цены ОСАГО и каско в 1-м страховом году.'),

            Layout::block('Штрафы ДПС', [
                Layout::rows([
                    Number::make('fine_no_osago')
                        ->title('Езда без ОСАГО (ч. 2 ст. 12.37 КоАП РФ)')
                        ->integer()
                        ->min(1)
                        ->max(500)
                        ->required()
                        ->span(4)
                        ->help('По умолчанию: 8 монет.'),

                    Number::make('fine_chase_first')
                        ->title('1-я неостановка (ч. 2 ст. 12.25 КоАП РФ)')
                        ->integer()
                        ->min(1)
                        ->max(500)
                        ->required()
                        ->span(4)
                        ->help('По умолчанию: 10 монет.'),

                    Number::make('fine_chase_second')
                        ->title('Повторная неостановка (ч. 4 ст. 12.25 КоАП РФ)')
                        ->integer()
                        ->min(1)
                        ->max(500)
                        ->required()
                        ->span(4)
                        ->help('По умолчанию: 18 монет.'),
                ]),
            ])
                ->icon('alert-triangle')
                ->description('Суммы штрафов в игровых монетах.'),

            Layout::block('Автосервис (СТО) и эвакуация', [
                Layout::rows([
                    Number::make('repair_price_base')
                        ->title('Ремонт 10 % кузова (1-й год)')
                        ->integer()
                        ->min(1)
                        ->max(100)
                        ->required()
                        ->span(4)
                        ->help('По умолчанию: 2 монеты (+1 монета каждый следующий страховой год).'),

                    Number::make('charge_price')
                        ->title('Зарядка +10 % батареи')
                        ->integer()
                        ->min(1)
                        ->max(100)
                        ->required()
                        ->span(4)
                        ->help('По умолчанию: 1 монета.'),

                    Number::make('tow_price')
                        ->title('Эвакуация до СТО')
                        ->integer()
                        ->min(1)
                        ->max(500)
                        ->required()
                        ->span(4)
                        ->help('По умолчанию: 25 монет. Также входит в агрегатный лимит каско на 3-й год с ДТП.'),
                ]),
            ])
                ->icon('wrench')
                ->description('Тарифы обслуживания автомобиля.'),
        ];
    }

    /**
     * @param  array<string, mixed>  $state
     * @return array<string, mixed>
     */
    public function save(array $state): array
    {
        $data = validator($state, [
            'osago_start_price' => ['required', 'integer', 'min:1', 'max:500'],
            'kasko_start_price' => ['required', 'integer', 'min:1', 'max:500'],
            'fine_no_osago' => ['required', 'integer', 'min:1', 'max:500'],
            'fine_chase_first' => ['required', 'integer', 'min:1', 'max:500'],
            'fine_chase_second' => ['required', 'integer', 'min:1', 'max:500'],
            'repair_price_base' => ['required', 'integer', 'min:1', 'max:100'],
            'charge_price' => ['required', 'integer', 'min:1', 'max:100'],
            'tow_price' => ['required', 'integer', 'min:1', 'max:500'],
        ])->validate();

        $normalized = array_map(static fn ($v): int => (int) $v, $data);
        GameSetting::query()->updateOrCreate(
            ['id' => 1],
            $normalized + ['updated_at' => now()],
        );

        $cacheCleared = app(JavaBackendClient::class)->invalidateCache();

        return [
            'state' => $normalized,
            'message' => $cacheCleared
                ? 'Настройки сохранены в PostgreSQL, кэш Java API обновлён.'
                : 'Настройки сохранены в PostgreSQL (кэш Java API обновится по TTL).',
        ];
    }
}
