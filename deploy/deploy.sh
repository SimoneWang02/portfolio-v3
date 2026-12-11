#!/usr/bin/env bash
# Pulls and rebuilds the site on the server. Run as the deploy user: /var/www/portfolio/deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

echo "Was at $(git rev-parse --short HEAD)" # the commit to go back to (deploy/README.md, "Rolling back")
git pull --ff-only

# The backend first: the pull has already put the new PHP on disk, so its tables and caches follow at once.
# The front-end build is the slow step and the one that fails; after it, it would leave new code on old tables.
cd backend
composer install --no-dev --optimize-autoloader --no-interaction
# a copy of the database from before the migrations (backup.sh's two-week clean-up takes these along)
sqlite3 database/database.sqlite ".backup '/var/backups/portfolio/db-predeploy-$(date +%F-%H%M).sqlite'"
php artisan migrate --force
php artisan optimize
php artisan filament:optimize
# opcache keeps old code until PHP-FPM reloads (allowed without a password, see deploy/README.md)
sudo systemctl reload "${PHP_FPM:-php8.5-fpm}"
cd ..

npm ci
# build beside the live dist/ and swap it in, so visitors never hit a half-emptied folder mid-build
rm -rf dist.new dist.old
npx vite build --outDir dist.new
[ -d dist ] && mv dist dist.old
mv dist.new dist && rm -rf dist.old

# the site answers: Laravel's health page, and the home page
url=$(grep -m1 '^APP_URL=' backend/.env | cut -d= -f2-)
curl -fsS -o /dev/null "$url/up" -o /dev/null "$url/"
echo "Deployed $(git rev-parse --short HEAD)"
