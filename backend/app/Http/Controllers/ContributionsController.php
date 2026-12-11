<?php

namespace App\Http\Controllers;

use App\Services\GitHubClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Cache;
use Throwable;

// GET /api/contributions: my recent GitHub contribution calendar for the homepage heatmap.
class ContributionsController extends Controller
{
    private const CACHE_KEY = 'github:contributions:year';

    private const CACHE_SECONDS = 3600;

    private const MISS_SECONDS = 60;

    public function __invoke(GitHubClient $github): JsonResponse|Response
    {
        if (! $github->configured()) {
            return response()->noContent();
        }

        $cached = Cache::get(self::CACHE_KEY);
        if ($cached === null) {
            try {
                $cached = ['calendar' => $github->contributions()];
                Cache::put(self::CACHE_KEY, $cached, self::CACHE_SECONDS);
            } catch (Throwable $e) {
                report($e);
                $cached = ['calendar' => null];
                Cache::put(self::CACHE_KEY, $cached, self::MISS_SECONDS); // retry soon, but not on every request
            }
        }

        return $cached['calendar'] ? response()->json($cached['calendar']) : response()->noContent();
    }
}
