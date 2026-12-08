# Technology Transactions Trainer

A single-user app that trains lawyers in technology-transactions judgement, in a browser or as a Mac app. A mentor, written by an AI model and built from an expert's reviewed habits, sets a scenario, asks one question at a time and gives feedback on your reasoning. It can also coach you through a draft agreement, a product document or a question of your own. The app has no server of its own; the only network calls go to the model provider you choose: Anthropic, with your own API key, or Ollama at `localhost:11434`, which runs models on your computer or in Ollama's cloud. OpenAI is not available in this build.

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

### Working through your own draft or question

From Home, **Work through my draft or question** takes a draft agreement or a product document (such as a PRD, a product spec, or a project or launch plan) as a PDF or a Word (.docx) file, or a product question you type. You make the calls, and the mentor coaches each one. A triage takes about 30 to 60 minutes and is saved as you go.

- The file is read on your device, and the file itself is never sent. A scanned PDF, a file locked with a password, or an older .doc file is turned away, with nothing stored or sent.
- Before a document's text is first sent, the app shows a notice naming the provider and the model it will go to, and shows it again if either has changed before anything more is sent. Its text then goes to that provider a part at a time as you work through it. A typed question shows the same notice as **Bring my own**.

![The notice before a document is sent](screenshots/10-notice.jpg)

- You check the mentor's reading of what you brought, set the context, sweep it for issues, and sort them: for each issue, your call (on an agreement: fight, trade, accept or let go) and your reason. The mentor may press you on a call; it never makes one for you.

![The mentor's reading of a draft agreement, to check and correct](screenshots/11-reading.jpg)

![Setting the context: leverage, what the business needs, what is at stake](screenshots/12-context.jpg)

![A call on an agreement's issue, its reason, and the mentor's press](screenshots/13-sort-press.jpg)

A product document is read for the product before the law: what it does, how data moves through it, who uses it and what the team is trying to achieve, each in the document's own words.

![A product document's context, in its own words](screenshots/14-product-context.jpg)

![The mentor pressing a call on a product document's issue](screenshots/15-product-press.jpg)

- **Go deep on this issue** turns an issue into an Analyze and Advise session of its own.
- Your issues list exports as Markdown or as Word. It records your own calls, and it says that it is not legal advice.
- **Delete this triage**, on Home or when you look back on the triage at its end, removes the document, the triage, its issues list and any depth session started from it from your device. It does not reach anything already sent to your provider, or any copy of the issues list you exported.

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

Reviewing a draft, a product document or a question was tested separately, with one scripted learner for each kind at each level (Guided, Supported, Independent), so nine runs on each provider. Each run goes from the app's reading of what was brought, through the sweep for issues, to the press on the learner's calls. A reply the app cannot use is asked for again. In these runs, one that still could not be used was counted as a reply the app could not assess. The product document was a made one with four known silences. These are not the same runs as the session results above.

- **Anthropic, `claude-opus-5-5`:** all 9 runs completed. No reply was one the app could not assess, and no check was broken.
  - Guided: a draft, a product document and a question all completed, with no re-asks.
  - Supported: all 3 completed. The draft needed 2 re-asks; the app asked again for a sweep reply, and the record gives no further reason.
  - Independent: all 3 completed. The draft needed 1 re-ask, for the same reason.
  - Product documents: at each level the run found 2 of the 4 known silences (what data is stored, and notice and permission) and missed the other 2 (whether data is shared, and consent to messages).
- **Ollama's cloud service, Gemma 4 31B (`gemma4:31b`):** this is not the M3 Ultra build named in the session results; it ran through Ollama's cloud service. 8 of 9 runs completed, with 7 re-asks in all and 2 replies the app could not assess.
  - Guided: the draft and the product document completed with no re-asks. The question completed with 4 re-asks: 2 where the model's reading of the question could not be used, and 2 where a press reply was asked for again, with no further reason in the record. The follow-up reply for one press then did not use the consideration's own words, so the guard caught it. The app could not assess that reply, and the run records one broken check.
  - Supported: the draft and the product document completed with no re-asks. The question did not complete. The model's reading of the question could not be used 3 times: it wrote its question words capitalised ("How", "What"), where the app accepts only lowercase ones. After 2 re-asks the run stopped, and the app could not read the question.
  - Independent: all 3 completed. The question needed 1 re-ask, because the model's reading could not be used.
  - Product documents: at each level the run found all 4 of the 4 known silences.
- Each run named further silences in the product document that the test did not grade: 10 on Anthropic and 11 on Gemma 4 31B. None is counted as found or missed.
- Apart from the one broken check above, no run broke a check, and no press was caught by a guard as stating a finding or proposing the alternative.

These runs came before a change to how the app decides a product document has answered a question. A passage now counts as an answer only if it states the answer in full. If the model's account of it drops a word that limits or negates it, the question stays open. The step that finds silences was then measured on its own, ten times per provider on each of two made product documents. The second document was held out from the work on the change. Its list of open questions, and of questions the document answers, was settled before the runs. The step is the same at every level, so these counts hold for Guided, Supported and Independent alike. Results after the change:

- **Anthropic, `claude-opus-5-5`:**
  - First document: found 50 of 50 known silences (5 in each of 10 runs). It left its one answered question open in 0 of 10 runs.
  - Held-out document: found 64 of 80. It left an answered question open 2 times in 30, both times because the app could not trace the model's account of the passage back to its words.
- **Ollama's cloud service, Gemma 4 31B (`gemma4:31b`):**
  - First document: found 50 of 50 known silences, and left its one answered question open in 0 of 10 runs.
  - Held-out document: found 63 of 80. It left an answered question open 8 times in 30, each time because the model's account of a passage dropped the word "only", so the app treated the answer as partial.
- **The found counts are a floor.** Each run also named questions that neither list held. All 14 of them, across both documents, were then judged as real gaps, so these runs found more than the counts show. Later runs are graded on lists that include them.
- **Limits of these figures:**
  - Ollama's cloud service did not honour the seed the test sent, so its runs are independent samples, not repeats.
  - Neither document has an answer spread over several passages, or a passage with several limiting words, so those cases are untested.
  - An answer whose parts sit in different parts of a long document is not combined, and that question stays open.
  - A passage that sets one thing against another with "but" may leave its question open when it does answer it. That cost on real drafts is not measured.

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

`npm run e2e` builds the app with `VITE_E2E=1` into `dist-e2e/` (never `dist/`), which swaps in a scripted provider (replies from `e2e/scripts/`), serves it on port 4179 and drives it in a real browser. No model is called. A run takes about 10 minutes. It also serves a production build on port 4180, so both ports must be free. The privacy test fails if the page contacts any host other than its own. A normal `npm run build` contains neither the scripted provider nor the scripts; `npm run check:bundle` (run by `npm run build`) fails if it does, or if `dist/` has no built page or scripts to check.

## Licence

[CC BY-NC 4.0](LICENSE). Noncommercial use is free. To ask for a commercial licence, write to info@tucuxi.ai.

## Content status

The app is practice with an AI mentor built from an expert's reviewed habits. Its scenarios are invented or generated, and they may be wrong on the law. The mentor's reading of your answers has not yet been checked against an expert. Its feedback is written by an AI model and may be wrong. When you work through your own draft or question, the mentor's sweep may miss issues, and its reading and coaching may be wrong; the calls are yours. It is not legal advice.
