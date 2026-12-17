<?php

declare(strict_types=1);

namespace App\Orchid\Screens;

use App\Models\GameRun;
use App\Services\EmailMasker;
use Orchid\Screen\Actions\Link;
use Orchid\Screen\Screen;
use Orchid\Screen\TD;
use Orchid\Support\Facades\Layout;

class RunsListScreen extends Screen
{
    public function query(): iterable
    {
        return [
            'runs' => GameRun::query()
                ->filters()
                ->defaultSort('id', 'desc')
                ->paginate(30),
        ];
    }

    public function name(): ?string
    {
        return 'Заезды игроков';
    }

    public function description(): ?string
    {
        return 'История всех заездов с фильтрацией по session-cookie и эл. почте, КБМ, ДТП, средней скорости и монетам.';
    }

    public function layout(): iterable
    {
        return [
            Layout::table('runs', [
                TD::make('id', '#')
                    ->sort()
                    ->render(fn (GameRun $run) => Link::make("#{$run->id}")
                        ->route('platform.doroga.runs.detail', $run->id)),

                TD::make('started_at', 'Старт')
                    ->sort()
                    ->render(fn (GameRun $run) => $run->started_at?->timezone('Europe/Moscow')->format('d.m.Y H:i') ?? '—'),

                TD::make('email_raw', 'Эл. почта')
                    ->filter(TD::FILTER_TEXT)
                    ->render(fn (GameRun $run) => $run->email_raw
                        ? e($run->email_raw) . '<br><small class="text-muted">' . e(EmailMasker::mask($run->email_raw)) . '</small>'
                        : '<span class="text-muted">Аноним</span>'),

                TD::make('session_cookie', 'Session Cookie')
                    ->filter(TD::FILTER_TEXT)
                    ->render(fn (GameRun $run) => '<code>' . e(mb_substr((string) $run->session_cookie, 0, 12)) . '…</code>'),

                TD::make('days_in_route', 'Дней')
                    ->sort()
                    ->alignRight(),

                TD::make('crashes_total', 'ДТП (винов.)')
                    ->sort()
                    ->alignRight()
                    ->render(fn (GameRun $run) => "{$run->crashes_total} ({$run->at_fault_crashes})"),

                TD::make('kbm_start_class', 'КБМ')
                    ->render(fn (GameRun $run) => ($run->kbm_start_class ?: '3') . ' → ' . ($run->kbm_end_class ?: '3')),

                TD::make('avg_speed_kmh', 'Ср. скорость')
                    ->sort()
                    ->alignRight()
                    ->render(fn (GameRun $run) => number_format((float) $run->avg_speed_kmh, 1, ',', ' ') . ' км/ч'),

                TD::make('coins_collected', 'Монеты')
                    ->sort()
                    ->alignRight(),

                TD::make('end_reason', 'Финиш')
                    ->filter(TD::FILTER_SELECT, [
                        'wreck' => 'Разбита',
                        'charge' => 'Разряд',
                        'arrest' => 'Арест',
                        'quit' => 'Выход',
                    ])
                    ->render(fn (GameRun $run) => match ($run->end_reason) {
                        'wreck' => 'Машина разбита',
                        'charge' => 'Батарея разряжена',
                        'arrest' => 'Арест 15 суток',
                        'quit' => 'Завершил сам',
                        default => $run->finished_at ? (string) $run->end_reason : 'В процессе',
                    }),

                TD::make('actions', '')
                    ->alignRight()
                    ->render(fn (GameRun $run) => Link::make('Подробнее')
                        ->icon('bs.eye')
                        ->route('platform.doroga.runs.detail', $run->id)),
            ]),
        ];
    }
}
