# Blotties

One of you draws. Everyone else races to guess. A free draw-and-guess party game for desktop and Android, with no ads and no accounts.

![Drawing in Blotties on a desktop](docs/desktop.png)

## Download

| Device | File |
| --- | --- |
| Windows | [Installer](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Windows-Setup.exe) or [portable app](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Windows-Portable.exe) |
| Android 8 or newer | [APK](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Android.apk) |
| Linux | [AppImage](https://github.com/a-v-i-7/blotties/releases/latest/download/Blotties-Linux.AppImage) |

The apps are not signed with a paid developer certificate, so the first launch shows a warning:

- **Windows:** choose *More info*, then *Run anyway*.
- **Android:** allow your browser to install unknown apps when asked.
- **Linux:** make the file executable first, with `chmod +x Blotties-Linux.AppImage`.

A Mac version is still being tested and will be added later. There is no iPhone download, because Apple only allows installs through its own store.

## What's in it

- Public games with anyone, or private rooms for 2 to 20 players with a 6-letter code
- Practice against three bots, with no internet needed
- Room settings: drawing time, rounds, word choices, letter hints, player limit
- Normal, hidden and combination word modes, plus your own word lists
- Words in English, Spanish, French, German, Portuguese and Italian
- Brush, eraser, fill, undo, clear, 24 colours, two-colour mouse drawing, pen pressure, and shortcuts you can change
- Mute, vote to kick, kick and ban
- A character you build yourself, and a gallery of everyone's drawings that you can save

<img src="docs/phone.png" alt="Guessing in Blotties on a phone" width="280">

## Scoring

- **Guessing:** 60 points, plus up to 240 for speed (240 × the share of the turn that is left), plus 50, 30 or 15 for being the 1st, 2nd or 3rd to get it. Wrong guesses cost nothing.
- **Drawing:** 1.25 × the average of what the guessers earned, where a miss counts as 0. If nobody guesses, or the artist leaves, the artist gets nothing.
- **Two players:** you are a team, so the artist earns the same as the guesser.
- **Joining partway:** you start at 0 and can score straight away, but you don't affect that turn's artist.
- **Losing your connection:** rejoin the same game on the same device and your score comes back.
- **Winning:** the highest total after the last round. Equal scores share the place.

Points are rounded to the nearest 5. Every word mode scores the same.

## How players connect

By default, players connect to whoever opened the room. The free [PeerJS](https://peerjs.com) service introduces them, and they connect directly if their networks allow it. If not, the game switches to a relay by itself: public message brokers run by EMQX and HiveMQ. Everything sent through the relay is encrypted between the players, so the brokers can't read it. This means:

- The room closes if the person hosting leaves. In public games, everyone else is moved to a new room.
- If you host on a phone, keep Blotties open. Phones pause apps in the background.
- With a direct connection, the host can see the other player's IP address, as in any peer-to-peer game.
- The relay brokers are free public services with no guarantees. For a group that plays often, your own server is more dependable.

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
node scripts/bots-test.mjs             # play the bots offline
node scripts/doodle-sheet.mjs          # see everything the bots can draw
```

The rules live in `src/shared/engine.ts` and run unchanged on a player's device or on the server. Pushing a tag such as `v1.0.1` builds every app and publishes a release.

## Credits

Code is under the [MIT licence](LICENSE). The typefaces are Bagel Fat One and Figtree, both under the SIL Open Font License. Blotties is an independent game and is not connected to any other drawing game.
