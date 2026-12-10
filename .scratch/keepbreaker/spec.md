# Keepbreaker spec

A real-time, 1v1 fantasy lane battler for friends, played in a phone browser. Original game in the lane-battler genre. Do not copy names, characters, art, sounds, or UI of any existing game.

## Locked decisions (from the design interview, 2026-12-10)

- Friends join online from a link or a 4-letter room code. Nickname only, no accounts.
- 1v1 matches. Everyone else in the room watches live and waits in a queue. Winner stays on.
- Phones in portrait. Arena on top, hand at the bottom.
- Fantasy theme. Simple shapes and emoji art for the prototype.
- Everyone has all 8 cards. One fixed deck for both players.
- Emotes for players and spectators.
- No bot, no 2v2, no bracket, no free-for-all yet. Those are later versions.
- Stack: TypeScript everywhere. Canvas 2D client (Vite). Cloudflare Worker with one Durable Object per room, WebSockets. The server owns the game state.
- Public GitHub repo.

## Arena

Logical grid 18 wide by 32 tall (tiles). Each player sees their own side at the bottom; the client flips the view for the top player.

- River: rows 15 to 17 (y from 15 to 17). Ground units cross only at the two bridges, centered at x = 3.5 and x = 14.5, each 2 tiles wide. Flyers ignore the river.
- Bottom player towers: left tower (3.5, 25.5), right tower (14.5, 25.5), keep (9, 29). Top player mirrored: (3.5, 6.5), (14.5, 6.5), keep (9, 3).
- Deploy zone for troops and buildings: your own half (y >= 17 for bottom player). Once an enemy side tower falls, you may also deploy in that lane's enemy pocket (the 6 rows behind the river on that side). Spells can target anywhere.

## Match

- 2:00 regular time, then 0:30 overtime with double energy. Always 2:30 total unless a keep falls.
- Crowns: 1 per side tower destroyed. Destroying the keep gives 3 crowns and ends the match at once.
- At time out, more crowns wins. Equal crowns is a draw.
- Energy: start at 5, max 10, +1 every 2.5 s (every 1.25 s in overtime). Shown as a bar with fractional fill.
- Hand: 4 cards visible plus a "next" card. Playing a card sends it to the back of the cycle.
- Deploy delay: 1 s (a translucent ghost shows where the unit will appear).

## Towers

| Tower | HP | Range | Damage | Hit speed | Targets |
|---|---|---|---|---|---|
| Side tower | 1400 | 7 | 50 | 0.8 s | air + ground |
| Keep | 2400 | 7 | 60 | 1.0 s | air + ground |

## Cards

| Card | Emoji | Cost | Type | HP | Damage | Hit speed | Range | Speed (tiles/s) | Targets | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| Shieldwall Brute | 🛡️ | 5 | ground troop | 1800 | 120 | 1.5 s | melee (1) | 0.8 | buildings only | slow tank |
| Squire | 🗡️ | 2 | ground troop | 420 | 75 | 1.1 s | melee (1) | 1.2 | ground | cheap fighter |
| Goblin Mob | 👺 | 3 | 4 ground troops | 110 each | 40 | 1.0 s | melee (0.8) | 1.6 | ground | spawn in a small square |
| Longbow | 🏹 | 3 | ground troop | 300 | 70 | 1.2 s | 5.5 | 1.0 | air + ground | |
| Wyvern | 🐉 | 4 | air troop | 650 | 90 | 1.4 s | 2.5 | 1.2 | air + ground | flies over river |
| Fireball | 🔥 | 4 | spell | | 300 (100 to towers) | | radius 2.5 | travels 0.8 s from your keep | all in radius | |
| Frost Nova | ❄️ | 3 | spell | | 60 | | radius 3 | instant | all in radius | freezes for 2 s |
| Arrow Tower | 🗼 | 4 | building | 800 | 60 | 0.9 s | 6 | static | air + ground | loses HP over 30 s until it falls |

Troop AI: walk toward the nearest enemy target in range of sight (sight 5.5), otherwise down your lane toward the nearest enemy tower, using the bridge on your side of the arena. Buildings-only troops ignore troops. Units push each other apart a little so they don't stack.

## Room flow

1. Landing page: "Create room" or "Join with code", plus nickname (stored in localStorage).
2. Link format: `/r/ABCD`. Opening the link asks only for a nickname.
3. Lobby shows players in queue order. When 2 or more are present, the first two start after a 3 s countdown.
4. Everyone else spectates the live match (shown from the bottom player's view) and can send emotes.
5. After a match: 5 s result screen with crowns. Winner stays on. Loser goes to the back of the queue. On a draw, the champion stays and the challenger goes to the back. Next match starts automatically. No reloads.
6. A player who disconnects mid-match forfeits after 10 s if they don't reconnect. Reconnect uses a session token in localStorage.

## Emotes

😂 😡 👏 🔥 😭 and "GG". Tapping one floats it up over the arena with the sender's name, for everyone in the room. Rate limit: 1 per second per person.

## Networking

- Server sim at 20 ticks per second, deterministic from inputs. Broadcast a compact snapshot every tick.
- Client interpolates between the last two snapshots.
- Client sends only intents: `play {card, x, y}`, `emote {id}`, `join {name, token}`. The server validates cost, cycle, deploy zone, and rate.

## Done check for v1

Two phones (or two phone-sized browser windows) join one room by link. They play a full match to a result while a third window watches live. The winner stays on and the next player gets in without anyone reloading.
