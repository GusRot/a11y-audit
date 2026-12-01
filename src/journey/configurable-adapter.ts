export interface JourneyAdapterMetadata {
  readonly id: string;
  readonly version: string;
}

export interface JourneyAdapter {
  readonly metadata: JourneyAdapterMetadata;
  resolveUrl(name: string): string | undefined;
  resolveSelector(name: string): string | undefined;
  resolveInput?(name: JourneyConfigurationInput): string | undefined;
  resolveLandmark?(name: JourneyLandmark): string | undefined;
}

export const JOURNEY_CONFIGURATION_INPUTS = [
  'product',
  'category',
  'search',
] as const;

export type JourneyConfigurationInput =
  (typeof JOURNEY_CONFIGURATION_INPUTS)[number];

export const JOURNEY_LANDMARKS = [
  'main_navigation',
  'site_search',
  'main_content',
  'product_listing',
  'product_detail',
  'add_to_cart',
  'cart',
  'cart_content',
  'cart_feedback',
  'checkout',
  'checkout_content',
] as const;

export type JourneyLandmark = (typeof JOURNEY_LANDMARKS)[number];

export interface ConfigurableJourneyAdapterOptions {
  readonly id: string;
  readonly version: string;
  readonly baseUrl: string;
  readonly inputs?: Partial<
    Readonly<Record<JourneyConfigurationInput, string>>
  >;
  readonly urls?: Readonly<Record<string, string>>;
  readonly selectors?: Readonly<Record<string, string>>;
  readonly landmarks?: Partial<Readonly<Record<JourneyLandmark, string>>>;
  readonly fallback?: JourneyAdapter;
}

export type JourneyAdapterErrorCode =
  | 'adapter_invalid_metadata'
  | 'adapter_invalid_key'
  | 'adapter_invalid_input'
  | 'adapter_invalid_url'
  | 'adapter_invalid_selector';

export class JourneyAdapterError extends Error {
  readonly code: JourneyAdapterErrorCode;

  constructor(code: JourneyAdapterErrorCode, message: string) {
    super(message);
    this.name = 'JourneyAdapterError';
    this.code = code;
  }
}

export class ConfigurableJourneyAdapter implements JourneyAdapter {
  readonly metadata: JourneyAdapterMetadata;
  readonly #urls: ReadonlyMap<string, string>;
  readonly #inputs: ReadonlyMap<JourneyConfigurationInput, string>;
  readonly #selectors: ReadonlyMap<string, string>;
  readonly #landmarks: ReadonlyMap<JourneyLandmark, string>;
  readonly #fallback: JourneyAdapter | undefined;

  constructor(options: ConfigurableJourneyAdapterOptions) {
    this.metadata = validateMetadata(options.id, options.version);
    const baseUrl = parseBaseUrl(options.baseUrl);
    this.#inputs = normalizeInputs(options.inputs ?? {});
    this.#urls = normalizeUrls(options.urls ?? {}, baseUrl);
    this.#landmarks = normalizeLandmarks(options.landmarks ?? {});
    this.#selectors = normalizeSelectors({
      ...options.landmarks,
      ...options.selectors,
    });
    this.#fallback = options.fallback;
  }

  resolveUrl(name: string): string | undefined {
    if (!KEY_PATTERN.test(name)) return this.#fallback?.resolveUrl(name);
    return this.#urls.get(name) ?? this.#fallback?.resolveUrl(name);
  }

  resolveSelector(name: string): string | undefined {
    if (!KEY_PATTERN.test(name)) return this.#fallback?.resolveSelector(name);
    return this.#selectors.get(name) ?? this.#fallback?.resolveSelector(name);
  }

  resolveInput(name: JourneyConfigurationInput): string | undefined {
    return this.#inputs.get(name) ?? this.#fallback?.resolveInput?.(name);
  }

  resolveLandmark(name: JourneyLandmark): string | undefined {
    return this.#landmarks.get(name) ?? this.#fallback?.resolveLandmark?.(name);
  }
}

const KEY_PATTERN = /^[a-z][a-z0-9_]*$/;
const MAX_VALUE_LENGTH = 4_096;

function normalizeInputs(
  values: Partial<Readonly<Record<JourneyConfigurationInput, string>>>,
): ReadonlyMap<JourneyConfigurationInput, string> {
  const normalized = new Map<JourneyConfigurationInput, string>();
  for (const [key, value] of Object.entries(values)) {
    if (
      !JOURNEY_CONFIGURATION_INPUTS.includes(
        key as JourneyConfigurationInput,
      ) ||
      !isNonEmpty(value) ||
      value.length > MAX_VALUE_LENGTH
    ) {
      throw new JourneyAdapterError(
        'adapter_invalid_input',
        `Journey input ${key} must be supported, non-empty and at most ${MAX_VALUE_LENGTH} characters`,
      );
    }
    normalized.set(key as JourneyConfigurationInput, value.trim());
  }
  return normalized;
}

function validateMetadata(id: string, version: string): JourneyAdapterMetadata {
  if (!KEY_PATTERN.test(id) || !isNonEmpty(version)) {
    throw new JourneyAdapterError(
      'adapter_invalid_metadata',
      'Adapter id must be a lowercase identifier and version must not be empty',
    );
  }
  return { id, version: version.trim() };
}

function parseBaseUrl(value: string): URL {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username !== '' ||
      url.password !== ''
    ) {
      throw new Error('Unsupported base URL');
    }
    return url;
  } catch {
    throw new JourneyAdapterError(
      'adapter_invalid_url',
      'Adapter baseUrl must be an HTTP(S) URL without credentials',
    );
  }
}

function normalizeUrls(
  values: Readonly<Record<string, string>>,
  baseUrl: URL,
): ReadonlyMap<string, string> {
  const normalized = new Map<string, string>();
  for (const [key, value] of Object.entries(values)) {
    validateKey(key);
    if (!isNonEmpty(value) || value.length > MAX_VALUE_LENGTH) {
      throw invalidUrl(key);
    }
    try {
      const url = new URL(value, baseUrl);
      if (
        (url.protocol !== 'http:' && url.protocol !== 'https:') ||
        url.username !== '' ||
        url.password !== ''
      ) {
        throw new Error('Unsupported URL');
      }
      normalized.set(key, url.href);
    } catch {
      throw invalidUrl(key);
    }
  }
  return normalized;
}

function normalizeSelectors(
  values: Readonly<Record<string, string>>,
): ReadonlyMap<string, string> {
  const normalized = new Map<string, string>();
  for (const [key, value] of Object.entries(values)) {
    validateKey(key);
    if (!isNonEmpty(value) || value.length > MAX_VALUE_LENGTH) {
      throw new JourneyAdapterError(
        'adapter_invalid_selector',
        `Selector ${key} must not be empty and must be at most ${MAX_VALUE_LENGTH} characters`,
      );
    }
    normalized.set(key, value.trim());
  }
  return normalized;
}

function normalizeLandmarks(
  values: Partial<Readonly<Record<JourneyLandmark, string>>>,
): ReadonlyMap<JourneyLandmark, string> {
  for (const key of Object.keys(values)) {
    if (!JOURNEY_LANDMARKS.includes(key as JourneyLandmark)) {
      throw new JourneyAdapterError(
        'adapter_invalid_key',
        `Unsupported journey landmark ${JSON.stringify(key)}`,
      );
    }
  }
  const selectors = normalizeSelectors(values);
  return new Map(
    [...selectors.entries()].map(([key, value]) => [
      key as JourneyLandmark,
      value,
    ]),
  );
}

function validateKey(value: string): void {
  if (!KEY_PATTERN.test(value)) {
    throw new JourneyAdapterError(
      'adapter_invalid_key',
      `Adapter key ${JSON.stringify(value)} must match ${KEY_PATTERN.source}`,
    );
  }
}

function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

function invalidUrl(key: string): JourneyAdapterError {
  return new JourneyAdapterError(
    'adapter_invalid_url',
    `URL ${key} must be HTTP(S), contain no credentials and be at most ${MAX_VALUE_LENGTH} characters`,
  );
}
