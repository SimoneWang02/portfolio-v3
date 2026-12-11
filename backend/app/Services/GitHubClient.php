<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;

// Reads my contribution calendar from GitHub's GraphQL API, with the token in .env (GITHUB_TOKEN).
class GitHubClient
{
    private const LEVELS = ['NONE' => 0, 'FIRST_QUARTILE' => 1, 'SECOND_QUARTILE' => 2, 'THIRD_QUARTILE' => 3, 'FOURTH_QUARTILE' => 4];

    private const QUERY = 'query { viewer { contributionsCollection { contributionCalendar { weeks { contributionDays { date contributionCount contributionLevel } } } } } }';

    public function configured(): bool
    {
        return (bool) config('services.github.token');
    }

    /**
     * My last year of contributions, a day at a time, oldest first (the homepage shows as many of the latest
     * weeks as fit). level is GitHub's own shade for the day, 0 (none) to 4.
     *
     * @return array{days: list<array{date: string, count: int, level: int}>}
     */
    public function contributions(): array
    {
        $response = Http::withToken(config('services.github.token'))->timeout(5)
            ->post('https://api.github.com/graphql', ['query' => self::QUERY]);
        $weeks = $response->json('data.viewer.contributionsCollection.contributionCalendar.weeks');
        // GraphQL answers 200 with an "errors" body when the query is refused
        if ($response->failed() || ! is_array($weeks)) {
            throw new RuntimeException("GitHub contributions returned {$response->status()}: ".substr($response->body(), 0, 200));
        }

        $days = collect($weeks)->flatMap(fn (array $week) => $week['contributionDays'])
            ->map(fn (array $day) => [
                'date' => $day['date'],
                'count' => (int) $day['contributionCount'],
                'level' => self::LEVELS[$day['contributionLevel']] ?? 0,
            ])->values();

        return ['days' => $days->all()];
    }
}
