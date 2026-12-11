# Keepbreaker research: lane battlers, stars, and friend-group fun

Date: 2026-12-10. Method: web searches and search summaries only. I did not open most pages in full. Key numbers need a check against the live game before we copy them. Sources are listed next to each fact.

## Clash Royale breakdown

**Match shape.** One player against one. Each side has three towers: a king tower and two princess towers. Source: https://clash.world/guides/clash-royale-battle-rules-towers-elixir-and-overtime/

**Crowns.** Each princess tower gives 1 crown. The king tower gives 3 crowns and ends the match on the spot. Source: https://clash.world/guides/clash-royale-battle-rules-towers-elixir-and-overtime/

**King tower activation.** The king tower wakes up when a princess tower falls, or when the king tower itself takes damage. It needs a few seconds before its first shot. Source: https://clashest.com/mechanics

**Elixir.** Start at 5, cap at 10, about 1 point every 2.8 seconds. One source says the start is 6. Most sources say 5. Source: https://deckai.app/wiki/mechanics/how-a-match-works

**Elixir speed-up.** Regen doubles in the last minute of regular time. It doubles in the first minute of overtime and triples in the second. Source: https://www.elixirdeck.org/en/guides/match-phases.html

**Regular time.** Three minutes. Sources disagree on the exact timing. One older guide says one minute of overtime. Sources: https://clash.world/guides/clash-royale-battle-rules-towers-elixir-and-overtime/ and https://www.elixirdeck.org/en/guides/match-phases.html

**Overtime.** If crowns are tied, the match goes to sudden death. The first tower to fall wins. Overtime lasts up to two minutes. Source: https://www.elixirdeck.org/en/guides/match-phases.html

**Tiebreaker.** If no tower falls in overtime, the game clears troops. All towers lose health until one falls. The tower with less health loses. Equal health is a draw. Source: https://clash.world/guides/clash-royale-battle-rules-towers-elixir-and-overtime/

**Hand.** Four cards in hand plus one next card. Source: https://clashest.com/mechanics

**Why this matters for Keepbreaker.** Our spec copies the shape (three towers, crowns, overtime) but not the exact numbers. Our keep is worth 3 crowns and ends the match. Our overtime is 30 seconds with double energy, not two minutes. Our total time is 2:30. The spec is already different enough.

## Comparison table of the other games

| Game | Core loop | Win condition | Time limit | Stars, crowns, or score | Solo or PvP | What players praise | Sources |
|---|---|---|---|---|---|---|---|
| Clash Royale | Deploy cards on lanes, push into towers | Destroy king tower, or more crowns at time out | About 3 min plus overtime | Crowns (1 per princess, 3 for king). Trophies for ladder | PvP ladder. Some solo challenges | Short, fast matches. Easy to start | https://clash.world/guides/clash-royale-battle-rules-towers-elixir-and-overtime/ and https://www.macworld.com/article/228266/clash-royale-is-even-more-addictive-than-clash-of-clans.html |
| Clash of Clans | Build a base, attack others' bases | Destroy the base | Attacks run at most 3 min | 3 stars: 50% destruction, or the town hall, then 100% for the third star. Clan war ties go to destruction % | Mostly PvP attacks. Clan wars. PvE events | Base building, clan social play | https://gbtimes.com/gaming/how-are-stars-calculated-in-clash-of-clans/?doing_wp_cron=1745200527.1254069805145263671875 and https://clashofclans.fandom.com/f/p/3203728169500955403 |
| Brawl Stars | Pick brawler, play a mode | Mode-specific. Gem Grab: hold 10 gems for 15 s. Brawl Ball: two goals | Short matches | Trophies per brawler. Ranked points. Star Points (may be outdated) | Mostly PvP. Some PvE | Mode variety, fast play | https://brawls.wiki/game-modes/ and https://en.wikipedia.org/wiki/Brawl_Stars |
| Rush Royale | Place towers, merge them, survive waves | PvP: monsters sent to the enemy castle. Co-op: survive | PvP round about 2 min (source from around 2021) | Cups for PvP ranking | PvP and co-op PvE | Tower defense plus card twist | https://en.wikipedia.org/wiki/Rush_Royale and https://my.games/play/rush_royale |
| Castle Crush | Play units on three lanes with mana | Destroy enemy castle HP to zero | Overtime exists, points drain | Win or lose. Overtime scoring | PvP | Reviewer says it borrows Clash Royale ideas and is not original | https://lunarnebula.com/gaming-tips-and-tricks-43-castle-crush-review-and-5-tips/ |
| Minion Masters | Play minions on two lanes, cycle a 10-card deck | Destroy the enemy master tower | 2 to 4 min typical | XP from holding the middle bridges unlocks abilities | Solo, team, draft, and rotating modes | Fast, tower rush | https://minireview.io/tower-rush/minion-masters |
| Warcraft Rumble | Tap to send troops into lanes | Destroy the enemy headquarters | Varies by mode | Stars and rarity upgrades for units. PvP uses Honor | Mostly PvE campaign. PvP seasons | Campaign and dungeons | https://wowpedia.fandom.com/wiki/Warcraft_Rumble and https://apps.apple.com/us/app/warcraft-rumble/id1600575058?see-all=reviews |
| Plants vs Zombies | Place plants to stop waves | Beat the level | Varies | Stars differ by version. In one Chinese version, normal mode gives 1 star and hard mode gives 2 more. Ranked Heroes uses stars as league points | Solo. Heroes is PvP | Not checked | https://plantsvszombies.fandom.com/wiki/Star_(item) and https://www.playbite.com/q/how-do-you-get-stars-in-plants-vs-zombies-2 |
| Kingdom Rush | Build towers on a path, stop waves | Survive waves with lives left | Varies | 3 stars by lives left. Heroic and Iron challenge add 1 star each | Solo | Stars buy upgrades in early games | https://kingdomrushtd.fandom.com/wiki/Star and https://kingdomrushtd.fandom.com/wiki/Campaign |
| Legends of Runeterra | Build deck, play card battles | Win the game | No clock in the sources | Ranks Iron to Master through LP. Expeditions: 7 wins, no more than 2 losses in a row | PvP ranked. Solo vs AI | Generous progression, fair ranked | https://www.pcgamer.com/legends-of-runeterra-review/ and https://www.toomuchgaming.net/blog-news/legends-of-runeterra-review-how-generous-of-you |

Notes on the table:
- Plants vs Zombies sources were messy. One result was a wiki for a different game. Treat that row as a gap.
- Legends of Runeterra sources disagree on the number of rank tiers. Some say 7. One says 8.
- Brawl Stars star points come from an undated guide. Treat it as unverified.

## What makes these addictive

**Short matches.** Matches last a few minutes. A loss feels cheap, so players want a rematch. Sources: https://www.gamedeveloper.com/design/three-days-with-clash-royale and https://www.deconstructoroffun.com/blog//2016/02/clash-royale-next-billion-dollar-game.html

**Fast start.** The app opens and starts a match in seconds. Source: https://www.deconstructoroffun.com/blog//2016/02/clash-royale-next-billion-dollar-game.html

**Timed chests.** Chests take hours to open, and only a few can be held. That makes players come back. Source: http://tobolds.blogspot.com/2016/03/clash-royale-sucks.html (2016 launch rules, may be outdated)

**Trophies.** Trophies go up on a win and down on a loss. That gives each match high stakes. Source: https://www.macworld.com/article/228266/clash-royale-is-even-more-addictive-than-clash-of-clans.html

**Clear counters.** Every card has a counter. That gives depth without long matches. Source: https://arxiv.org/pdf/2012.12186

**Shared stakes.** Stars, crowns, and rank give each match a visible goal beyond the result. Kingdom Rush uses this with lives-based stars. Source: https://kingdomrushtd.fandom.com/wiki/Star

**Ranked ladders.** Ranks and LP keep players climbing. Source: https://www.metabomb.net/legends-of-runeterra/gameplay-guides/legends-of-runeterra-ranked-mode-guide

## What frustrates players

**Pay to win.** Critics call the game pay to win. Sources: https://en.wikipedia.org/wiki/Clash_Royale and http://tobolds.blogspot.com/2016/03/clash-royale-sucks.html (2016 opinion piece)

**Progression that feels slow without money.** Reviewers say progress stalls without spending. Source: https://vortexgaming.io/en/postdetail/597855

**Same format for years.** A 2024 critic says every match is the same three-minute tower race. Source: https://medium.com/@cly11204/why-clash-royale-is-losing-players-a-ux-breakdown-of-frustration-fatigue-and-falling-retention-0c597f46abab

**Deck lottery.** Some Steam users say random draft decks decide the match more than skill. Source: https://steamcommunity.com/app/489520/reviews/?browsefilter=toprated

**Lane jams.** One reviewer says two lanes cause units to clog. Source: https://minireview.io/tower-rush/minion-masters

**Paying for strength.** A reviewer warns that paying players crush free players at higher levels. Source: https://lunarnebula.com/gaming-tips-and-tricks-43-castle-crush-review-and-5-tips/

**Modes unlock too early.** A critic says the game shows modes before players are ready for them. Source: https://www.deconstructoroffun.com/blog/2023/10/29/deconstructing-warcraft-rumble

**Microtransactions.** Several App Store and Steam reviews complain about them. Sources: https://apps.apple.com/us/app/warcraft-rumble/id1600575058?see-all=reviews and https://minireview.io/tower-rush/minion-masters

## Ideas ranked for a friends-only game

Effort scale: small is under a day. Medium is a few days. Large is a week or more.

Ideas marked "spec" touch a locked decision in `.scratch/keepbreaker/spec.md`. Those need your OK first.

1. **Room scoreboard with streaks.** Track wins, crowns, and win streaks for the room in the lobby. Effort: small. Why: it gives the group a reason to keep playing after each match.
2. **Per-match star goals.** Each match shows 2 or 3 goals. Examples: win with 3 crowns, win without losing a side tower, win before 1:30. Score them on the result screen only. Effort: small. Why: borrows the star idea from Kingdom Rush. Adds replay goals without changing the rules. Sources: https://kingdomrushtd.fandom.com/wiki/Star
3. **Host-chosen room modifier.** The host picks one rule for the next match: double energy, no spells, or faster towers. Off by default. Effort: small. Why: borrows the rotating modifiers from Warcraft Rumble and Mayhem mode in Minion Masters. Sources: https://wowpedia.fandom.com/wiki/Warcraft_Rumble and https://civenge.com/minion-masters-game-guide/
4. **Replays from the input log.** The server already runs the same sim from inputs (spec). Save the input list for each match. Playback runs the same sim again. Effort: medium. Why: cheap to build because the sim is deterministic. Friends can rewatch disputed moments.
5. **Best-of-three rivalry.** When the same two players meet twice in a row, offer a best-of-three. Effort: small. Why: the spec's winner-stays flow already repeats matches. A series gives the rematch a clear end. Spec: changes the room flow, so it needs your OK.
6. **Handicap option.** A room setting gives the weaker player +1 starting energy or a small tower HP bonus. Off by default. Effort: small. Why: the friend group has mixed skill. This keeps matches close without a bot. No source found. This is my suggestion.
7. **Spectator predictions.** Spectators pick the winner before each match. Correct picks earn points on the room scoreboard. Effort: medium. Why: gives the watchers a job while they wait in the queue. No source found. This is my suggestion.
8. **Draft mode.** Each player picks 8 cards from a pool of 12 before the match. Effort: medium. Why: Minion Masters and Rush Royale both use drafts. Spec: conflicts with the locked decision that everyone has all 8 cards and one fixed deck. Needs your OK.
9. **Persistent room ladder.** Keep a list of nicknames and wins across sessions in the Durable Object. Effort: medium. Why: a long-running record gives the group something to chase. Spec: the spec has no accounts, but nicknames already exist, so this only adds storage.
10. **Daily rotating modifier.** The same modifier for everyone in a room each day, chosen from a list by date. Effort: small. Why: borrows the rotating modes idea. Gives a reason to open the room again. Sources: https://wowpedia.fandom.com/wiki/Warcraft_Rumble

Not ranked here, but worth noting: 2v2, brackets, and bots are later versions. The spec already puts them out of scope.

## Gaps

- Most facts come from search summaries. I opened few full pages. Check the Clash Royale numbers against the live game before tuning our own.
- Plants vs Zombies and Brawl Stars star rules are unclear. Search again before using them.
- Clash Royale chest and progression data is from 2016 to 2024 sources. The game has changed since.
- Warcraft Rumble, Minion Masters, and Legends of Runeterra sources are mostly from launch years.
