const cap1 = (w: string) => `${w[0].toUpperCase()}${w.slice(1)}`;

/**
 * The question's first word as a word: trailing punctuation and a trailing "'s" (straight or curly) taken off, so
 * "What's", "How," and "Why?" each read as their word (R2).
 */
const bareWord = (token: string): string => token.replace(/[^\p{L}\p{N}]+$/u, '').replace(/['’]s$/i, '');

/** A counsel question with its word in bold, shown once: the question's own first word when it opens with it (C3, R2). */
export function CounselQuestion({ word, question }: { word: string; question: string }) {
  const first = question.match(/^\S+/)?.[0] ?? '';
  if (bareWord(first).toLowerCase() === word.toLowerCase()) {
    return (
      <>
        <strong>{question.slice(0, word.length)}</strong>
        {question.slice(word.length)}
      </>
    );
  }
  return (
    <>
      <strong>{cap1(word)}</strong> {question}
    </>
  );
}
