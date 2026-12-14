# express-ts-api

## Run locally
    npm ci
    npm run dev      # http://localhost:3000/health

## Branches
`feature/*` -> `dev` -> `test` -> `production`. Urgent fixes: `hotfix/*` from `production` -> `production`, then merge `production` back into `dev`.

Squash feature PRs into `dev`. Use a merge commit between `dev`, `test` and `production`.

## First push
    git init -b production
    git add .
    git commit -m "chore: initial setup"
    git remote add origin https://github.com/<user>/<repo>.git
    git push -u origin production
    git push origin production:test production:dev

Then set `dev` as the default branch in repository settings.

## CI/CD
- Pull requests: promotion path check, lint, typecheck, test, build, Docker smoke test.
- Pushes to `dev`, `test`, `production`: CI, publish image to GHCR, deploy.

## Docker
    docker compose up --build

## Deploy setup
1. Create environments `dev`, `test`, `production` in Settings > Environments.
2. In each, add secrets `SSH_HOST`, `SSH_USER`, `SSH_KEY`, `SSH_KNOWN_HOSTS` and variable `APP_PORT` (different per environment on a shared server, e.g. 3001, 3002, 3000).
3. Log the server in to `ghcr.io` if the image is private.
4. Add the repository variable `DEPLOY_ENABLED=true`.
