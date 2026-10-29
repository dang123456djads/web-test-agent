import { GoogleGenerativeAI } from '@google/generative-ai';
import { getLogger } from '../logger';
import {
  LLMClient,
  LLMClientConfig,
  LLMRequest,
  LLMResponse,
  LLMError,
  APIKeyMissingError,
  LLMTimeoutError,
  RateLimitError,
} from './types';

// ============================================================
// GeminiClient – web-test-agent / src/llm/gemini-client.ts
// Robust wrapper for Google Gemini API.
// ============================================================

const log = getLogger('gemini-client');

// Default pinned to gemini-3.6-flash (served version). Configurable via GEMINI_MODEL.
const DEFAULT_MODEL = process.env['GEMINI_MODEL'] || 'gemini-3.6-flash';
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TEMPERATURE = 0.0;
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 1_000;
const RETRY_MAX_DELAY_MS = 16_000;
/** Only transient capacity / rate-limit statuses are retried. */
const RETRYABLE_STATUSES = new Set([429, 503]);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class GeminiClient implements LLMClient {
  private readonly ai: GoogleGenerativeAI | null = null;
  private readonly config: Required<LLMClientConfig>;
  private readonly apiKey: string;

  constructor(config: LLMClientConfig = {}) {
    this.apiKey = config.apiKey ?? process.env['GEMINI_API_KEY'] ?? '';

    this.config = {
      apiKey: this.apiKey,
      defaultModel: config.defaultModel ?? process.env['GEMINI_MODEL'] ?? DEFAULT_MODEL,
      defaultMaxTokens: config.defaultMaxTokens ?? DEFAULT_MAX_TOKENS,
      defaultTemperature: config.defaultTemperature ?? DEFAULT_TEMPERATURE,
      timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxRetries: config.maxRetries ?? DEFAULT_MAX_RETRIES,
    };

    if (this.apiKey.trim().length > 0) {
      this.ai = new GoogleGenerativeAI(this.apiKey);
    }
  }

  /**
   * Returns the effective model id that will be requested (including env override).
   */
  getEffectiveModel(): string {
    return this.config.defaultModel;
  }

  /**
   * Send a completion request to Gemini API.
   *
   * @throws APIKeyMissingError if API key is not configured
   * @throws LLMTimeoutError if the request times out
   * @throws RateLimitError if 429 rate limit is encountered
   * @throws LLMError on other API or parsing failures
   */
  async complete(request: LLMRequest): Promise<LLMResponse> {
    if (!this.ai || !this.apiKey.trim()) {
      log.error({ event: 'missing_api_key' }, 'Gemini API key is missing');
      throw new APIKeyMissingError();
    }

    const maxRetries = this.config.maxRetries;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.attemptOnce(request);
      } catch (err: unknown) {
        const status = (err as { status?: number })?.status;
        const retryable = status !== undefined && RETRYABLE_STATUSES.has(status);
        if (!retryable || attempt >= maxRetries) {
          throw err;
        }
        const backoff = Math.min(RETRY_BASE_DELAY_MS * 2 ** attempt, RETRY_MAX_DELAY_MS);
        const delayMs = backoff + Math.floor(Math.random() * (backoff / 2));
        log.warn(
          { event: 'llm_request_retry', status, attempt: attempt + 1, max_retries: maxRetries, delay_ms: delayMs },
          'Retrying Gemini request after transient error'
        );
        await sleep(delayMs);
      }
    }
  }

  /** Single API call, no retry. Throws typed LLM errors carrying the HTTP status. */
  private async attemptOnce(request: LLMRequest): Promise<LLMResponse> {
    const ai = this.ai as GoogleGenerativeAI;
    const modelName = request.model ?? this.config.defaultModel;
    const maxTokens = request.maxTokens ?? this.config.defaultMaxTokens;
    const temperature = request.temperature ?? this.config.defaultTemperature;

    const startTime = Date.now();
    log.info(
      {
        event: 'llm_request_start',
        model: modelName,
        max_tokens: maxTokens,
        temperature,
        system_present: Boolean(request.systemPrompt),
        messages_count: request.messages?.length ?? 1,
      },
      'Sending request to Gemini API'
    );

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const generationConfig: any = {
        maxOutputTokens: maxTokens,
        temperature,
        responseMimeType: 'application/json',
      };
      if (request.responseSchema) {
        generationConfig.responseSchema = request.responseSchema;
      }

      const model = ai.getGenerativeModel({
        model: modelName,
        systemInstruction: request.systemPrompt,
        generationConfig,
      });


      // Format messages. Gemini takes an array of { role: 'user' | 'model', parts: [{text}] }
      let contents: any[] = [];

      if (request.messages && request.messages.length > 0) {
        for (const m of request.messages) {
          // Note: The agent may pass 'assistant' (from Anthropic naming), we map to 'model'
          const role = m.role === 'assistant' ? 'model' : m.role;
          if (role === 'user' || role === 'model') {
            contents.push({ role, parts: [{ text: m.content }] });
          }
        }
      } else {
        contents.push({ role: 'user', parts: [{ text: request.userPrompt }] });
      }

      // We implement timeout by racing the promise
      const fetchPromise = model.generateContent({ contents });

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error('timeout')), this.config.timeoutMs);
      });

      const response = await Promise.race([fetchPromise, timeoutPromise]) as any;

      const durationMs = Date.now() - startTime;
      const text = response.response.text();

      if (!text) {
        throw new LLMError('Malformed response: received empty text from API', 500, 'MALFORMED_RESPONSE');
      }

      const usageMetadata = response.response.usageMetadata;
      const inputTokens = usageMetadata?.promptTokenCount ?? 0;
      const candidatesTokens = usageMetadata?.candidatesTokenCount ?? 0;
      const thoughtsTokens = usageMetadata?.thoughtsTokenCount ?? 0;
      const totalTokens = usageMetadata?.totalTokenCount ?? 0;

      // Gemini bills thoughtsTokens as output tokens. We expose them separately
      // but also add them to outputTokens so the standard math (input + output = total) holds true.
      const usage = {
        inputTokens,
        outputTokens: candidatesTokens + thoughtsTokens,
        totalTokens,
        thinkingTokens: thoughtsTokens,
      };

      const finishReason = response.response.candidates?.[0]?.finishReason;

      // Report the model the API says actually served the request, not just what we asked for.
      const servedModelVersion: string | null = response.response.modelVersion ?? null;
      const servedModel: string = servedModelVersion ?? modelName;
      if (servedModel !== modelName) {
        log.warn(
          { event: 'llm_model_mismatch', requested_model: modelName, served_model: servedModel },
          'Gemini API served a different model than requested'
        );
      }

      log.info(
        {
          event: 'llm_request_success',
          model: servedModel,
          requested_model: modelName,
          duration_ms: durationMs,
          usage,
          stop_reason: finishReason,
        },
        'Received response from Gemini API'
      );

      return {
        content: text,
        model: servedModel,
        requestedModel: modelName,
        servedModelVersion,
        usage,
        stopReason: finishReason,
      };
    } catch (err: unknown) {
      const durationMs = Date.now() - startTime;

      if (err instanceof LLMError) {
        throw err;
      }

      const errorObj = err as any;
      const status = errorObj?.status;
      const errorMessage = errorObj?.message ?? String(err);

      log.error(
        {
          event: 'llm_request_error',
          duration_ms: durationMs,
          status,
          error: errorMessage,
        },
        'LLM request failed'
      );

      if (status === 429 || errorMessage.toLowerCase().includes('429') || errorMessage.toLowerCase().includes('rate limit') || errorMessage.toLowerCase().includes('quota')) {
        throw new RateLimitError(errorMessage);
      }

      if (errorMessage === 'timeout' || status === 408 || errorMessage.toLowerCase().includes('timeout')) {
        throw new LLMTimeoutError(errorMessage);
      }

      throw new LLMError(errorMessage, status, errorObj?.name ?? 'API_ERROR');
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }
}
