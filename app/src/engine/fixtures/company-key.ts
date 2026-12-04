// The recorded situation prompts and schema (situation-before-context.json) were written before the reply carried the company's name. A
// situation prompt now differs from them by exactly one key in the shape (system text) and one line of the rules (user text), and the
// schema by one property. These helpers take exactly those out of what the code makes today, so a test can still compare it with the
// recorded file, which is left untouched. Each fails when what it takes out is not there exactly once.
export const COMPANY_SHAPE = '{ "company": "<the learner\'s company\'s name, exactly as the brief writes it>",\n  "counterparty"';
export const COMPANY_RULE = '- "company" is the name of the learner\'s company, exactly as the brief writes it.\n';

function once(text: string, what: string): void {
  if (text.split(what).length !== 2) throw new Error(`expected exactly one of ${JSON.stringify(what)}`);
}

/** The system text of a situation prompt as it was before the company's name: its shape line taken out. */
export function systemBeforeCompany(system: string): string {
  once(system, COMPANY_SHAPE);
  return system.replace(COMPANY_SHAPE, '{ "counterparty"');
}

/**
 * The system text of a situation prompt on a plan with a "do less" target, without the one line that tells the writer the call (Task 40):
 * the last line of its role. Throws where the role does not end with such a line.
 */
export function systemWithoutCall(system: string): string {
  const [role, ...rest] = system.split('\n\n');
  const at = role.lastIndexOf('\n');
  // The line may name the habit it is about (Task 47): "counsel's call about the habit "…" is: ".
  if (!/^At the point this situation is built for, counsel's call( about the habit ".*")? is: /.test(role.slice(at + 1))) throw new Error('the role does not end with the call line');
  return [role.slice(0, at), ...rest].join('\n\n');
}

/** The user text of a situation prompt as it was before the company's name: its rule taken out (a re-ask's text after it is kept). */
export function userBeforeCompany(user: string): string {
  once(user, COMPANY_RULE);
  return user.replace(COMPANY_RULE, '');
}

/** A situation prompt as it was before the company's name: its shape line and its rule taken out. */
export function beforeCompany<P extends { system: string; user: string }>(p: P): P {
  return { ...p, system: systemBeforeCompany(p.system), user: userBeforeCompany(p.user) };
}

/** A situation reply schema (JSON Schema) as it was before the company's name: the property and its place in "required" taken out. */
export function schemaBeforeCompany(schema: Record<string, unknown>): Record<string, unknown> {
  const s = structuredClone(schema) as { properties: Record<string, unknown>; required?: string[] };
  if (!('company' in s.properties) || !s.required?.includes('company')) throw new Error('the schema holds no "company" property');
  delete s.properties.company;
  s.required = s.required.filter((k) => k !== 'company');
  return s;
}
