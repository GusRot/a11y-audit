import type {
  EvidenceArtifactContent,
  EvidenceStoreWrite,
} from '../evidence/store.js';
import type { EvidenceRecord, JsonValue } from '../evidence/types.js';

const REDACTED = '[REDACTED]';
const SENSITIVE_KEY =
  /^(?:authorization|cookie|set[-_]?cookie|password|passwd|secret|token|access[-_]?token|refresh[-_]?token|api[-_]?key|email|phone|telephone|address|postal[-_]?address|postal[-_]?code|zip[-_]?code|card[-_]?number|credit[-_]?card|cvv|cvc|cpf|ssn|document)$/i;

export interface RedactionResult<T> {
  readonly value: T;
  readonly removedFields: readonly string[];
}

export interface RedactedEvidenceWrite {
  readonly evidence: EvidenceRecord;
  readonly artifacts: ReadonlyMap<string, EvidenceArtifactContent>;
}

export function redactUrl(value: string): RedactionResult<string> {
  const removed: string[] = [];
  try {
    const url = new URL(value);
    if (url.username !== '' || url.password !== '') {
      url.username = '';
      url.password = '';
      removed.push('credentials');
    }
    if (url.search !== '') {
      url.search = '';
      removed.push('query');
    }
    if (url.hash !== '') {
      url.hash = '';
      removed.push('fragment');
    }
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // Preserve malformed escaping while still removing query and credentials.
    }
    const pathResult = redactSensitiveText(path);
    if (pathResult.removedFields.length > 0) {
      url.pathname = pathResult.value;
      removed.push('path_pii');
    }
    return { value: url.href, removedFields: removed };
  } catch {
    return redactSensitiveText(value);
  }
}

export function redactSensitiveText(value: string): RedactionResult<string> {
  const categories = new Set<string>();
  let redacted = value;
  redacted = replaceAndTrack(
    redacted,
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    'email',
    categories,
  );
  redacted = replaceAndTrack(
    redacted,
    /\b(?:phone|telephone|address|postal code|zip code)\s*[:=]\s*[^\r\n<]+/gi,
    'contact_data',
    categories,
  );
  redacted = replaceAndTrack(
    redacted,
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    'token',
    categories,
  );
  redacted = replaceAndTrack(
    redacted,
    /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
    'authorization',
    categories,
  );
  redacted = replaceAndTrack(
    redacted,
    /^(?:set-cookie|cookie):[^\r\n]*$/gim,
    'cookie',
    categories,
  );
  redacted = replaceAndTrack(
    redacted,
    /https?:\/\/[^\s/@:]+:[^\s/@]+@/gi,
    'credentials',
    categories,
    (match) => match.replace(/\/\/.*@/, '//[REDACTED]@'),
  );
  redacted = redacted.replace(/\b(?:\d[ -]?){13,19}\b/g, (match) => {
    // Require a valid Luhn checksum so timestamps and other long numeric
    // identifiers are not mistaken for card numbers.
    if (!passesLuhn(match.replace(/[ -]/g, ''))) return match;
    categories.add('payment_card');
    return REDACTED;
  });
  redacted = replaceAndTrack(
    redacted,
    /\b(?:cpf|ssn)\s*[:=]\s*[A-Za-z0-9.-]+/gi,
    'document',
    categories,
  );
  redacted = replaceAndTrack(
    redacted,
    /\b(?:value|data-token|data-email|data-address)=(['"])[\s\S]*?\1/gi,
    'html_attribute',
    categories,
    (match) => `${match.slice(0, match.indexOf('=') + 1)}"${REDACTED}"`,
  );
  return { value: redacted, removedFields: [...categories].sort() };
}

export function redactJson(value: JsonValue): RedactionResult<JsonValue> {
  const removed = new Set<string>();
  const redacted = redactJsonAtPath(value, '$', removed);
  return { value: redacted, removedFields: [...removed].sort() };
}

export function redactEvidenceWrite(
  write: EvidenceStoreWrite,
): RedactedEvidenceWrite {
  const removed = new Set<string>();
  const url = redactUrl(write.evidence.page.url);
  url.removedFields.forEach((field) => removed.add(`page.url.${field}`));

  const inline =
    write.evidence.inlineData === undefined
      ? undefined
      : redactJson(write.evidence.inlineData);
  inline?.removedFields.forEach((field) =>
    removed.add(`inline_data${field.slice(1)}`),
  );

  const artifacts = new Map<string, EvidenceArtifactContent>(write.artifacts);
  const references = write.evidence.artifacts.map((reference) => {
    const path = redactSensitiveText(reference.path);
    path.removedFields.forEach((field) =>
      removed.add(`artifacts.${reference.id}.path.${field}`),
    );
    return { ...reference, path: path.value };
  });
  for (const reference of references) {
    const content = write.artifacts.get(reference.id);
    if (content === undefined) continue;
    if (typeof content !== 'string') {
      artifacts.set(reference.id, content);
      continue;
    }
    const result = redactArtifactText(content, reference.kind);
    result.removedFields.forEach((field) =>
      removed.add(`artifacts.${reference.id}.${field}`),
    );
    artifacts.set(reference.id, result.value);
  }

  const priorRemoved =
    write.evidence.redaction.status === 'applied'
      ? write.evidence.redaction.removedFields
      : [];
  priorRemoved.forEach((field) => removed.add(field));
  const removedFields = [...removed].sort();
  const evidence: EvidenceRecord = {
    ...write.evidence,
    page: { ...write.evidence.page, url: url.value },
    artifacts: references,
    ...(inline === undefined ? {} : { inlineData: inline.value }),
    redaction:
      removedFields.length === 0
        ? write.evidence.redaction
        : { status: 'applied', removedFields },
  };
  return { evidence, artifacts };
}

function redactArtifactText(
  value: string,
  kind: 'json' | 'html' | 'image' | 'text',
): RedactionResult<string> {
  if (kind === 'json') {
    try {
      const parsed = JSON.parse(value) as JsonValue;
      const result = redactJson(parsed);
      return {
        value: JSON.stringify(result.value, null, 2),
        removedFields: result.removedFields,
      };
    } catch {
      // Invalid JSON remains text and is still pattern-redacted.
    }
  }
  return redactSensitiveText(value);
}

function redactJsonAtPath(
  value: JsonValue,
  path: string,
  removed: Set<string>,
): JsonValue {
  if (typeof value === 'string') {
    const result = redactSensitiveText(value);
    if (result.removedFields.length > 0) removed.add(path);
    return result.value;
  }
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      redactJsonAtPath(item, `${path}[${index}]`, removed),
    );
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        const itemPath = `${path}.${key}`;
        if (SENSITIVE_KEY.test(key)) {
          removed.add(itemPath);
          return [key, REDACTED];
        }
        if (key.toLowerCase() === 'url' && typeof item === 'string') {
          const result = redactUrl(item);
          if (result.removedFields.length > 0) removed.add(itemPath);
          return [key, result.value];
        }
        return [key, redactJsonAtPath(item, itemPath, removed)];
      }),
    );
  }
  return value;
}

function replaceAndTrack(
  value: string,
  pattern: RegExp,
  category: string,
  removed: Set<string>,
  replacement: string | ((match: string) => string) = REDACTED,
): string {
  let matched = false;
  const result = value.replace(pattern, (match) => {
    matched = true;
    return typeof replacement === 'string' ? replacement : replacement(match);
  });
  if (matched) removed.add(category);
  return result;
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}
