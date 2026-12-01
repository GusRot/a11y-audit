import type {
  EvidenceArtifactContent,
  EvidenceArtifactReference,
} from '../evidence/index.js';

export async function captureAutomaticScreenshots(input: {
  readonly enabled: boolean;
  readonly capture?: (selector: string) => Promise<Buffer | undefined>;
  readonly candidates: readonly {
    readonly rule: string;
    readonly selector: string;
  }[];
  readonly evidenceId: string;
  readonly testId: string;
}) {
  const artifacts: EvidenceArtifactReference[] = [];
  const contents = new Map<string, EvidenceArtifactContent>();
  const screenshots: {
    rule: string;
    selector: string;
    artifact_id?: string;
    status: string;
  }[] = [];
  if (!input.enabled || input.capture === undefined)
    return { artifacts, contents, screenshots };
  // One representative element per rule and observed state, at most eight.
  for (const [index, candidate] of input.candidates.slice(0, 8).entries()) {
    const image = await input.capture(candidate.selector);
    if (image === undefined) {
      screenshots.push({ ...candidate, status: 'unavailable' });
      continue;
    }
    const id = `${input.evidenceId}_screenshot_${index + 1}`;
    artifacts.push({
      id,
      kind: 'image',
      path: `tests/${input.testId}/${input.evidenceId}.issue-${index + 1}.png`,
      mediaType: 'image/png',
    });
    contents.set(id, image);
    screenshots.push({ ...candidate, artifact_id: id, status: 'captured' });
  }
  return { artifacts, contents, screenshots };
}
