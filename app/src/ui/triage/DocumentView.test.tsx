// The document the learner quotes from in the sweep (draft triage, Task 17): each section by its own number and heading, and a selection
// made a quote of the document's own text at its own place, or refused with its line. Nothing here calls a provider.
import { fireEvent, render, screen } from '@testing-library/react';
import { DOC_SECTIONS, DOC_TEXT, quoteOf } from '@/engine/triage/triage-test-kit';
import { inDocument, splitSections, type DocQuote } from '@/engine/triage/sections';
import { QUOTE_REFUSALS } from '@/ui/copy-batch-13';
import { DOCUMENT_LABEL } from '@/ui/copy-batch-14';
import { DocumentView } from './DocumentView';

const CAP = 'capped at the fees paid in the twelve months before the claim';
const linesOf = (texts: string[]) => texts.map((text) => ({ text, page: null, number: null, heading: false }));

/** The text node of a section's shown text, by the section's accessible name. */
const textIn = (name: string) => screen.getByRole('region', { name }).querySelector('[data-text]')!.firstChild as Text;

/** Selects from `a` at `i` to `b` at `j` in the rendered document, as a learner's drag would, and lets go. */
function selectRange(a: Text, i: number, b: Text, j: number) {
  const r = document.createRange();
  r.setStart(a, i);
  r.setEnd(b, j);
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
  fireEvent.mouseUp(screen.getByRole('region', { name: DOCUMENT_LABEL }));
}
/** Selects `words` where they stand in one section's text. */
const selectWords = (node: Text, words: string) => selectRange(node, node.data.indexOf(words), node, node.data.indexOf(words) + words.length);

describe('DocumentView', () => {
  test('each section is shown with its own number and heading, and the whole of its text', () => {
    render(<DocumentView sections={DOC_SECTIONS} onQuote={vi.fn()} />);
    const named = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(named).toEqual([DOCUMENT_LABEL, '1 Services', '2 Fees', '9 Limitation of Liability', '12 Term and Termination']);
    for (const s of DOC_SECTIONS) expect(textIn(`${s.number} ${s.heading}`).data).toBe(s.text);
  });

  test('a part with no number is named by its own opening words, and given no number', () => {
    const { sections } = splitSections(linesOf(['This letter sets out our agreement.', 'We will pay on receipt.']));
    render(<DocumentView sections={sections} onQuote={vi.fn()} />);
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual([DOCUMENT_LABEL, 'This letter sets out our agreement.']);
  }); // fails if a made-up number is given to an unnumbered part

  test("an issue's quote is the selected document text and is refused across sections", () => {
    const onQuote = vi.fn<(q: DocQuote) => void>();
    const { unmount } = render(<DocumentView sections={DOC_SECTIONS} onQuote={onQuote} />);
    selectWords(textIn('9 Limitation of Liability'), CAP);
    expect(onQuote).toHaveBeenCalledOnce();
    expect(onQuote.mock.calls[0][0]).toEqual(quoteOf(DOC_TEXT, DOC_SECTIONS, CAP));

    // From the fees into the cap: across two sections, refused with its line, and nothing quoted.
    const fees = textIn('2 Fees');
    const cap = textIn('9 Limitation of Liability');
    selectRange(fees, fees.data.indexOf('within thirty days'), cap, cap.data.indexOf('twelve months'));
    expect(onQuote).toHaveBeenCalledOnce();
    expect(screen.getByText(QUOTE_REFUSALS.across_sections)).toBeInTheDocument();
    // A good selection after a refusal is quoted, and the refusal goes.
    selectWords(cap, CAP);
    expect(onQuote).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(QUOTE_REFUSALS.across_sections)).toBeNull();
    unmount();

    // Too long for a quote, within one section: refused with its own line.
    const { sections } = splitSections(linesOf(['1. Long', 'x '.repeat(400).trim()]));
    onQuote.mockClear();
    render(<DocumentView sections={sections} onQuote={onQuote} />);
    const long = textIn('1 Long');
    selectRange(long, long.data.indexOf('x'), long, long.data.length);
    expect(onQuote).not.toHaveBeenCalled();
    expect(screen.getByText(QUOTE_REFUSALS.too_long)).toBeInTheDocument();
  }); // fails if the selection is not mapped through quoteFromSelection, or a refusal is passed on as a quote

  describe("a document numbered by Word's automatic numbering", () => {
    // As readDocx gives a w:numPr list: the number on the line, apart from its text.
    const numbered = splitSections([
      { text: 'Limitation of Liability', page: null, number: '9.2', heading: true },
      { text: 'Neither party is liable for lost profits.', page: null, number: null, heading: false },
      { text: 'Term', page: null, number: '9.3', heading: true },
      { text: 'This Agreement runs for two years.', page: null, number: null, heading: false },
    ]);
    const shown = (name: string) => screen.getByRole('region', { name }).textContent;

    test('shows the number Word shows, which its text does not hold, and a text-numbered section shows its number once', () => {
      expect(numbered.sections.map((s) => [s.number, s.text.startsWith(s.number!)])).toEqual([['9.2', false], ['9.3', false]]);
      const { unmount } = render(<DocumentView sections={numbered.sections} onQuote={vi.fn()} />);
      expect(shown('9.2 Limitation of Liability')).toBe('9.2Limitation of Liability\nNeither party is liable for lost profits.');
      expect(shown('9.3 Term')).toBe('9.3Term\nThis Agreement runs for two years.');
      unmount();

      // Numbered in its own text ("9. Limitation of Liability"): the text alone, the number not said again.
      render(<DocumentView sections={DOC_SECTIONS} onQuote={vi.fn()} />);
      expect(shown('9 Limitation of Liability')).toBe(DOC_SECTIONS[2].text);
      expect(DOC_SECTIONS[2].text.startsWith('9. ')).toBe(true);
    }); // fails if a number apart from the text is not shown, or a number in the text is shown twice

    test('the shown number is never part of a quote: a selection from it quotes the text alone, as the document holds it', () => {
      const onQuote = vi.fn<(q: DocQuote) => void>();
      render(<DocumentView sections={numbered.sections} onQuote={onQuote} />);
      const text = textIn('9.2 Limitation of Liability');
      selectWords(text, 'lost profits');
      expect(onQuote.mock.calls[0][0]).toEqual(quoteOf(numbered.docText, numbered.sections, 'lost profits'));

      // From the shown number into the text: the quote starts at the text.
      const num = screen.getByRole('region', { name: '9.2 Limitation of Liability' }).querySelector('[data-number]')!.firstChild as Text;
      expect(num.data).toBe('9.2');
      selectRange(num, 0, text, text.data.indexOf(' of Liability'));
      const q = onQuote.mock.calls[1][0];
      expect(q).toEqual(quoteOf(numbered.docText, numbered.sections, 'Limitation'));
      expect(inDocument(numbered.docText, numbered.sections, q)).toBe(true);
      expect(q.text).not.toContain('9.2');
    }); // fails if the shown number is counted into the selection's offsets or text
  });
});
