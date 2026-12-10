# Keepbreaker

A real-time 1v1 fantasy lane battler for phone browsers. Share a room link, fight over two bridges, and watch the winner face the next player in line.

## Run locally

Install Node.js and pnpm, then run:

```sh
pnpm install
pnpm dev
```

Open the local URL printed by Wrangler. Dev rooms accept `?fast=1` to speed matches for the Playwright flow. The normal game runs at 20 ticks per second.

Run checks with `pnpm typecheck && pnpm test`. With `pnpm dev` running in another terminal, run `pnpm e2e` to play through a three-window match. The screenshots go to `test-results/e2e/`.

## How to play

Create a room and send its link or four-letter code to a friend. Choose a card, then tap the arena to place it. Troops and buildings go on your half. Spells can land anywhere. Earn energy over time, break side towers for one crown, or break the keep for three crowns and an instant win. Everyone else in the room watches and waits in the queue. The winner stays for the next match.

## Deploy

Set up Wrangler credentials, then run:

```sh
pnpm deploy
```

This builds the client and deploys the Worker with static assets and Durable Objects.

Game rules and card values: `.scratch/keepbreaker/spec.md`.
