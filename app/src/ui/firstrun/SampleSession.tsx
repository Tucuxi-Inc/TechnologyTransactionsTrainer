import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { HabitCard, Scenario } from '@/content/schema';
import type { Store } from '@/store/db';
import { sampleAnswers, sampleChoose, sampleHelp, sampleStart } from '@/engine/sample';
import { CoachMark } from '@/ui/CoachMark';
import { FocusHeading } from '@/ui/FocusHeading';
import { SAMPLE_PROVIDER_HINT } from '@/ui/copy-batch-9';
import { HelpButtons } from '@/ui/HelpButtons';
import { StageRail } from '@/ui/StageRail';
import { ColleagueLine } from '@/ui/session/parts';
import { GotRight } from '@/ui/session/read/GotRight';
import { MarkedAnswer } from '@/ui/session/read/MarkedAnswer';
import { ReadCard } from '@/ui/session/read/ReadCard';
import { pointView, sampleReadInput } from '@/ui/session/read/view';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]';
const HELP_LINE = 'Using these is how working with a mentor goes. A point you needed shown stays open to practice again.';
/** The sample's standing line under its read: no AI reads the sample's buttons. */
export const SAMPLE_STANDING = 'This sample is scripted. In a session, the AI mentor reads the answers you type.';

/** The text pairs the sample's provider hint draws: --muted on --sheet, a checked pair (src/theme/tokens.test.ts). */
export const SAMPLE_HINT_TEXT_PAIRS: [fg: string, bg: string][] = [['--muted', '--sheet']];

/**
 * The first-run sample: one scripted point with answer buttons and no model. Once a button has been
 * chosen as an answer it shows the same read a real session does, from the script; given the
 * point's habit card, a closed point adds the ladder and what an expert adds, but no reasoning row.
 * It earns nothing and stores nothing but that it is done.
 */
export function SampleSession({
  store,
  scenario,
  card,
  onDone,
}: {
  store: Store;
  scenario: Scenario;
  /** The sample point's habit card. */
  card?: HabitCard;
  onDone: () => void;
}) {
  const [state, setState] = useState(() => sampleStart(scenario));
  const closed = state.step === 'closed';
  const spec = scenario.points[scenario.sample!.point];
  const input = sampleReadInput(state, scenario);
  const view = input.answers.length > 0 ? pointView(input) : null;
  const root = useRef<HTMLElement>(null);

  // As in a session: a read an answer button brings is announced by its count, once; nothing is
  // announced on first paint. Each new read re-mounts the announced text, so a repeated count is
  // still heard.
  const [heard, setHeard] = useState({ answers: 0, announce: '', n: 0 });
  if (heard.answers !== state.answers.length) {
    setHeard({ answers: state.answers.length, announce: view ? view.count : '', n: heard.n + 1 });
  }

  // The learner's own action can remove or disable the control that had focus (an answer that goes
  // away, a help button that switches off). Focus then goes to the first offered answer, or to
  // Continue once the script has closed. It never moves while the learner is in a usable control.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
    const lost = !a || a === document.body || !a.isConnected || a.disabled === true;
    if (!lost) return;
    el.querySelector<HTMLElement>('[data-home]:not(:disabled)')?.focus({ preventScroll: true });
  }, [state]);

  // As in a real session: the card follows the last answer while the point is open; once it closes,
  // it sits after the reveal and before the closing line. What the answer got right lives in the card.
  function log(): ReactNode[] {
    const readCard = view && (
      <ReadCard key="read" view={view} card={card} spec={spec} reasoning={false} standing={SAMPLE_STANDING}>
        {input.acks.length > 0 && <GotRight texts={input.acks} />}
      </ReadCard>
    );
    let typed = 0;
    const answerAt = state.lines.map((l) => (l.answer === true ? typed++ : -1));
    const lastAnswer = answerAt.reduce((last, a, i) => (a >= 0 ? i : last), -1);
    const cardAfter = closed ? state.lines.length - 2 : lastAnswer;
    const out: ReactNode[] = [];
    state.lines.forEach((l, i) => {
      if (l.role === 'mentor') {
        if (!(view && input.acks.includes(l.text) && l.kind === 'acknowledge')) {
          out.push(
            <p key={i} className="mb-4 max-w-prose text-lg" style={{ fontFamily: 'var(--font-voice)' }}>
              {l.text}
            </p>,
          );
        }
      } else if (answerAt[i] >= 0) {
        out.push(<MarkedAnswer key={i} text={l.text} index={answerAt[i]} marks={view?.marks ?? []} />);
      } else {
        out.push(
          <p
            key={i}
            className="mb-4 ml-auto w-fit max-w-prose rounded px-3 py-2"
            style={{ background: 'var(--bubble)', fontFamily: 'var(--font-ui)' }}
          >
            {l.text}
          </p>,
        );
      }
      if (i === cardAfter && readCard) out.push(readCard);
    });
    return out;
  }

  const finish = async () => {
    try {
      await store.saveSettings({ sampleDone: true });
    } catch (e) {
      console.warn('Could not save that the sample is done; carrying on.', e);
    }
    onDone();
  };

  return (
    <section ref={root} className="mx-auto grid max-w-3xl gap-6 px-4 py-8 sm:grid-cols-[1fr_190px]" style={{ fontFamily: 'var(--font-ui)' }}>
      <div>
        <FocusHeading className="mb-3 text-2xl">A short sample</FocusHeading>
        {/* M115: on the opening screen only, before the sample starts (the question is the log's one line until an answer or help). */}
        {state.lines.length === 1 && (
          <p className="mb-3 max-w-prose text-sm" style={{ color: 'var(--muted)' }}>
            {SAMPLE_PROVIDER_HINT}
          </p>
        )}
        <div aria-label="The scenario" role="group" className="mb-4">
          <p className="mb-3 max-w-prose" style={{ color: 'var(--muted)' }}>
            {scenario.brief}
          </p>
          <ColleagueLine who={`${scenario.ask.name}, ${scenario.ask.role}`} text={scenario.ask.text} />
        </div>
        <div role="log" aria-label="Sample session">{log()}</div>
        <p role="status" aria-label="The mentor's read count" className="sr-only">
          <span key={heard.n}>{heard.announce}</span>
        </p>
        {!closed && (
          <div className="mb-4 flex flex-col gap-2" role="group" aria-label="Your answer">
            {sampleAnswers(state, scenario).map((a, i) => (
              <button
                key={a.label}
                data-home={i === 0 ? '' : undefined}
                type="button"
                onClick={() => setState(sampleChoose(state, scenario, a.label))}
                className={`rounded p-2 text-left ${FOCUS}`}
                style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
        <HelpButtons disabled={closed} onHelp={(h) => setState(sampleHelp(state, scenario, h))} />
        <CoachMark id="sample-help" store={store}>
          <p>
            Stuck? These three are always here. A nudge points a direction, "Make it smaller" breaks the question down,
            and "Show me" gives the answer with the reasoning.
          </p>
          <p>{HELP_LINE}</p>
        </CoachMark>
        <div className="mt-6 flex items-center gap-3">
          {closed && (
            <button
              type="button"
              data-home=""
              onClick={finish}
              className={`rounded px-5 py-2 font-semibold ${FOCUS}`}
              style={{ background: 'var(--accent)', color: 'var(--sheet)' }}
            >
              Continue
            </button>
          )}
          <button
            type="button"
            onClick={finish}
            className={`rounded px-3 py-1 ${FOCUS}`}
            style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
          >
            Skip
          </button>
        </div>
      </div>
      <aside>
        <StageRail current="analyse" />
        <CoachMark id="sample-stage" store={store}>
          This line shows where you are in a session: Frame, Analyze, Advise, Reflect.
        </CoachMark>
      </aside>
    </section>
  );
}
