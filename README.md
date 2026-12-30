# Blotties

Party games for the whole room: draw and guess, Raja Mantri Chor Sipahi, tambola, Name Place Animal Thing and more. Free, for desktop and Android, with no ads and no accounts.

![Drawing in Blotties on a desktop](docs/desktop.png)

## Download

| Device | File |
| --- | --- |
| Windows | [Installer](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Windows-Setup.exe) or [portable app](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Windows-Portable.exe) |
| Mac with an Apple chip | [DMG](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-macOS-arm64.dmg) |
| Mac with an Intel chip | [DMG](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-macOS-x64.dmg) (untested) |
| Android 8 or newer | [APK](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Android.apk) |
| Linux | [AppImage](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Linux.AppImage) |

The apps are not signed with a paid developer certificate, so the first launch shows a warning:

- **Windows:** choose *More info*, then *Run anyway*.
- **Mac:** try to open the app once, then go to *System Settings → Privacy & Security* and choose *Open Anyway*.
- **Android:** allow your browser to install unknown apps when asked.
- **Linux:** make the file executable first, with `chmod +x Blotties-Linux.AppImage`.

The Intel Mac version is built with every release, but nobody has tried it on an Intel Mac yet. If it doesn't work, please [open an issue](https://github.com/a-v-i-7/blotties/issues). Mac files can appear a few minutes after the others in a new release.

There is no iPhone download, because Apple only allows installs through its own store.

## The games

Open a private room, and the owner picks what to play. Anyone else can ask for a different one. The room keeps a table of who won what until it closes.

![A room ready to start, picking a game, a secret chit and Blot Housie](docs/games.png)

| Game | Players | How it goes |
| --- | --- | --- |
| **Draw and Guess** | 2 to 20 | One draws, the rest guess. Draw everyday words, your own words, or Indian films. |
| **Letter Dash** | 2 to 20 | Name, Place, Animal, Thing. One letter, four boxes, one clock. |
| **Blot Housie** | 2 to 20 | Tambola with tickets on your phones. Early five, three lines and full house. |
| **Chit Box** | 2 to 20 | The app deals secret chits, and you play out loud in the same room or on a call. |

Chit Box has five games in it: **Raja Mantri Chor Sipahi** and **Thirudan Police** (3 to 10 players), **Dumb Charades** (4 to 20, in two teams), **Find the Spy** (3 to 12), and **Make your own**, where you type the chits. The points in the first two can be changed.

You can play Chit Box in two ways: everyone looks at their own phone, or you **pass one phone around**. One phone needs no room and no internet, and starts from the home screen. A chit shows its words only while you hold it down, and opens only once. The phone lists which chits have been opened, so if someone looked at yours, you can ask for a new deal.

Everyone needs version 1.1 for the new games. Friends on 1.0 can still join the room, chat, and play Draw and Guess.

## What's in it

- Public drawing games with anyone, or private rooms for 2 to 20 players with a 6-letter code
- Practice against three bots, with no internet needed
- 341 Indian film names in Hindi, Tamil, Telugu, Malayalam, Kannada, Bengali and Marathi, for drawing and for charades
- Drawing settings: drawing time, rounds, word choices, letter hints, player limit
- Normal, hidden and combination word modes, plus your own word lists
- Words in English, Spanish, French, German, Portuguese and Italian
- Brush, eraser, fill, undo, clear, 24 colours, two-colour mouse drawing, pen pressure, and shortcuts you can change
- Mute, vote to kick, kick and ban
- A character you build yourself, and a gallery of everyone's drawings that you can save

<img src="docs/phone.png" alt="Guessing in Blotties on a phone" width="280">

## Scoring

### Draw and Guess

- **Guessing:** 60 points, plus up to 240 for speed (240 × the share of the turn that is left), plus 50, 30 or 15 for being the 1st, 2nd or 3rd to get it. Wrong guesses cost nothing.
- **Drawing:** 1.25 × the average of what the guessers earned, where a miss counts as 0, plus 50 if everyone gets it. If nobody guesses, or the artist leaves, the artist gets nothing.
- **Two players:** you are a team, so the artist earns the same as the guesser.
- **Joining partway:** you start at 0 and can score straight away, but you don't affect that turn's artist.
- **Losing your connection:** rejoin the same game on the same device and your score comes back.
- **Winning:** the highest total after the last round. Equal scores share the place.

Points are rounded to the nearest 5. Every word mode scores the same.

### The other games

- **Letter Dash:** 10 points for an answer nobody else wrote, 5 for one that someone else wrote too, 0 for an empty or wrong one. An answer is out if more than half of the other players say No.
- **Blot Housie:** early five 30, each line 40, full house 100. Everyone who claims before the next number shares the prize. A wrong claim costs nothing, but you wait for the next number. You can still get a ticket until the 11th number is called. If you came in after the start and leave, that ticket is gone.
- **Raja Mantri Chor Sipahi, Thirudan Police:** each chit is worth its points. If the Mantri or Police accuses the wrong person, their points go to the one who got away.
- **Dumb Charades:** 10 points for the team when they get the film.
- **Find the Spy:** 10 points for everyone else if the spy is caught, 30 for the spy if not. A tied vote lets the spy go.

## How players connect

By default, players connect to whoever opened the room. The free [PeerJS](https://peerjs.com) service introduces them, and they connect directly if their networks allow it. If not, the game switches to a relay by itself: public message brokers run by EMQX and HiveMQ. It uses both at once, over three connections, because each of them sometimes stalls. Everything sent through the relay is encrypted between the players, so the brokers can't read it. While you play through the relay, the game keeps trying for a direct connection and switches over if it finds one. This means:

- Who hosts matters, because everyone connects to them. *Settings → Check my connection* tells you if you're a good host. If you aren't, let a friend whose check says "Good host" open the room.
- The room closes if the person hosting leaves. In public games, everyone else is moved to a new room.
- If you host on a phone, keep Blotties open. Phones pause apps in the background.
- If your connection drops, the game gets you back into the room by itself, with your score.
- The relay is slower than a direct connection: drawings show up about a third of a second late when it runs well.
- The relay brokers are free public services with no guarantees. For a group that plays often, your own server is more dependable.

### Privacy

There are no accounts, ads or analytics. Your name, character and settings are stored on your device. When you play online:

- **Whoever hosts the room** gets your name, character, chat, drawings, and a random id that is different for every room. In **Play with anyone**, the host is a stranger.
- **With a direct connection**, you and the host can see each other's IP address. Players who aren't hosting don't see each other's.
- **PeerJS** sees your IP address and the room code. **Google and Cloudflare** see your IP address when phones look for a direct route.
- **EMQX and HiveMQ**, the relay brokers, see your IP address and encrypted messages.
- **A room code is the only lock on a private room.** Someone who gets the code, or who watches the brokers and spends a lot of computing power on it, could join. They would show up in the player list, and the owner can ban them.
- **The host's device runs the game**, so a host with a modified app could cheat. Bans can be avoided by reinstalling. Use your own server if this matters to you.

### Running your own server

A server keeps rooms open when people leave, and avoids direct connections. It needs Node 22.18 or newer:

```
npm ci
npm run build
npm run server
```

It listens on port 3111, or on `PORT` if that is set, and also serves the game as a web page. Put it behind HTTPS, then have every player enter its `wss://` address in Settings.

## Development

```
npm ci
npm run dev                            # run in a browser
npm run desktop                        # run as a desktop app
npm test                               # game rules and server tests
npm run build
node scripts/playtest.mjs server       # play full games in real browsers
node scripts/playtest.mjs p2p
node scripts/playtest.mjs relay        # with every direct connection blocked
node scripts/route-test.mjs            # switch from the relay to a direct connection mid-drawing
node scripts/three-test.mjs            # three players on the relay, and one drops out and comes back
node scripts/host-check-test.mjs       # the advice on who should host, on four kinds of network
node scripts/eight-test.mjs wifi       # eight players on one network; also: isolated, mixed
node scripts/bots-test.mjs             # play the bots offline
node scripts/games-test.mjs            # play the other games on four screens; NET=p2p hosts the room in a browser
node scripts/local-test.mjs            # pass one phone around, and try to see a chit twice
node scripts/old-app-test.mjs          # 1.0.3 and this version in the same room
node scripts/iphone-test.mjs           # two iPhones, a phone and a computer in one room, with Safari's engine
node scripts/doodle-sheet.mjs          # see everything the bots can draw
node scripts/attack-test.mjs           # try to take over someone's room
npm run android:test                   # build the app and play it on two virtual Android phones
npm run android:four                   # four devices, three rounds: two virtual phones and two browsers, each connected differently
```

To run the game, bot, local and server tests in Safari's engine, download it once with `npx playwright-core install webkit` (set `PLAYWRIGHT_SKIP_BROWSER_GC=1` first, or it may remove browsers that other tools installed) and set `ENGINE=webkit`.

`android:test` needs JDK 21, and an Android SDK with platform 37, build-tools 36, the emulator and the `android-34` `google_apis` `x86_64` image. Set `JAVA_HOME` and `ANDROID_HOME`, or put them in `~/AndroidTools` as `jdk-21` and `sdk`. On Windows, run it from Git Bash.

The room is in `src/shared/engine.ts` and each game's rules are in `src/shared/games/`. They run unchanged on a player's device or on the server. Pushing a tag such as `v1.0.1` builds every app and publishes a release.

## Credits

Code is under the [MIT licence](LICENSE). The typefaces are Bagel Fat One and Figtree, both under the SIL Open Font License. Film names come from [Wikidata](https://www.wikidata.org) (CC0). Blotties is an independent game and is not connected to any other drawing game.
