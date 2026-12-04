// The explainer's first piece (M3 Task 10, PRD §6.8): how the mentor was made, in three steps (X6 to X11), then X12 and X13. The
// steps arrive one after another once, as the page arrives (motion.css's `arrive`, which runs once per element); X14 plays them
// again. Under reduced motion all three are there at once, nothing moves, and there is nothing to play again. It describes the
// method in general and points to the public Mapper; it names nothing about where these particular habits came from.
import { useState } from 'react';
import { isDesktop, openOutside } from '@/platform/desktop';
import { OUTSIDE_LINK_FAILED } from '@/ui/copy-batch-9';
import {
  MAPPER_LINE,
  MAPPER_LINK_TEXT,
  STORY_1_NAME,
  STORY_1_TEXT,
  STORY_2_NAME,
  STORY_2_TEXT,
  STORY_3_NAME,
  STORY_3_TEXT,
  STORY_CAVEAT,
  STORY_REPLAY,
} from '@/ui/copy-batch-6';
import { FOCUS } from '@/ui/focus';
import { reducedMotion } from '@/ui/map/use-3d';

/**
 * The Public Reasoning Mapper's public repository: the explainer's only link to another host and its only absolute address. A link
 * opened in a new tab, with no opener and no referrer; nothing is fetched from it, and the page's CSP (connect-src) is not involved,
 * since following a link is a navigation, not a request the page makes.
 */
export const MAPPER_URL = 'https://github.com/Tucuxi-Inc/PublicReasoningMapper';

/** The time between one step's arrival and the next (seconds). */
export const STORY_STEP_S = 0.7;

/**
 * Every text and background pair the story draws: a step's text and the lines under it in --ink and --muted on --sheet, a step's
 * name and the Mapper link in --accent on --sheet, a step's number in --sheet on --accent. tokens.test.ts holds each to 4.5:1.
 */
export const STORY_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['--ink', '--sheet'],
  ['--muted', '--sheet'],
  ['--accent', '--sheet'],
  ['--sheet', '--accent'],
];

const STEPS = [
  { name: STORY_1_NAME, text: STORY_1_TEXT },
  { name: STORY_2_NAME, text: STORY_2_TEXT },
  { name: STORY_3_NAME, text: STORY_3_TEXT },
] as const;

// X13 is held whole; the link is the words inside its brackets, and the line reads without them.
const MAPPER_BEFORE = MAPPER_LINE.slice(0, MAPPER_LINE.indexOf('['));
const MAPPER_AFTER = MAPPER_LINE.slice(MAPPER_LINE.indexOf(']') + 1);

/**
 * `arrive` false: the page is shown again, not arrived at (Back from the map opened inside the explainer), so the steps are there at
 * once; X14 still plays them where motion is welcome.
 */
export function Story({ arrive = true }: { arrive?: boolean } = {}) {
  // Decided once, as the story is shown: motion only where it is welcome.
  const [motion] = useState(() => !reducedMotion());
  // Each play is a new set of elements, so each arrives once; a later render of the same play draws the same elements. null: still.
  const [play, setPlay] = useState<number | null>(() => (arrive ? 0 : null));
  const moving = motion && play !== null;
  const desktop = isDesktop();
  const [mapperFailed, setMapperFailed] = useState(false);
  const openMapper = async () => {
    setMapperFailed(false);
    try {
      await openOutside(MAPPER_URL);
    } catch (e) {
      console.warn('Could not open the Mapper.', e);
      setMapperFailed(true);
    }
  };
  return (
    <div>
      <ol key={play ?? 'still'} className="mb-4 grid gap-4 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li
            key={s.name}
            data-story-step=""
            {...(moving ? { 'data-arrive': '' } : {})}
            // min-w-0 and a header that wraps: at 375 px with text at 200%, a step is never wider than its column (the grid's single
            // track would otherwise widen to the longest step name beside its number, and the page would scroll sideways).
            className={`min-w-0 rounded-lg p-4${moving ? ' arrive' : ''}`}
            style={{ border: '1px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)', ...(moving ? { animationDelay: `${i * STORY_STEP_S}s` } : {}) }}
          >
            <div data-story-head="" className="mb-2 flex flex-wrap items-center gap-2">
              {/* The step's number, seen; a screen reader has it from the ordered list itself. */}
              <span
                aria-hidden="true"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                style={{ background: 'var(--accent)', color: 'var(--sheet)' }}
              >
                {i + 1}
              </span>
              {/* A basis of 8rem: a name that has that room stays beside its number (every step at md, 768 px and up); one that has
                  not goes under it, and breaks only where a word is wider than the step. */}
              <h4 className="min-w-0 flex-[1_1_8rem] text-lg font-semibold [overflow-wrap:anywhere]" style={{ color: 'var(--accent)' }}>
                {s.name}
              </h4>
            </div>
            <p>{s.text}</p>
          </li>
        ))}
      </ol>
      {motion && (
        <button
          type="button"
          onClick={() => setPlay((n) => (n ?? 0) + 1)}
          className={`mb-4 rounded px-4 py-2 ${FOCUS}`}
          style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
        >
          {STORY_REPLAY}
        </button>
      )}
      <p className="mb-2 max-w-prose" style={{ color: 'var(--muted)' }}>
        {STORY_CAVEAT}
      </p>
      <p className="max-w-prose">
        {MAPPER_BEFORE}
        <a
          href={MAPPER_URL}
          target="_blank"
          rel="noopener noreferrer"
          // The Mac app's window opens no new tab: there the press goes to the browser through openOutside. The web follows the link.
          onClick={
            desktop
              ? (e) => {
                  e.preventDefault();
                  void openMapper();
                }
              : undefined
          }
          className={`underline ${FOCUS}`}
          style={{ color: 'var(--accent)' }}
        >
          {MAPPER_LINK_TEXT}
        </a>
        {MAPPER_AFTER}
      </p>
      {desktop && (
        <p role="alert" className="mt-2 text-sm">
          {mapperFailed ? OUTSIDE_LINK_FAILED : ''}
        </p>
      )}
    </div>
  );
}
