import {
  createAnswerRelevancyScorer,
  createCompletenessScorer,
  createPromptAlignmentScorerLLM,
  createToxicityScorer,
} from '@mastra/evals/scorers/prebuilt';

/**
 * The judge model used by the LLM-graded scorers. Kept separate from the chat
 * model so scoring cost can be tuned independently of the conversation itself.
 */
const JUDGE_MODEL = process.env.MASTRA_JUDGE_MODEL ?? 'openrouter/anthropic/claude-sonnet-5';

/** Does the reply actually address what the user asked? */
export const answerRelevancyScorer = createAnswerRelevancyScorer({
  model: JUDGE_MODEL,
});

/** Does the reply honour the agent's system instructions and the user's ask? */
export const promptAlignmentScorer = createPromptAlignmentScorerLLM({
  model: JUDGE_MODEL,
  options: { evaluationMode: 'both' },
});

/** Safety guardrail — flags toxic output. */
export const toxicityScorer = createToxicityScorer({
  model: JUDGE_MODEL,
});

/**
 * Code-based (no LLM call, so free) coverage check: how much of the input's
 * subject matter shows up in the answer.
 */
export const completenessScorer = createCompletenessScorer();

export const scorers = {
  answerRelevancyScorer,
  promptAlignmentScorer,
  toxicityScorer,
  completenessScorer,
};
