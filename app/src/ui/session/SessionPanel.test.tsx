import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { givenAtFirstPoint, lessScenario } from '@/engine/fixtures/less-scenario';
import { GIVEN_TO_YOU } from './SessionPanel';
import { SessionPanel } from './SessionPanel';
import { MentorLine } from './parts';

const sc = lessScenario('f-who');
const content = testContent().withScenarios([sc]);
const WHO = sc.facts.find((f) => f.id === 'f-who')!;
const FOUND = sc.facts.find((f) => f.id === 'f-what')!;

test('a fact given at the point is in the panel under its own label and not among the questions asked', () => {
  const st = givenAtFirstPoint(sc, [{ question: 'What is it?', fact: 'f-what', reply: FOUND.text }]);
  render(<SessionPanel state={st} content={content} />);
  expect(GIVEN_TO_YOU).toBe('Given to you');
  const given = screen.getByRole('list', { name: GIVEN_TO_YOU });
  expect(within(given).getByText(WHO.text)).toBeInTheDocument();
  const asked = screen.getByRole('list', { name: 'From your questions' });
  expect(within(asked).getByText(FOUND.text)).toBeInTheDocument();
  expect(within(asked).queryByText(WHO.text)).toBeNull();
});

test('a later question on a fact the colleague gave is not listed again under the questions; it stays under its own label', () => {
  const st = givenAtFirstPoint(sc, [
    { question: 'What is it?', fact: 'f-what', reply: FOUND.text },
    { question: 'Who else needs to know?', fact: 'f-who', reply: WHO.text, late: true },
  ]);
  render(<SessionPanel state={st} content={content} />);
  expect(within(screen.getByRole('list', { name: GIVEN_TO_YOU })).getByText(WHO.text)).toBeInTheDocument();
  const asked = screen.getByRole('list', { name: 'From your questions' });
  expect(within(asked).getByText(FOUND.text)).toBeInTheDocument();
  expect(within(asked).queryByText(WHO.text)).toBeNull();
  expect(screen.getAllByText(WHO.text)).toHaveLength(1);
});

test('the group is shown only when a fact was given', () => {
  const st = givenAtFirstPoint(sc);
  const none = { ...st, points: st.points.map((p) => ({ ...p, factGiven: undefined })) };
  render(<SessionPanel state={none} content={content} />);
  expect(screen.queryByText(GIVEN_TO_YOU)).toBeNull();
  expect(screen.queryByRole('list', { name: GIVEN_TO_YOU })).toBeNull();
});

test('the question repeated after the colleague’s fact is shown without a tag', () => {
  const { container, rerender } = render(<MentorLine text="The question." kind="question" />);
  expect(container.querySelector('[data-tag]')).toBeNull();
  // The tag is still there for a nudge: the guard is on the turn's kind, not on the component.
  rerender(<MentorLine text="The question." kind="nudge" />);
  expect(container.querySelector('[data-tag]')).not.toBeNull();
});
