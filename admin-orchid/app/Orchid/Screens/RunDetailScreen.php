<?php

declare(strict_types=1);

namespace App\Orchid\Screens;

use App\Models\GameRun;
use App\Models\GameRunYear;
use App\Services\EmailMasker;
use Orchid\Screen\Actions\Link;
use Orchid\Screen\Screen;
use Orchid\Screen\Sight;
use Orchid\Screen\TD;
use Orchid\Support\Facades\Layout;

class RunDetailScreen extends Screen
{
    public ?GameRun $run = null;

    public function query(GameRun $run): iterable
    {
        $run->load('years');
        $this->run = $run;

        $linkedRuns = GameRun::query()
            ->where('id', '!=', $run->id)
            ->where(function ($q) use ($run) {
                $q->where('session_cookie', $run->session_cookie);
                if ($run->email_normalized) {
                    $q->orWhere('email_normalized', $run->email_normalized);
                }
            })
            ->orderByDesc('id')
            ->limit(25)
            ->get();

        return [
            'run' => $run,
            'years' => $run->years,
            'linkedRuns' => $linkedRuns,
        ];
    }

    public function name(): ?string
    {
        return $this->run ? "Заезд #{$this->run->id}" : 'Детали заезда';
    }

    public function description(): ?string
    {
        return 'Детальная телеметрия заезда, покупки полисов по каждому страховому году и связанные заезды игрока.';
    }

    public function commandBar(): iterable
    {
        return [
            Link::make('Назад к списку')
                ->icon('bs.arrow-left')
                ->route('platform.doroga.runs'),
        ];
    }

    public function layout(): iterable
    {
        return [
            Layout::legend('run', [
                Sight::make('id', 'ID заезда'),
                Sight::make('session_cookie', 'Session Cookie'),
                Sight::make('email_raw', 'Эл. почта (полная / маска)')
                    ->render(fn (GameRun $r) => $r->email_raw
                        ? "{$r->email_raw} (" . EmailMasker::mask($r->email_raw) . ')'
                        : 'Не указана'),
                Sight::make('censored_label', 'Цензура в лидерборде')
                    ->render(fn (GameRun $r) => $r->censored_label ?: 'Нет'),
                Sight::make('days_in_route', 'Дней в пути'),
                Sight::make('crashes_total', 'ДТП (всего / по вине игрока)')
                    ->render(fn (GameRun $r) => "{$r->crashes_total} / {$r->at_fault_crashes}"),
                Sight::make('kbm_start_class', 'КБМ за заезд')
                    ->render(fn (GameRun $r) => 'Класс ' . ($r->kbm_start_class ?: '3') . ' → ' . ($r->kbm_end_class ?: '3')),
                Sight::make('avg_speed_kmh', 'Средняя скорость')
                    ->render(fn (GameRun $r) => number_format((float) $r->avg_speed_kmh, 1, ',', ' ') . ' км/ч'),
                Sight::make('coins_collected', 'Собрано монет'),
                Sight::make('end_reason', 'Причина завершения'),
            ])->title('Сводка заезда'),

            Layout::table('years', [
                TD::make('year_no', 'Год')->alignCenter(),
                TD::make('had_osago', 'ОСАГО')
                    ->render(fn (GameRunYear $y) => $y->had_osago ? "Да ({$y->osago_price} мон.)" : 'Нет'),
                TD::make('had_kasko', 'Каско')
                    ->render(fn (GameRunYear $y) => $y->had_kasko
                        ? "Да ({$y->kasko_price} мон." . ($y->kasko_aggregate_limit ? ", лимит {$y->kasko_limit_coins}" : '') . ')'
                        : 'Нет'),
                TD::make('crashes', 'ДТП (винов.)')
                    ->alignRight()
                    ->render(fn (GameRunYear $y) => "{$y->crashes} ({$y->at_fault_crashes})"),
                TD::make('kbm_class_start', 'КБМ')
                    ->render(fn (GameRunYear $y) => ($y->kbm_class_start ?: '—') . ' → ' . ($y->kbm_class_end ?: '—')),
                TD::make('avg_speed_kmh', 'Ср. скорость')
                    ->alignRight()
                    ->render(fn (GameRunYear $y) => number_format((float) $y->avg_speed_kmh, 1, ',', ' ') . ' км/ч'),
                TD::make('coins_collected', 'Монет собрано')->alignRight(),
            ])->title('Статистика полисов и телеметрия по годам'),

            Layout::table('linkedRuns', [
                TD::make('id', 'Заезд')
                    ->render(fn (GameRun $r) => Link::make("#{$r->id}")->route('platform.doroga.runs.detail', $r->id)),
                TD::make('started_at', 'Старт')
                    ->render(fn (GameRun $r) => $r->started_at?->timezone('Europe/Moscow')->format('d.m.Y H:i') ?? '—'),
                TD::make('days_in_route', 'Дней')->alignRight(),
                TD::make('crashes_total', 'ДТП')->alignRight(),
                TD::make('coins_collected', 'Монет')->alignRight(),
                TD::make('end_reason', 'Финиш'),
            ])->title('Другие заезды этого игрока (склейка по cookie / email)'),
        ];
    }
}
