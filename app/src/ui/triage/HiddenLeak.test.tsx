// The hidden reading kept out of the page's markup too (Task 21's fix wave, Task 17's deferred minor): not in any text, and not in an
// attribute (a title, a label, a data- field) where a screen reader or the page's source would show it. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { CONTEXT_HEADING_DRAFT, SWEEP_DONE, SWEEP_HEADING, TO_SWEEP } from '@/ui/copy-batch-13';
import { freshStore } from '@/ui/session/session-test-kit';
import { showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const FEES = 'Customer will pay the fees in each order form within thirty days of invoice.';
const WHY = 'Thirty days is short for a payables cycle at a retailer.';
const SCOPE = 'the analytics services described in each order form';
const SCOPE_WHY = 'Scope lives in order forms not yet seen.';
const HIDDEN: Triage = {
  ...TRIAGE, id: 'tri-hidden-markup', level: 'independent', step: 'context', issues: [], order: [], turns: [], sweepDone: false,
  hidden: {
    ...TRIAGE.hidden,
    areas: [
      { id: 'fees', section: 's2', kind: 'money', quote: FEES, why: WHY },
      { id: 'svc', section: 's1', kind: 'scope', quote: SCOPE, why: SCOPE_WHY },
    ],
  },
};

/** Every attribute value on the page, and the markup outside the document itself. */
const attributes = () => Array.from(document.body.querySelectorAll('*')).flatMap((e) => Array.from(e.attributes, (a) => a.value));
const markupOutsideDocument = () => {
  const outside = document.body.cloneNode(true) as HTMLElement;
  outside.querySelector('[data-document]')?.remove();
  return outside.innerHTML;
};

test("no hidden area's why is anywhere in the page's markup, and no hidden quote is in an attribute or outside the document", async () => {
  await store.saveTriage(HIDDEN);
  const q = 'What else in the agreement would you want to look at before you sign?';
  showFlow(store, new ScriptedProvider([{ purpose: 'coach_sweep', reply: { question: q } }]), HIDDEN.id);
  const check = () => {
    expect(document.body.innerHTML).not.toContain(WHY);
    expect(document.body.innerHTML).not.toContain(SCOPE_WHY);
    for (const value of attributes()) for (const hidden of [FEES, SCOPE, WHY, SCOPE_WHY]) expect(value).not.toContain(hidden);
    for (const quote of [FEES, SCOPE]) expect(markupOutsideDocument()).not.toContain(quote);
  };
  await screen.findByRole('heading', { name: CONTEXT_HEADING_DRAFT });
  check();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: TO_SWEEP }));
  await screen.findByRole('heading', { name: SWEEP_HEADING });
  check();
  await user.click(screen.getByRole('button', { name: SWEEP_DONE }));
  await waitFor(() => expect(Array.from(document.querySelectorAll('[data-speaker="mentor"]'), (e) => e.textContent)).toEqual([q]));
  check();
}); // fails if a hidden area's quote or why is written into an attribute, or into markup outside the document
