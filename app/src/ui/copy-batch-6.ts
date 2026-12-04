/**
 * Copy batch 6: M3's lines for the explainer and the about page (X1 to X33).
 * Final: marked by the lead, 2026-11-27. The design session builds his copy-marking page from this file and batch 5.
 * One constant per line, each with its number. X24 is the lead's own line, built as given.
 */

/** X1. Explainer heading (exists, reused). */
export const EXPLAINER_HEADING = 'How the mentor was built';

/** X2. Section 1 (PRD §6.8). */
export const EXPLAINER_SECTION_1 = "From an expert's work to a mentor";

/** X3. Section 2 (PRD §6.8). */
export const EXPLAINER_SECTION_2 = 'The habit map';

/** X4. Section 3 (PRD §6.8; same words as M53). */
export const EXPLAINER_SECTION_3 = 'What the mentor did';

/** X5. Section 4 (PRD §6.8). */
export const EXPLAINER_SECTION_4 = 'The six questions and "whether"';

/** X6. Story, step 1. */
export const STORY_1_NAME = 'Captured';

/** X7. Step 1. */
export const STORY_1_TEXT =
  'Reasoning approaches mapped from an expert in technology transactions, together with general reasoning skills that are widely recognized.';

/** X8. Story, step 2. */
export const STORY_2_NAME = 'Named and reviewed';

/** X9. Step 2. */
export const STORY_2_TEXT = 'Each recurring move became a habit, with a name, when to use it and when not to. The expert reviewed every one.';

/** X10. Story, step 3. */
export const STORY_3_NAME = 'Orchestrated';

/** X11. Step 3. */
export const STORY_3_TEXT =
  'For each scenario the mentor picks the few habits it calls for, and their order, from the situation: who holds the leverage, what is at stake, and what can be undone later.';

/** X12. Under the story. */
export const STORY_CAVEAT = 'These habits are one of many ways someone might approach problem solving in this space.';

/**
 * X13. The Mapper. The tabled text, with the link text in brackets, held whole as a plain constant;
 * the screen splits it at the brackets and makes `MAPPER_LINK_TEXT` the link.
 */
export const MAPPER_LINE = 'The method is public. The [Public Reasoning Mapper] shows how anyone can map reasoning from their own material.';

/** Part of X13, not a line of its own: the words inside the brackets of `MAPPER_LINE`, so X13 is the single source. */
export const MAPPER_LINK_TEXT = MAPPER_LINE.slice(MAPPER_LINE.indexOf('[') + 1, MAPPER_LINE.indexOf(']'));

/** X14. Story control. */
export const STORY_REPLAY = 'Play it again';

/** X15. Six questions, the gate (Q8: from the Mapper README, design session). */
export const SIX_WHETHER =
  'Whether: the doubt that comes first. Does this need thinking through here, and how far, given everything else in the situation?';

/** X16. Who (Q8). */
export const SIX_WHO = 'Who: doubt about other minds. What does each person want, and how do they see it? (Seeing it from their side.)';

/** X17. What (Q8). */
export const SIX_WHAT = 'What: doubt about attention. What actually matters here, and what have you not looked at? (Moving your attention.)';

/** X18. When (Q8). */
export const SIX_WHEN = 'When: doubt about time. What follows, and when, if you act now or wait? (Thinking through consequences.)';

/** X19. Where (Q8). */
export const SIX_WHERE = 'Where: doubt about context. What rules, setting or limits shape the choice? (Weighing the constraints.)';

/** X20. Why (Q8). */
export const SIX_WHY =
  'Why: doubt about your own reactions. Why do you want this answer, and is that feeling steering you? (Checking your own reactions.)';

/** X21. How (Q8). */
export const SIX_HOW = 'How: doubt about your own process. Is the way you are working on this sound? (Watching your own thinking.)';

/** X22. Six questions, caption. */
export const SIX_CAPTION = 'A good question this case does not need is still a good question. Knowing when to leave it is the skill.';

/** X23. About heading. */
export const ABOUT_HEADING = 'About this app';

/** X24. About, why (his line, reworded by him under Q12, 2026-11-27). */
export const ABOUT_WHY =
  'Junior people are losing access to mentors. Starting roles are getting fewer as senior people lean on AI, and not enough is being built for those new to the profession or practice area. This app uses AI the other way round: to help a person learn.';

/** X25. About, what it teaches (his §1 words). */
export const ABOUT_TEACHES = 'What it teaches is the hard part of professional judgment:';

/** X26. Bullet (his §1 words). */
export const ABOUT_BULLET_1 = 'the who, what, when, where, why and how questions that gather the context a problem needs;';

/** X27. Bullet (his §1 words). */
export const ABOUT_BULLET_2 = 'whether each of those questions matters, given the other cues in the situation;';

/** X28. Bullet (his §1 words). */
export const ABOUT_BULLET_3 = 'how to model the other minds involved, and act with awareness of context.';

/** X29. About, what it is (PRD §14). */
export const ABOUT_WHAT = "It is practice with an AI mentor built from an expert's reviewed habits. It is not legal advice.";

/** X30. About, who (his §1 words). */
export const ABOUT_WHO = 'Tucuxi, Inc. gives it away for personal, non-commercial use.';

/** X31. Home and Settings, link (same words as X1). */
export const HOW_BUILT_LINK = 'How the mentor was built';

/** X32. Explainer's map with no evidence (Q7). */
export const EXPLAINER_MAP_NO_EVIDENCE = 'Your own progress shows here once you have done a session.';

/** X33. Six questions, caption under the diagram (Q8). */
export const SIX_THEORY = "This is Tucuxi's working theory of where reasoning starts. Part of it is established and part is still a hypothesis.";
