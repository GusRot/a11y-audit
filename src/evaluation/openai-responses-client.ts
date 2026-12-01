export interface OpenAIResponsesRequest {
  readonly model: string;
  readonly input: readonly {
    readonly role: 'system' | 'user';
    readonly content: string;
  }[];
  readonly store: boolean;
  readonly max_output_tokens?: number;
  readonly text?: {
    readonly format: OpenAIJsonSchemaFormat;
  };
}

export interface OpenAIJsonSchemaFormat {
  readonly type: 'json_schema';
  readonly name: string;
  readonly description?: string;
  readonly strict: true;
  readonly schema: Readonly<Record<string, unknown>>;
}

export interface OpenAIResponsesRequestContext {
  readonly signal?: AbortSignal;
  readonly route?: 'evaluation' | 'journey_decision';
}

export interface OpenAIResponsesClient {
  create(
    request: OpenAIResponsesRequest,
    context?: OpenAIResponsesRequestContext,
  ): Promise<unknown>;
}

export interface FetchOpenAIResponsesClientOptions {
  readonly apiKey: string;
  readonly endpoint?: string;
  readonly fetch?: typeof fetch;
}

export class OpenAIResponsesClientError extends Error {
  readonly code = 'openai_responses_request_failed';
  readonly status: number | undefined;

  constructor(message: string, options?: { readonly status?: number }) {
    super(message);
    this.name = 'OpenAIResponsesClientError';
    this.status = options?.status;
  }
}

export class FetchOpenAIResponsesClient implements OpenAIResponsesClient {
  readonly #apiKey: string;
  readonly #endpoint: string;
  readonly #fetch: typeof fetch;

  constructor(options: FetchOpenAIResponsesClientOptions) {
    if (options.apiKey.trim().length === 0) {
      throw new RangeError('OpenAI API key must not be empty');
    }
    const endpoint = options.endpoint ?? 'https://api.openai.com/v1/responses';
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') {
      throw new RangeError('OpenAI Responses endpoint must use HTTPS');
    }
    this.#apiKey = options.apiKey;
    this.#endpoint = url.href;
    this.#fetch = options.fetch ?? globalThis.fetch;
  }

  async create(
    request: OpenAIResponsesRequest,
    context?: OpenAIResponsesRequestContext,
  ): Promise<unknown> {
    const response = await this.#fetch(this.#endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.#apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(request),
      ...(context?.signal === undefined ? {} : { signal: context.signal }),
    });
    if (!response.ok) {
      throw new OpenAIResponsesClientError(
        `OpenAI Responses API returned HTTP ${response.status}`,
        { status: response.status },
      );
    }
    try {
      return await response.json();
    } catch {
      throw new OpenAIResponsesClientError(
        'OpenAI Responses API returned invalid JSON',
        { status: response.status },
      );
    }
  }
}
