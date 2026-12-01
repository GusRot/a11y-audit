export interface LighthouseProvider {
  readonly id: string;
  collect(request: LighthouseCollectionRequest): Promise<unknown>;
}

export interface LighthouseCollectionRequest {
  readonly url: string;
  readonly mode: 'snapshot';
  readonly category: 'accessibility';
}

export interface LighthouseMetadata {
  readonly version: string;
  readonly fetchTime: string;
  readonly requestedUrl: string;
  readonly finalUrl: string;
  readonly accessibilityScore: number | null;
  readonly audits: readonly LighthouseAuditMetadata[];
}

export interface LighthouseAuditMetadata {
  readonly id: string;
  readonly title: string;
  readonly score: number | null;
  readonly scoreDisplayMode: string;
}
