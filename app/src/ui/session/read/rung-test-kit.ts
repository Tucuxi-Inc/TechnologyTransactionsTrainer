// Test support, imported by tests only (unit and end to end): where a page names a rung AS A RUNG. "Expert", "competent"
// and "novice" are also ordinary words in copy that stays ("What an expert adds", "an experienced counsel"), so the
// search is for the forms the app draws a rung in, not for the words:
//   - a text node that is exactly a rung's name: a ladder's rung label, Reflect's rung cell;
//   - a text node that is exactly "This answer" (the marker on the placed rung, Reflect's column heading and its
//     stacked column name) or exactly "Not placed" (Reflect's cell);
//   - " · {Rung}" anywhere in a text node: the panel's status after how the point went;
//   - the ladder's heading, "Not placed. " (the ladder's unplaced line), and "reads as {Rung}" (the fixed sentences
//     under the ladder say "so it reads as Competent at most").
// The same forms are searched in every `aria-label` and `title` attribute under the root.
// It is self-contained (no import, no closure), so an end-to-end spec can hand it to the page as it is.

/** Every text on the page under `root` that names a rung as a rung; empty when there is none. */
export function rungsShown(root?: Node): string[] {
  const names = ['Novice', 'Competent', 'Expert'];
  const exact = [...names, 'This answer', 'Not placed'];
  const inside = /Where this answer sits for this habit|Not placed\. | · (Novice|Competent|Expert)\b|reads as (Novice|Competent|Expert)\b/;
  const found: string[] = [];
  const check = (value: string | null) => {
    const text = (value ?? '').trim();
    if (exact.includes(text) || inside.test(text)) found.push(text);
  };
  // What a screen reader says and what hovering shows are searched as the text is: a rung only in an aria-label or a title is a rung shown.
  const attributes = (el: Element) => {
    check(el.getAttribute('aria-label'));
    check(el.getAttribute('title'));
  };
  const start = root ?? document.body;
  if (start.nodeType === Node.ELEMENT_NODE) attributes(start as Element);
  const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) check(n.nodeValue);
    else attributes(n as Element);
  }
  return found;
}
