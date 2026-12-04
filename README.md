# Technology Transactions Trainer

A single-user app that trains lawyers in technology-transactions judgement, in a browser or as a Mac app. A mentor, written by an AI model and built from an expert's reviewed habits, sets a scenario, asks one question at a time and gives feedback on your reasoning. The app has no server of its own; the only network calls go to the model provider you choose: Anthropic, with your own API key, or Ollama at `localhost:11434`, which runs models on your computer or in Ollama's cloud. OpenAI is not available in this build.

### How a session works

From Home, choose **Give me a scenario** for one picked for where you are, or **Bring my own** to work through a situation of your own. A session takes about ten minutes and has four stages: Frame, Analyze, Advise and Reflect.

![Home](screenshots/01-home.jpg)

**Bring my own.** Describe the situation in your own words. Before anything else, the mentor shows how it read your text, fact by fact, so you can correct it before you go on. Your text is sent to the model provider you chose.

![The mentor's reading of a situation brought by the learner](screenshots/02-bring-your-own.jpg)

**Frame: decide what to ask.** Before you advise, write up to three questions you would want answered, starting from Who, What, When, Where, Why or How. For each, note what you already know, or mark it as something you would need to find out.

![Frame](screenshots/03-frame.jpg)

**Analyze: three points.** The mentor takes you through three points, one question at a time. It reads what you actually wrote and asks the next question an expert would ask. Each point ends with the mentor's read: what you found, where it showed in your answer, and what an expert adds.

![The mentor's read of an answer](screenshots/04-analyze.jpg)

Stuck? **Nudge me** gives a hint, **Make it smaller** asks a smaller question, and **Show me** shows the reasoning. Help you ask for is counted in what the session records.

![A nudge](screenshots/05-help.jpg)

**Advise.** Choose who you are writing to (a business colleague, a supervising lawyer or a client) and write your advice in five sentences or fewer. The mentor responds to your draft, and you can revise it and send it again.

![Advise](screenshots/06-advise.jpg)

**Reflect.** Your session read back, what moved on your habit map, and a hypothetical the mentor proposes: one fact changes. Reply, and the mentor says which of your questions and habits the change bears on.

![Reflect: a hypothetical and the mentor's note on the reply](screenshots/07-reflect.jpg)

**The habit map.** Underneath the mentor is a map of habits: for each situation, the habits it calls for, in the order they matter. During a session, Watch it on the map shows the mentor's choices; afterwards you can replay them step by step. On the map, open any habit to read its card and the evidence from your own sessions. The map has Map, List and 3D views.

![Replaying the mentor's choices on the map](screenshots/08-replay.jpg)

![A habit and your evidence](screenshots/09-habit-map.jpg)

How the mentor was built is explained in the app, from the link on Home.

### The Mac app

Each release on the [releases page](https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer/releases) carries the Mac app as a disk image. The app checks for no updates; new versions appear on that page.

It needs macOS 13 or later on a Mac with Apple silicon. It does not run on an Intel Mac.

### Providers, as tested

Each provider below was taken through full sessions by scripted learners, not people: at each level, nine learners on the bundled scenario and nine on each of three scenarios the app wrote, and at each level one session on a scenario the learner brought and one teach-back try.

- **Anthropic, `claude-opus-5-5`:** tested at all three levels.
  - Guided: all 36 sessions completed, and the app could assess every reply.
  - Supported: all 9 sessions on the bundled scenario completed. Of the 27 on written scenarios, 25 were run and 24 completed; the test's own limits stopped the rest.
  - Independent: all 9 sessions on the bundled scenario, and all 27 on written scenarios, completed.
  - At each level, the session on a learner's own scenario completed, and the app could assess every reply.
- **Ollama, Gemma 4 31B (`gemma4:31b-mlx-bf16`), on an Apple M3 Ultra:** tested at all three levels.
  - Guided: all 36 sessions completed. On 4 answers the app could not assess the reply. The model had quoted a fact the scenario's colleague gave as if the learner had written it, and the app does not accept that.
  - Supported: all 9 sessions on the bundled scenario completed. Of the 27 on written scenarios, 26 completed; in the other, one call to the model failed.
  - Independent: all 9 sessions on the bundled scenario completed. Of the 27 on written scenarios, 26 completed; in the other, one call to the model failed.
  - At each level, the session on a learner's own scenario completed, and the app could assess every reply.
  - Ollama's memory use grew to about 360 GB over the Guided run, so this model may not suit a smaller computer.

Teach-back was run on a made history: the test raised a habit to Repeated itself, rather than the map offering it after real sessions. No try was taught on either model: the scripted answer never took up the case, so the reading did not credit it. The taught outcome has been seen only in the app's own tests, never on a model.

### Your key

- In the Mac app, your provider key is kept in your Mac's Keychain. The app's screens never hold it after you save it: the part of the app that runs on your Mac adds it to each request itself.
- In a browser there is no Keychain. Unless you choose Remember on this device, your key is kept in memory and is gone when the tab closes.
- If you choose Remember on this device, your key is stored in this browser, encrypted under a passphrase you set. Anyone who has this browser and your passphrase can read it.

## Run

### Before you start

You need git and Node.js 22 (tested with 22.18) with npm. Clone the repository, then work in its app/ folder:

```
git clone https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer.git
cd TechnologyTransactionsTrainer/app
```

From the `app/` folder:

```
npm install
npm run dev     # development server
npm run build   # production build
```

`npm run dev` serves the app at http://localhost:5173/. The first screen is the terms, which you accept before you reach the app.

### A key for development

In a browser, without Remember on this device, a reload asks for the key again. If you are developing the app and want to skip that, copy `app/.env.example` to `app/.env.local` and put your own key in it. `npm run dev` then keeps the key across reloads, still in memory and never in browser storage; set Anthropic up once in the app and it stays set up. `.env.local` is ignored by git. No build reads it: `npm run build` compiles in no key, and fails if `dist/` contains that key or anything shaped like one. The Mac app never uses the key from `.env.local`.

## Test

These commands also run from the `app/` folder.

```
npm test                # unit and component tests (Vitest, jsdom)
npx playwright install chromium webkit firefox   # once, for the end-to-end tests
npm run e2e             # end-to-end tests (Playwright: Chromium, and WebKit and Firefox for the tests run in every browser)
npm run build           # also runs the bundle check: fails if the bundle holds test code or an API key
```

`npm run e2e` builds the app with `VITE_E2E=1` into `dist-e2e/` (never `dist/`), which swaps in a scripted provider (replies from `e2e/scripts/`), serves it on port 4179 and drives it in a real browser. No model is called. A run takes about 8 minutes. It also serves a production build on port 4180, so both ports must be free. The privacy test fails if the page contacts any host other than its own. A normal `npm run build` contains neither the scripted provider nor the scripts; `npm run check:bundle` (run by `npm run build`) fails if it does, or if `dist/` has no built page or scripts to check.

## Licence

[CC BY-NC 4.0](LICENSE). Noncommercial use is free. To ask for a commercial licence, write to info@tucuxi.ai.

## Content status

The app is practice with an AI mentor built from an expert's reviewed habits. Its scenarios are invented or generated, and they may be wrong on the law. The mentor's reading of your answers has not yet been checked against an expert. Its feedback is written by an AI model and may be wrong. It is not legal advice.
