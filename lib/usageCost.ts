import type { EstimatedUsageCost, GenerationTokens } from '../types';
import type { GeminiModel } from './aiModels';

const PRICING_VERSION = 'Google Gemini standard paid rates, September 2026';

// Models without a verified list price get no token cost estimate (null) instead of a guess.
const TOKEN_PRICING: Partial<Record<GeminiModel, { inputPerMillion: number; outputPerMillion: number }>> = {
  'gemini-3.7-flash': { inputPerMillion: 0.75, outputPerMillion: 3.75 },
  'gemini-3.8-flash': { inputPerMillion: 0.75, outputPerMillion: 3.75 },
  // Google AI Studio pricing page, Standard paid tier, read 2026-12-08.
  'gemini-4-hydrogen': { inputPerMillion: 1.50, outputPerMillion: 7.50 }
};

export interface GeminiUsageInput {
  model: GeminiModel;
  tokens?: GenerationTokens;
  groundedPromptCount?: number;
  searchQueryCount?: number;
  freeGroundedPromptAllowance?: number;
  freeSearchQueryAllowance?: number;
}

const roundUsd = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

/**
 * Estimates list-price usage. Free Search allowance is caller-supplied because account usage is
 * not available in a request; zero means the estimate assumes the allowance is exhausted.
 */
export function estimateGeminiUsageCost(input: GeminiUsageInput): EstimatedUsageCost {
  const prices = TOKEN_PRICING[input.model];
  const prompt = input.tokens?.prompt;
  const candidate = input.tokens?.candidate;
  const thoughts = input.tokens?.thoughts ?? 0;
  const toolUse = input.tokens?.toolUse ?? 0;
  const total = input.tokens?.total;
  const hasTokenMetadata = prices !== undefined && prompt !== undefined && candidate !== undefined
    && [prompt, candidate, thoughts, toolUse, total ?? 0].every(value => Number.isFinite(value) && value >= 0);
  // Thinking is billed as output. Count tool-use prompts as input conservatively;
  // unclassified total-token residual is priced at the higher output rate.
  const unclassified = Math.max(0, (total ?? 0) - (prompt ?? 0) - (candidate ?? 0) - thoughts - toolUse);
  const tokenUsd = prices
    ? (((prompt ?? 0) + toolUse) / 1_000_000) * prices.inputPerMillion
      + ((candidate ?? 0) + thoughts + unclassified) / 1_000_000 * prices.outputPerMillion
    : 0;
  // Gemini 3+ bills Search per query.
  const searchUnits = Math.max(0, (input.searchQueryCount ?? 0) - (input.freeSearchQueryAllowance ?? 0));
  const searchUsd = searchUnits * 0.014;

  return {
    currency: 'USD',
    pricingVersion: PRICING_VERSION,
    tokenUsd: hasTokenMetadata ? roundUsd(tokenUsd) : null,
    searchUsd: roundUsd(searchUsd),
    totalUsd: hasTokenMetadata ? roundUsd(tokenUsd + searchUsd) : null,
    assumption: 'Conservative list-price estimate: thoughts and unclassified tokens use output price, tool-use prompts use input price, and Search free allowances are assumed exhausted.'
  };
}

export function estimatedDirectionsCost(trafficAware = false): EstimatedUsageCost {
  return {
    currency: 'USD',
    pricingVersion: `Google Maps Routes API Compute Routes ${trafficAware ? 'Pro' : 'Essentials'} list price, October 2026`,
    directionsUsd: trafficAware ? 0.01 : 0.005,
    totalUsd: trafficAware ? 0.01 : 0.005,
    assumption: 'List-price estimate per attempted Compute Routes request; traffic-aware requests use Pro. Actual billing depends on free caps and account pricing.'
  };
}
