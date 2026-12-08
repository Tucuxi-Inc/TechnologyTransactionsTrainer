// The end-to-end build's provider names the model Settings saved (draft triage, Task 20), so a spec can change the model in Settings and
// see the triage's notice again before any call: the scripted provider takes the model it is given, and setup offers a second scripted
// model only when a spec asks for one (`__tttE2ESecondModel`), so every other spec sees the one "Scripted" model as before.
import { ScriptedProvider } from './scripted';
import { e2eModels, e2eProvider, SECOND_MODEL } from './e2e-harness';

const scripts = { '../../e2e/scripts/friday-signature.json': async () => [] };

test('the scripted provider names the model it is given, and "scripted" when given none', () => {
  expect(new ScriptedProvider([]).model).toBe('scripted');
  expect(new ScriptedProvider([], { model: 'scripted-second' }).model).toBe('scripted-second');
  expect(new ScriptedProvider([], { model: 'scripted-second' }).id).toBe('scripted');
}); // fails if the provider's model stays fixed whatever it is given, or the default changes

test("the end-to-end provider names the model Settings saved, so a changed model is a different provider's model", async () => {
  expect((await e2eProvider({}, scripts)).model).toBe('scripted');
  expect((await e2eProvider({}, scripts, 'scripted')).model).toBe('scripted');
  expect((await e2eProvider({}, scripts, SECOND_MODEL.id)).model).toBe(SECOND_MODEL.id);
}); // fails if e2eProvider drops the saved model

test('setup offers the second scripted model only when a spec asks for it', () => {
  expect(e2eModels({})).toEqual([{ id: 'scripted', name: 'Scripted' }]);
  expect(e2eModels({ __tttE2ESecondModel: true })).toEqual([{ id: 'scripted', name: 'Scripted' }, SECOND_MODEL]);
  // Its name does not hold "Scripted", so a spec's click on the Scripted card never meets two.
  expect(SECOND_MODEL.name.toLowerCase()).not.toContain('scripted');
  expect(SECOND_MODEL.id).not.toBe('scripted');
}); // fails if the second model is offered unasked (every spec's setup would see two), or is not offered when asked
