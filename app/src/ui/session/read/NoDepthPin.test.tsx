// A point with no depth and no neutral question renders exactly as it did before the "do less" read was drawn: the
// rendered text of the existing read-card cases, pinned before that work began.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { testContent } from '@/test-content';
import { startSession, type PointState } from '@/engine/session';
import { GotRight } from './GotRight';
import { ReadCard } from './ReadCard';
import { panelRows, pointView, sessionReadInput, type ReadInput } from './view';

const LABELS = ['Named a condition for agreeing', 'Kept the cap a stated number', 'Gave Dana something she can take to Northwind today'];
const ANSWERS = ['Yes, we can lift the cap for data breaches if the contract confirms no personal data.', 'Keep it at three times the annual fees.'];
const FOUND0 = { answer: 0, start: 5, end: 45, text: ANSWERS[0].slice(5, 45) };
const FOUND1 = { answer: 1, start: 11, end: 38, text: ANSWERS[1].slice(11, 38) };

function input(over: Partial<ReadInput> = {}): ReadInput {
  const merged = { labels: LABELS, answers: ANSWERS.slice(0, 1), found: [FOUND0, null, null], closed: false, shownToYou: false, placement: null, reason: null, acks: [], ...over };
  return { credited: merged.found[0] != null, unread: false, ...merged };
}

const content = testContent();
const s = content.scenario('friday-signature');
const SPEC = s.points[2];

/** The card's whole text, with the reasoning row opened when it has one. */
async function textOf(view: ReturnType<typeof pointView>, withCard = true, spec = SPEC): Promise<string> {
  const { container, unmount } = render(
    <ReadCard view={view} card={withCard ? content.habit(spec.habit) : undefined} spec={withCard ? spec : undefined}>
      <GotRight texts={['A condition Northwind can meet.']} />
    </ReadCard>,
  );
  const row = screen.queryByRole('button', { name: 'The reasoning behind this question' });
  if (row) await userEvent.setup().click(row);
  const text = container.textContent ?? '';
  unmount();
  return text;
}

test('a point with no depth renders as before', async () => {
  expect(SPEC.depth).toBeUndefined();
  expect(SPEC.ask).toBeUndefined();
  expect(await textOf(pointView(input()), false)).toMatchInlineSnapshot(`"The mentor's read1 of 3 found1Named a condition for agreeingwe can lift the cap for data breaches ifTwo more things to findWhat you got rightA condition Northwind can meet.This is the AI mentor's reading of your answer."`);
  expect(await textOf(pointView(input({ answers: ANSWERS, found: [FOUND0, FOUND1, null], closed: true, placement: 'competent', reason: 'Because.' })))).toMatchInlineSnapshot(`"The mentor's read2 of 3 found1Named a condition for agreeingwe can lift the cap for data breaches if2Kept the cap a stated numberthree times the annual feesGave Dana something she can take to Northwind todayNot yetWhat you got rightA condition Northwind can meet.Where this answer sits for this habitNoviceSays yes or no, and cites the policy.CompetentThis answerSuggests an alternative when asked.ExpertOffers a short, specific condition up front and says why it matters.Because.What an expert addsA flat no sends the salesperson back with nothing. A conditional yes hands them something to take to the customer. Experienced counsel keeps the conversation going by naming the price of agreement.From the habit card Offer a yes-if. Draft, not yet reviewed by an expert.The reasoning behind this questionHideWhat this point practicesOffers a conditional yes that names what would make the request acceptable.The scenario's answerOffer a yes-if: we could agree to a separate, higher cap for data breaches, set at a stated sum. Because Northwind's account holds only usage logs, a figure like that is a small exposure, and Dana has something specific to take to their lawyer today.Key ideasA conditional yes keeps the deal moving and keeps the risk in view.A condition is only useful if the business can act on it.The aim is a path forward, not a trade for its own sake.PitfallsYour reply is a flat no with a clause number attached.Add one sentence that begins 'We could agree if'.This is the AI mentor's reading of your answers."`);
  expect(await textOf(pointView(input({ answers: ANSWERS, found: [null, FOUND1, null], closed: true })))).toMatchInlineSnapshot(`"The mentor's read1 of 3 found1Kept the cap a stated numberthree times the annual feesNamed a condition for agreeingNot yetGave Dana something she can take to Northwind todayNot yetWhat you got rightA condition Northwind can meet.Where this answer sits for this habitNoviceSays yes or no, and cites the policy.CompetentSuggests an alternative when asked.ExpertOffers a short, specific condition up front and says why it matters.Not placed. Open to practice again.The reasoning behind this questionHideWhat this point practicesOffers a conditional yes that names what would make the request acceptable.The scenario's answerOffer a yes-if: we could agree to a separate, higher cap for data breaches, set at a stated sum. Because Northwind's account holds only usage logs, a figure like that is a small exposure, and Dana has something specific to take to their lawyer today.Key ideasA conditional yes keeps the deal moving and keeps the risk in view.A condition is only useful if the business can act on it.The aim is a path forward, not a trade for its own sake.PitfallsYour reply is a flat no with a clause number attached.Add one sentence that begins 'We could agree if'.This is the AI mentor's reading of your answers."`);
  expect(await textOf(pointView(input({ answers: ANSWERS, found: [null, null, null], closed: true, shownToYou: true })))).toMatchInlineSnapshot(`"The mentor's read0 of 3 foundNamed a condition for agreeingShown to youKept the cap a stated numberShown to youGave Dana something she can take to Northwind todayShown to youWhat you got rightA condition Northwind can meet.Where this answer sits for this habitNoviceSays yes or no, and cites the policy.CompetentSuggests an alternative when asked.ExpertOffers a short, specific condition up front and says why it matters.Not placed. Open to practice again.The reasoning behind this questionHideWhat this point practicesOffers a conditional yes that names what would make the request acceptable.The scenario's answerOffer a yes-if: we could agree to a separate, higher cap for data breaches, set at a stated sum. Because Northwind's account holds only usage logs, a figure like that is a small exposure, and Dana has something specific to take to their lawyer today.Key ideasA conditional yes keeps the deal moving and keeps the risk in view.A condition is only useful if the business can act on it.The aim is a path forward, not a trade for its own sake.PitfallsYour reply is a flat no with a clause number attached.Add one sentence that begins 'We could agree if'.This is the AI mentor's reading of your answers."`);

  // A session's points, through the read input and the panel: credited unaided, shown, and open with one tick.
  const st = startSession(s, 'guided', 1, 'x');
  const typed = 'We would lift the cap only if the account holds no personal data.';
  const credited: PointState = {
    ...st.points[0], done: true, outcome: 'unaided', turns: [{ role: 'learner', text: typed }, { role: 'mentor', kind: 'acknowledge', text: 'You named the condition.' }],
    read: { found: [{ answer: 0, start: 3, end: 22, text: typed.slice(3, 22) }, null, null], placement: 'expert', reason: null, dropped: 0 },
  };
  const shown: PointState = { ...st.points[1], done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'] };
  const open: PointState = { ...st.points[2], turns: [{ role: 'learner', text: typed }], read: { found: [{ answer: 0, start: 3, end: 22, text: typed.slice(3, 22) }, null, null], placement: null, reason: null, dropped: 0 } };
  const points = [credited, shown, open];
  const views: (string | null)[] = [];
  for (const [i, p] of points.entries()) {
    const r = sessionReadInput(p, s.points[i]);
    views.push(r ? await textOf(pointView(r), true, s.points[i]) : null);
  }
  expect(views).toMatchInlineSnapshot(`
    [
      "The mentor's read1 of 3 found1Named support and finance as the teams who carry itwould lift the cap Saw that neither team has seen the termNot yetSaw that Dana is paid for the signature, not the aftermathNot yetWhat you got rightA condition Northwind can meet.Where this answer sits for this habitNoviceAnswers the person asking, and checks the contract text.CompetentLists the other teams affected when prompted.ExpertThis answerMaps the first call, the cost and the decision-maker before anyone asks, and says so in plain words.This answer reached the key idea with no further question.What an expert addsAn experienced counsel pictures the term being used, not just agreed. Sales is paid for the signature; support, finance and engineering are paid for the aftermath. Asking who is on the receiving end of the first bad day finds the people whose view the deal team has not heard.From the habit card Who else is affected. Draft, not yet reviewed by an expert.The reasoning behind this questionHideWhat this point practicesNames the teams who deal with the consequences after the deal closes, not only the people who negotiated it.The scenario's answerSupport and finance carry this term after the sale closes. Support takes the first call from Northwind after a breach, and finance carries the cost. Neither has seen the request, and Dana is paid for the signature, not the aftermath. Asking who gets the first phone call finds them.Key ideasThe people in the negotiation are rarely the only people who carry the result.A promise made at signing is kept, or broken, by teams who were not in the room.Follow a problem from the first phone call to the person who pays for it.PitfallsYou answer only to the person who sent the request.Write down two other people who will touch this term after signing, before you reply.This is the AI mentor's reading of your answer.",
      "The mentor's read0 of 3 foundTied Friday to the quarter endShown to youTold Dana's date apart from a date Northwind needsShown to youSaw that a short question to Dana would settle itShown to youWhat you got rightA condition Northwind can meet.Where this answer sits for this habitNoviceTakes the deadline as given and works to it.CompetentAsks why the date matters when it feels tight.ExpertLearns the reason, weighs the cost of moving it and tells the business plainly what each choice costs.Not placed. Open to practice again.The reasoning behind this questionHideWhat this point practicesAsks what the deadline is attached to, such as a quarter end, a launch or a budget cycle.The scenario's answerFriday is Dana's quarter end, and the deal moves to next quarter if it slips. That is a cost to Dana's target. It is not a legal deadline, and nothing in Northwind's position says they need Friday. Knowing that tells you how much weight the date deserves.Key ideasDeadlines are often real for one side and soft for the other.A date has a reason behind it, and the reason tells you how firm it is.Pressure is a fact about the deal, not a reason to skip your questions.PitfallsYou hurry because the email says urgent.Ask what the date is attached to before you change how you review.",
      "The mentor's read1 of 3 found1Named a condition for agreeingwould lift the cap Two more things to findWhat you got rightA condition Northwind can meet.This is the AI mentor's reading of your answer.",
    ]
  `);
  expect(panelRows({ ...st, stage: 'analyse', points, current: 2 }, content).map((r) => r.status)).toMatchInlineSnapshot(`
    [
      "Found unaided · Expert",
      "Shown · Open to practice again",
      "In progress, 1 of 3 found",
    ]
  `);
});
