<?php

// The site and its API share one address, so no other site's pages need to call /api (the rest keeps Laravel's defaults).
return [
    'allowed_origins' => [env('APP_URL')],
];
