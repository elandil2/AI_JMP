// Default is "karma": Gemini 4 Hydrogen writes road warnings (it searches the web), 3.7 Flash writes weather
// (faster, no timeouts). Admins can still pick a single model for comparisons.
export const GEMINI_MODELS = ['gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen'] as const;

export type GeminiModel = (typeof GEMINI_MODELS)[number];

export const DEFAULT_GEMINI_MODEL: GeminiModel = 'gemini-4-hydrogen';

/** Weather model used when no model was chosen (the default "karma" pairing). */
export const DEFAULT_WEATHER_MODEL: GeminiModel = 'gemini-3.7-flash';

export function resolveGeminiModel(model?: string): GeminiModel {
  if (!model) return DEFAULT_GEMINI_MODEL;
  if ((GEMINI_MODELS as readonly string[]).includes(model)) return model as GeminiModel;
  throw new Error(`Unsupported Gemini model: ${model}. Allowed models: ${GEMINI_MODELS.join(', ')}`);
}
