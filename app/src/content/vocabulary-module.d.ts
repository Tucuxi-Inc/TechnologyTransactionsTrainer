// The cards' vocabulary the app's own build serves (vite-vocabulary.ts). Imported dynamically only: its own chunk.
declare module 'virtual:ttt-vocabulary' {
  /** Every word the cards write in lower case, sorted. */
  export const words: string[];
  /** Every all-capital token of two or more letters in the cards, sorted. */
  export const acronyms: string[];
}
