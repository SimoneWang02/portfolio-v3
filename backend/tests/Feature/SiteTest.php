<?php

namespace Tests\Feature;

use Tests\TestCase;

// The React site's pages, served by routes/web.php.
class SiteTest extends TestCase
{
    public function test_a_page_is_served_without_a_session_or_cookies(): void
    {
        if (! is_file(base_path('../dist/index.html'))) {
            $this->markTestSkipped('Needs the built site: npm run build.');
        }

        foreach (['/', '/experience'] as $path) {
            $response = $this->get($path)->assertOk();
            $this->assertSame([], $response->headers->getCookies(), "$path set a cookie");
        }
    }

    public function test_unknown_api_paths_and_missing_files_are_404(): void
    {
        $this->get('/api/nope')->assertNotFound();
        $this->get('/assets/gone.js')->assertNotFound();
    }
}
