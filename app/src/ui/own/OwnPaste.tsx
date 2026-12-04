import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { OWN_TEXT_MAX } from '@/content/schema';
import { OWN_TEXT_MIN, vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { OWN_READ_MIN_WORDS, wordCount } from '@/engine/own/read';
import {
  ANTHROPIC_NOTICE,
  OLLAMA_CHOICE_NOTICE,
  OLLAMA_CLOUD_NOTICE,
  OLLAMA_LOCAL_NOTICE,
} from '@/legal/provider-notice';
import type { Provider } from '@/provider/types';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { PROVIDER_NAME, SendNotice, type Confirmed } from '@/ui/own/SendNotice';
import { CharCounter, PRIMARY, QUIET } from '@/ui/session/parts';

export const OWN_INTRO = 'Describe a situation you are facing or have seen. The mentor will help you think it through. It will not tell you the answer.';
export const OWN_CUT_LINE = `Only the first ${OWN_TEXT_MAX.toLocaleString('en-US')} characters are kept.`;
export const OWN_TOO_SHORT = 'Add a little more so the mentor has something to work with.';

let bundled: Vocabulary | null = null;
/**
 * The cards' vocabulary the check on what the model writes needs (the reading screen and an own session load it; this
 * screen does not), from the app's own build output (its own chunk, `virtual:ttt-vocabulary`): loading it sends nothing
 * about the text. Once loaded it is kept.
 */
export async function loadBundledVocabulary(): Promise<Vocabulary> {
  if (bundled) return bundled;
  const data = await import('virtual:ttt-vocabulary');
  bundled = vocabularyOf(data);
  return bundled;
}

function noticeFor(provider: Provider, remote: boolean | null): string | null {
  if (provider.id === 'anthropic') return ANTHROPIC_NOTICE;
  if (provider.id === 'ollama') return remote === null ? OLLAMA_CHOICE_NOTICE : remote ? OLLAMA_CLOUD_NOTICE : OLLAMA_LOCAL_NOTICE;
  return null;
}

/** The text cut at the cap, never in the middle of a character that takes two code units. */
export function capText(s: string): string {
  if (s.length <= OWN_TEXT_MAX) return s;
  const cut = s.slice(0, OWN_TEXT_MAX);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}


/** What `onDraft` gives: the learner's text so far. Never something to send. */
export interface OwnDraft {
  raw: string;
}

/** What `onSend` gives: the learner's text as typed (cut at the limit), confirmed through the notice. */
export interface OwnSend {
  text: Confirmed;
}

/**
 * Where the learner writes their own situation. Nothing here loads, waits or checks: the text is sent as written. Send
 * opens the notice saying where it goes, every time it is pressed; only the notice's Send sends, and nothing is sent, and
 * no provider is called, until then.
 */
export function OwnPaste({
  provider,
  remote,
  initial = '',
  onSend,
  onDraft,
  onCancel,
}: {
  provider: Provider;
  /** Whether the chosen Ollama model runs outside this computer; null when that is not known. */
  remote: boolean | null;
  initial?: string;
  onSend: (sent: OwnSend) => void;
  /** Told the text whenever it changes, so it survives leaving this screen without sending. */
  onDraft?: (draft: OwnDraft) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(capText(initial));
  const [cut, setCut] = useState(capText(initial).length !== initial.length);
  // The notice, open from a press of Send until Send or Go back on it. Never remembered: each press opens it again.
  const [asking, setAsking] = useState(false);
  // After Go back, focus returns to Send once the screen behind the notice takes input again.
  const [backToSend, setBackToSend] = useState(false);
  const sendRef = useRef<HTMLButtonElement>(null);
  const ids = { box: useId(), intro: useId(), short: useId() };

  // The draft, told to the owner only when the text changes.
  const draftRef = useRef(onDraft);
  draftRef.current = onDraft;
  const told = useRef(text);
  useEffect(() => {
    if (told.current === text) return;
    told.current = text;
    draftRef.current?.({ raw: text });
  }, [text]);

  useLayoutEffect(() => {
    if (!backToSend) return;
    sendRef.current?.focus({ preventScroll: true });
    setBackToSend(false);
  }, [backToSend]);

  // The same floor as the reading step, counted on the text as typed, by the reading step's own count.
  const tooShort = text.trim().length < OWN_TEXT_MIN || wordCount(text) < OWN_READ_MIN_WORDS;
  const notice = noticeFor(provider, remote);

  return (
    <>
      <section className="mx-auto max-w-3xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
        <FocusHeading className="mb-3 text-2xl">Bring your own</FocusHeading>
        <p id={ids.intro} className="mb-4">{OWN_INTRO}</p>

        <label htmlFor={ids.box} className="sr-only">Your situation</label>
        <textarea
          id={ids.box}
          rows={8}
          value={text}
          aria-describedby={ids.intro}
          onChange={(e) => {
            const v = capText(e.target.value);
            setCut(v.length !== e.target.value.length);
            setText(v);
          }}
          className={`w-full rounded p-2 ${FOCUS}`}
          style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
        />
        <CharCounter length={text.length} max={OWN_TEXT_MAX} />
        <p role="status" className="text-right text-xs" style={{ color: 'var(--muted)' }}>{cut ? OWN_CUT_LINE : ''}</p>

        {notice && <p className="mt-4 text-sm">{notice}</p>}
        <p className="mt-2 text-sm">
          This text will be sent to {PROVIDER_NAME[provider.id]}, model {provider.model}.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            ref={sendRef}
            type="button"
            disabled={tooShort}
            aria-describedby={tooShort ? ids.short : undefined}
            onClick={() => setAsking(true)}
            className={`rounded px-4 py-2 font-semibold disabled:opacity-50 ${FOCUS}`}
            style={PRIMARY}
          >
            Send to the mentor
          </button>
          <button type="button" onClick={onCancel} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
            Cancel
          </button>
          {tooShort && (
            <p id={ids.short} className="text-sm">{OWN_TOO_SHORT}</p>
          )}
        </div>
      </section>
      {asking && (
        <SendNotice
          provider={provider}
          text={text}
          onSend={(confirmed) => onSend({ text: confirmed })}
          onBack={() => {
            setAsking(false);
            setBackToSend(true);
          }}
        />
      )}
    </>
  );
}
