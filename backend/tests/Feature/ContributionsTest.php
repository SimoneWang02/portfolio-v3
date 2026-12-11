<?php

namespace Tests\Feature;

use App\Services\GitHubClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ContributionsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['services.github.token' => 'token']);
    }

    // a year as GitHub sends it: 52 full weeks and a current one that stops on Wednesday
    private function calendar(): array
    {
        $day = fn (int $n) => ['date' => date('Y-m-d', strtotime("2026-01-04 +$n days")), 'contributionCount' => 0, 'contributionLevel' => 'NONE'];
        $weeks = array_map(fn (int $w) => ['contributionDays' => array_map(fn (int $d) => $day($w * 7 + $d), range(0, $w === 52 ? 3 : 6))], range(0, 52));
        $weeks[52]['contributionDays'][2] = ['date' => '2027-01-05', 'contributionCount' => 12, 'contributionLevel' => 'THIRD_QUARTILE'];
        $weeks[0]['contributionDays'][0]['contributionCount'] = 99; // outside the weeks shown: must not be counted

        return ['data' => ['viewer' => ['contributionsCollection' => ['contributionCalendar' => ['weeks' => $weeks]]]]];
    }

    public function test_the_last_weeks_are_returned_with_numeric_levels(): void
    {
        Http::fake(['api.github.com/graphql' => Http::response($this->calendar())]);

        $response = $this->getJson('/api/contributions')->assertOk()->assertJson(['total' => 12]);

        $days = $response->json('days');
        $this->assertCount((GitHubClient::WEEKS - 1) * 7 + 4, $days);
        $this->assertSame(0, (int) date('w', strtotime($days[0]['date']))); // starts on a Sunday, so the columns line up
        $this->assertSame(['date' => '2027-01-05', 'count' => 12, 'level' => 3], $days[count($days) - 2]);
        Http::assertSent(fn ($request) => $request->hasHeader('Authorization', 'Bearer token'));
    }

    public function test_responses_are_cached(): void
    {
        Http::fake(['api.github.com/graphql' => Http::response($this->calendar())]);

        $this->getJson('/api/contributions')->assertOk();
        $this->getJson('/api/contributions')->assertOk();

        Http::assertSentCount(1);
    }

    public function test_empty_when_not_configured(): void
    {
        config(['services.github.token' => null]);
        Http::fake();

        $this->getJson('/api/contributions')->assertNoContent();

        Http::assertNothingSent();
    }

    public function test_a_failure_is_empty_and_retried_after_a_minute(): void
    {
        // a refused query comes back as 200 with errors and no data
        Http::fake(['api.github.com/graphql' => Http::sequence()
            ->push(['errors' => [['message' => 'Bad credentials']]])
            ->push($this->calendar())]);

        $this->getJson('/api/contributions')->assertNoContent();
        $this->getJson('/api/contributions')->assertNoContent(); // the miss is cached
        Http::assertSentCount(1);

        $this->travel(61)->seconds();
        $this->getJson('/api/contributions')->assertOk();
    }
}
