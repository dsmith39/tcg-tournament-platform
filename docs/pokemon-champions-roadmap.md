# Pokémon Champions tools: what's built and what's next

Written 2026-12-25. The order is a recommendation. Nothing under "Next" is promised on the site.

## Built

| Tool | Path | What it does |
|---|---|---|
| Team Builder | `/champions/teams` | Legality for the current regulation, Speed order, type matchups, text import and export, share links |
| Damage Calculator | `/champions/damage` | Any two Pokémon, every attack ranked, sets loaded from saved teams |
| Speed Tiers | `/champions/speed` | Your Speed against every Pokémon, with Choice Scarf and Tailwind |
| Pokédex | `/champions/dex` | Pokémon, moves, items, and Abilities, searchable by who learns what |

## Next, in order

### 1. Preview Board
Team preview gives you 90 seconds. Tap in the six you're facing and see, against your saved team:
who's faster, what each of yours can knock out, what threatens you most, and a suggested four (or
three) to bring.
- **Why first:** it helps during a real battle, on the phone you're already holding.
- **Needs:** an assumption for sets you can't see. Start with fastest and strongest, and say so on
  screen. Common sets can replace that if tool 5 happens.
- **Size:** medium. The damage and Speed math already exist. The work is a very fast phone layout.

### 2. Stat Point Tuner
Ask for a goal ("survive Garchomp's Earthquake", "outspeed max Rillaboom") and get the fewest
points that do it, plus where the leftovers do the most good.
- **Why:** 66 points with 32 per stat is small enough to check every option exactly.
- **Size:** small. Runs the calculator in a loop.

### 3. Battle Log
Log the result, their six, who each side brought, and the lead. Shows your win rate by matchup, by
lead, and by Pokémon left at home, so a losing pattern is visible.
- **Why:** the site's Meta Tracker does this for decks, but Champions needs six and bring four.
- **Size:** medium. Saves in the browser first, like teams.

### 4. Training Cost Planner
Compare the set you have with the set you want and see the Victory Points it takes.
- **Known prices, seen in game 2026-12-24:** 250 a move, 500 a Stat Alignment. 5 a Stat Point fits
  what was charged. **The Ability price isn't confirmed.** Check it in the game before building.
- **Size:** small.

### 5. Meta Board
What's popular this week, with common sets and partners, one tap from the Damage Calculator.
- **Blocked on a source.** MunchStats has real in game ranks, but we'd need its owner's permission
  to republish them. Smogon publishes monthly Showdown stats, but that's the simulator and can lag
  a regulation. Ask MunchStats first.
- **Size:** medium, plus a regular refresh.

### 6. Regulation Checkup
When a regulation changes, list which saved teams broke, why, and close replacements.
- **When:** ready before Regulation M-D ends on March 3, 2027.
- **Size:** small. Legality already runs on every saved team.

### 7. Teams on your account
Save teams to a Duel Club login, use them on any device, and publish them like decklists.
- **Size:** medium. First piece that touches the API and DynamoDB.

### 8. Champions tournaments
Swiss and top cut for Champions, with a legality checked team locked at registration and optional
open team sheets.
- **Why last:** needs tool 7, and it changes live tournament code. It also fits the paid organizer
  tier, so ask organizers what they'd use before building it.
- **Size:** large.

## Keeping it current

At each new regulation (next one: March 3, 2027):

1. Add the new dates to `REGULATIONS` in `scripts/import-champions-data.js`.
2. Rebuild the calculator: `npm run champions:calc -- <folder of compiled calc>`.
3. Refresh the data: `npm run champions:import`.
4. Run `npm run test:champions`, then the browser tests.

If nobody does this, the section shows a warning that its regulation ended.

## Decisions for Dillon

- **Pokémon art.** There is none, on purpose: sprites belong to The Pokémon Company. Names and
  type colors carry the pages.
- **The homepage** still leads with Yu-Gi-Oh! tournaments. Champions has its own block below.
