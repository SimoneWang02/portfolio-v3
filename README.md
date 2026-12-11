# mini-Simone

Hey! This is my personal site, and it comes with a tiny 3D me you can talk to.

**Say hi at [simonewang.dev](https://simonewang.dev)**

![Home page: a small 3D Simone in the middle, with a chat panel on the right](public/og-image.png)

## What's in here

- **A little 3D me.** He breathes, blinks, hops, waves and moves his mouth when he talks. Click on him and you might get a high-five.
- **A chat.** Ask him anything about me. If he doesn't know the answer, he sends me the question, and once I reply he'll know it next time.
- **What I'm listening to.** A Spotify card on the home page, and the chibi puts its headphones on while a song is playing. No judging, please.
- **What I've been shipping.** Under it, my GitHub contribution heatmap for the last few months, in the same shades as on my profile.
- **My experience and projects.** The usual portfolio stuff, with mini-me hanging out in the corner.

## How I made it

I directed and AI tools did the heavy lifting: Gemini for the 2D art, Tripo to turn it into a 3D model, and Claude Code for the code.

Under the hood it's React and Three.js on the front, Laravel on the back, and DeepSeek doing the talking. It all runs on one small server.

## Run it yourself

You'll need Node, PHP and Composer. Set things up once:

```sh
npm install
cd backend && composer setup
```

Add your DeepSeek key to `backend/.env` (the chat needs it), then start these in two terminals:

```sh
npm run dev                    # the site, on localhost:4200
cd backend && composer dev     # the chat
```

Want your own mini-you? Replace `persona.md` with a filled-in copy of `persona.example.md`.

The nerdier details live in [`backend/README.md`](backend/README.md) and [`deploy/README.md`](deploy/README.md).

## Say hi

Find me on [LinkedIn](https://www.linkedin.com/in/simonewang), or just ask mini-me. He's always up for a chat.
