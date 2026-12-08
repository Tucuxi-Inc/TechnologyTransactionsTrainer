// The Privacy notice (M4 Task 7). Approved by the lead as counsel, 2026-12-02: P1 to P20, word for word. Every sentence must stay
// true of the code: if the app ever collects or sends anything this notice does not say, the notice is wrong and must change first,
// with `approvedOn` back to null until the lead marks it. The one source of the text, as terms.ts is (Task 8 renders it to
// legal/*.md). 2026-12-07: uploads, triages and issues lists, and the upload notice, in the lead's words, approved as written.
// A paragraph that holds a list gives its items on lines of their own, each starting "\n- ", after its opening words.
import type { LegalSection } from './terms';

export const PRIVACY: { approvedOn: string | null; sections: LegalSection[] } = {
  approvedOn: '2026-12-07',
  sections: [
    {
      heading: 'In short',
      paragraphs: [
        'Tucuxi does not collect personal information from you through this app. The app has no account, no sign-in, no advertising, no analytics, no crash reporting and no tracking, and it does not report back to Tucuxi.',
      ],
    },
    {
      heading: 'What stays on your device',
      paragraphs: [
        "The app keeps on your own device what it needs to work the next time:\n- your settings;\n- which provider and model you chose;\n- your support level and its history;\n- your sessions (what you wrote, what the mentor wrote, how each point ended, and the mentor's readings of your answers);\n- the evidence on your habit map, and your teach-back tries;\n- scenarios you brought yourself;\n- documents you upload, the text read from them, your triages and their issues lists;\n- a copy of the cards a finished session used, so it opens without the internet;\n- which version of these terms you agreed to, and when.",
        'None of this is sent to Tucuxi.',
        '**Export** saves all of it to a file wherever you choose, uploaded documents included. **Import** restores it from such a file. **Erase everything** removes it from the app, along with your key.',
      ],
    },
    {
      heading: 'Your key',
      paragraphs: [
        "In the Mac app, your provider key is kept in your Mac's Keychain. The app's screens never hold it after you save it: the part of the app that runs on your Mac adds it to each request itself.",
        'In a browser there is no Keychain. Unless you choose Remember on this device, your key is kept in memory and is gone when the tab closes.',
        'If you choose Remember on this device, your key is stored in this browser, encrypted under a passphrase you set. Anyone who has this browser and your passphrase can read it.',
      ],
    },
    {
      heading: 'What leaves your device',
      paragraphs: [
        'Nothing leaves your device until you choose a provider. The practice sample at the start is scripted and sends nothing.',
        'Once you choose a provider, what the mentor needs is sent only to that provider: the scenario, your answers, your explanations, scenarios you bring yourself, and the text of documents and questions you bring to work through. It goes under that provider\'s terms and privacy policy. Tucuxi does not receive it.',
        "With Anthropic, it goes to Anthropic's service.",
        "With Ollama, it goes to the Ollama program on this computer. If you choose one of Ollama's cloud models, Ollama sends it on to Ollama's cloud, and the app says which kind of model you picked.",
        'Before a scenario you bring yourself is sent, the app shows a notice each time, naming the provider it will go to. A document you upload is read on your device, and its file is never sent. Before its text is first sent, the app shows a notice naming the provider and the model, and shows it again if either has changed before anything more is sent.',
        'The app does not remove names or details from what you write. What you send is up to you.',
      ],
    },
    {
      heading: 'What else the app does not do',
      paragraphs: [
        'The app loads no fonts, scripts or images from other sites, and checks for no updates.',
        'In the Mac app, the link to the releases page and the link to the Public Reasoning Mapper open in your browser only when you press them.',
      ],
    },
    {
      heading: 'If you use the app on a website',
      paragraphs: [
        'Any website, to send you its pages, receives the internet address and browser details of the device asking for them. The company hosting the site may keep ordinary server logs of that. The app itself adds nothing to this, and Tucuxi does not use it to identify you.',
        'The Mac app runs on your Mac and does not contact Tucuxi at all.',
      ],
    },
    {
      heading: 'Age',
      paragraphs: [
        'The app is for people 18 or older. Tucuxi does not knowingly collect personal information from anyone, of any age.',
      ],
    },
    {
      heading: 'Changes, and how to reach Tucuxi',
      paragraphs: ['If this notice changes, the new one will be shown here with its date.', 'Questions about it can be sent to kevin@tucuxi.ai.'],
    },
  ],
};
