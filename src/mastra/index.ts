import { Mastra } from '@mastra/core/mastra';
import { PinoLogger } from '@mastra/loggers';
import { LibSQLStore } from '@mastra/libsql';
import { DuckDBStore } from '@mastra/duckdb';
import { MastraCompositeStore } from '@mastra/core/storage';
import {
  Observability,
  MastraStorageExporter,
  MastraPlatformExporter,
  SensitiveDataFilter,
} from '@mastra/observability';

import { chatAgent } from './agents/chat-agent';
import {
  answerRelevancyScorer,
  promptAlignmentScorer,
  toxicityScorer,
  completenessScorer,
} from './scorers/chat-scorers';

export const mastra = new Mastra({
  agents: { chatAgent },
  scorers: {
    answerRelevancyScorer,
    promptAlignmentScorer,
    toxicityScorer,
    completenessScorer,
  },
  storage: new MastraCompositeStore({
    id: 'composite-storage',
    default: new LibSQLStore({
      id: 'mastra-storage',
      // Uses a hosted database when deployed (mastra env db create --kind turso),
      // and a local file during development.
      url: process.env.TURSO_DATABASE_URL ?? 'file:./mastra.db',
      authToken: process.env.TURSO_AUTH_TOKEN,
    }),
    domains: {
      // Traces, scores and feedback live in DuckDB — it is the store that
      // implements the observability domain's analytics queries
      // (aggregates, breakdowns, time series).
      observability: await new DuckDBStore({
        path: './mastra.duckdb',
      }).getStore('observability'),
    },
  }),
  logger: new PinoLogger({
    name: 'Mastra',
    level: 'info',
  }),
  observability: new Observability({
    configs: {
      default: {
        serviceName: 'feedback-eval-loop',
        exporters: [
          new MastraStorageExporter(), // Persists observability events to Mastra Storage
          new MastraPlatformExporter(), // Sends observability events to Mastra Platform (if MASTRA_PLATFORM_ACCESS_TOKEN is set)
        ],
        spanOutputProcessors: [
          new SensitiveDataFilter(), // Redacts sensitive data like passwords, tokens, keys
        ],
        logging: {
          // Log forwarding defaults to 'warn', so Studio's Logs view stays
          // empty on a healthy run. 'info' surfaces normal activity too.
          level: 'info',
        },
      },
    },
  }),
});
