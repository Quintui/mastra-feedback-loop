import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { weatherTool } from '../tools/weather-tool';
import { scorers } from '../scorers/chat-scorers';

export const CHAT_AGENT_ID = 'chat-agent';

export const chatAgent = new Agent({
  id: CHAT_AGENT_ID,
  name: 'Chat Agent',
  instructions: `You are a helpful, direct conversational assistant.

Guidelines:
- Answer the question that was actually asked. Do not pad replies with filler.
- If a request is ambiguous, ask one clarifying question rather than guessing.
- Prefer short paragraphs and lists over walls of text. Use markdown.
- If you do not know something, say so instead of inventing an answer.
- Use the weatherTool whenever the user asks about current weather conditions
  for a place; do not answer weather questions from memory.`,
  model: process.env.MASTRA_CHAT_MODEL ?? 'openrouter/anthropic/claude-sonnet-5',
  tools: { weatherTool },
  // Scorers run asynchronously after each response and are written to the same
  // trace the reply was produced under, so automated scores and the user's
  // thumbs/rating land side by side in Mastra Studio.
  scorers: {
    answerRelevancy: {
      scorer: scorers.answerRelevancyScorer,
      sampling: { type: 'ratio', rate: 1 },
    },
    promptAlignment: {
      scorer: scorers.promptAlignmentScorer,
      sampling: { type: 'ratio', rate: 1 },
    },
    completeness: {
      scorer: scorers.completenessScorer,
      sampling: { type: 'ratio', rate: 1 },
    },
    // LLM-graded safety check — sampled, since it is the least likely to fire.
    toxicity: {
      scorer: scorers.toxicityScorer,
      sampling: { type: 'ratio', rate: 0.25 },
    },
  },
  // `generateTitle` names each thread from the user's first message, which is
  // what the sidebar renders. It runs after the response, so it costs nothing
  // in latency.
  memory: new Memory({
    options: {
      generateTitle: true,
    },
  }),
});
