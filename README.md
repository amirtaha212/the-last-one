# LAST LIGHT MULTIPLAYER

The machines took the world in 2089. You fight back.

Try START MISSION first, before you post it anywhere.
Open the game, make sure it loads, and play one job.
If it does not load, do not post it yet — tell Muse what you see.

## What is in this game

- A whole island to walk, run, jump and swim on
- 5 guns (pistol, SMG, rifle, shotgun, sniper) + a sword + a Greatsword
- 7 places in your bag (press 1-7 to change weapon)
- Robots with swords and shields. Bullets bounce off shields — hit them
  with your sword instead
- Player health and armor. Medkits heal you. Armor blocks damage.
- A short movie at the start (press SKIP to jump in). It has sound:
  a voice telling the story, people screaming and running, robots shooting.
- 10 kinds of jobs: open chests, fight robots, carry things for people,
  rescue people, find robot secrets, and more
- 10 people to help, like Rosa the Scout
- A giant boss robot, the Colossus, every 10th job
- A "Meet the Characters" button on the menu — it shows the Colossus,
  the robots and all the people, with what they do
- A map in the top-right corner, so you know where to go

## Single player and multiplayer — what is what

**Single player:** just you against the robots, on your own island.
Pick SINGLE PLAYER on the menu.

**Multiplayer (2 to 6 players):** pick MULTIPLAYER, pick how many
players will join, and the game shows you a 4-letter code.
Your friends type that code on their own computers and join the
same island. The host's computer runs the robots.
There are way more robots in multiplayer than in single player.

**Online World (exactly 3 players):** pick MULTIPLAYER, then ONLINE
WORLD. Three players do the jobs together.

**Talking in multiplayer:** there is a text chat on the side, and a
CALL button for voice. Voice is voice only — you hear each other,
you do not see each other. There is a voice bar that shows who is
talking. Press CALL again to hang up, and there is a mute button too.

**Accounts:** on the menu you can make a username and password.
Then the game saves your mission, health, armor, materials, guns,
inventory and where you stood. Log in with the same username and
password and it puts you back there.
Use a game-only password. Never use a password you use anywhere else.

## How to play it on your own computer

1. Open a terminal in this folder.
2. Type `npm start` and press Enter.
3. Open `http://localhost:3000` in Chrome.
4. Click START MISSION. Click the game to grab the mouse. Esc pauses.

Keys: WASD move · mouse look · Shift run · Space jump · Ctrl crouch ·
Click shoot / swing sword · E open chest / pick up · 1-7 change weapon ·
M sound on/off · F3 debug.

## How to put it on GitHub

1. Go to github.com and click New repository. Name it
   `last-light-multiplayer`. Keep it Public.
2. Click "uploading an existing file" and drop in ALL the files from
   this folder: `index.html`, `server.js`, `package.json`, `render.yaml`,
   `README.md`, `.gitignore`, and the whole `assets` folder.
   (Do NOT upload a `node_modules` folder — there isn't one.
   Do NOT upload `data.json` — it is not in this folder yet, and it
   must stay private, because it holds password safety data.)
3. Click Commit changes.

## How to put it on Render (so friends can open the link)

1. Go to render.com and sign in (you can sign in with GitHub).
2. Click New → Web Service. Pick your `last-light-multiplayer` repo.
3. Runtime: Node. Build Command: `npm install`. Start Command: `npm start`.
   (The `render.yaml` file in this folder already has these settings.)
4. Pick the Free plan. Click Create Web Service.
5. Wait a few minutes. Render gives you a link like
   `https://last-light-multiplayer-xxxx.onrender.com` — that is your game link.
6. Send that link to a friend. They open it, pick MULTIPLAYER, type
   your 4-letter code, and join your island.

Tip: a free Render link falls asleep when no one plays for a while.
The first person to open it may have to wait about a minute for it to
wake up. Just wait and refresh once.

## Google

Google will not show your link right away. A new link takes days or
weeks for Google to find, and searching "Last Light" shows lots of
other games too. The way friends find your game is the Render link
you send them — not Google search.

## Honest limits — please read this

This package was built from the exact game that runs in Muse, and
the server in `server.js` does the same jobs the Muse server does:
room codes, lobby, syncing players and robots, chat, voice signals,
and accounts with saved games.

What I tested here on my own computer:
- The server starts, the game page loads, and `/healthz` answers "ok".
- Making an account, logging in, and saving a game works.
- Making a room, joining it with the code, and reading the lobby works.
- Sending and reading chat works.

What I did NOT test, and cannot promise:
- Real multiplayer with two real players on two real computers.
  I only had one computer here.
- Real voice calls with two real microphones. The voice part is
  peer-to-peer between browsers, and it needs a microphone, HTTPS
  (Render gives you that), and Google's free STUN servers to connect.
  It may not work on some school or home networks.
- Playing the full game start to finish on Render. I tested the
  server and the actions, not a full play-through in a browser.
  So please try it yourself first, with a friend if you can.

Two more honest things:
- On Render's free plan, saved accounts and games live in a file
  called `data.json` on the Render computer. If Render restarts or
  the free service sleeps for a long time, that file can disappear
  and saved games can be lost. It is not a real database.
- Rooms disappear after 6 hours, and the game can be slow the first
  time it wakes up on the free plan.

## Files in this folder

- `index.html` — the game page
- `assets/` — the game itself (the 3D game and its look)
- `server.js` — the tiny server Render runs. It serves the game and
  answers the multiplayer, chat, voice and account actions.
- `package.json`, `render.yaml` — settings for Render
- `README.md` — this file
- `.gitignore` — tells GitHub not to upload `data.json`
