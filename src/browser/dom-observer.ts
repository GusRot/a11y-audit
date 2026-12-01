import type { Page } from 'playwright';

export interface DomChange {
  readonly sequence: number;
  readonly type: 'attribute' | 'character_data' | 'child_list';
  readonly target: string;
  readonly attribute?: string;
  readonly oldValue?: string;
  readonly newValue?: string;
  readonly addedNodes?: number;
  readonly removedNodes?: number;
}

export interface LiveRegionSnapshot {
  readonly selector: string;
  readonly role?: string;
  readonly ariaLive?: string;
  readonly ariaBusy?: string;
  readonly text: string;
}

export interface DomObservationResult {
  readonly target: string;
  readonly changes: readonly DomChange[];
  readonly liveRegionsBefore: readonly LiveRegionSnapshot[];
  readonly liveRegionsAfter: readonly LiveRegionSnapshot[];
  readonly mutatedLiveRegions: readonly string[];
  readonly silentLiveRegions: readonly LiveRegionSnapshot[];
  readonly truncated: boolean;
}

export class DomObserver {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async start(target = 'body'): Promise<void> {
    await this.#page.evaluate((selector) => {
      type StoredObservation = {
        target: string;
        changes: DomChange[];
        liveRegionsBefore: LiveRegionSnapshot[];
        mutatedLiveRegions: string[];
        truncated: boolean;
        observer: MutationObserver;
      };
      const stateWindow = window as unknown as {
        __a11yAuditDomObservation?: StoredObservation;
      };
      stateWindow.__a11yAuditDomObservation?.observer.disconnect();
      const root = document.querySelector(selector);
      if (root === null)
        throw new Error(`Observation target not found: ${selector}`);
      const normalize = (value: string | null | undefined): string =>
        value?.replace(/\s+/g, ' ').trim() ?? '';
      const elementSelector = (node: Node): string => {
        const element =
          node instanceof Element ? node : (node.parentElement ?? root);
        if (element.id.length > 0) return `#${CSS.escape(element.id)}`;
        const parts: string[] = [];
        let current: Element | null = element;
        while (current !== null && current !== document.body) {
          const siblings = current.parentElement
            ? [...current.parentElement.children].filter(
                (candidate) => candidate.tagName === current!.tagName,
              )
            : [];
          const position = siblings.indexOf(current) + 1;
          parts.unshift(
            `${current.tagName.toLowerCase()}${siblings.length > 1 ? `:nth-of-type(${position})` : ''}`,
          );
          current = current.parentElement;
        }
        return parts.join(' > ') || 'body';
      };
      const liveRegions = (): LiveRegionSnapshot[] =>
        [
          ...root.querySelectorAll(
            '[aria-live], [role="status"], [role="alert"]',
          ),
        ].map((element) => ({
          selector: elementSelector(element),
          ...(element.getAttribute('role') === null
            ? {}
            : { role: element.getAttribute('role')! }),
          ...(element.getAttribute('aria-live') === null
            ? {}
            : { ariaLive: element.getAttribute('aria-live')! }),
          ...(element.getAttribute('aria-busy') === null
            ? {}
            : { ariaBusy: element.getAttribute('aria-busy')! }),
          text: normalize(element.textContent),
        }));
      const changes: DomChange[] = [];
      const mutatedLiveRegions: string[] = [];
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (changes.length >= 500) {
            if (stateWindow.__a11yAuditDomObservation !== undefined) {
              stateWindow.__a11yAuditDomObservation.truncated = true;
            }
            break;
          }
          const base = {
            sequence: changes.length + 1,
            target: elementSelector(mutation.target),
          };
          const mutationElement =
            mutation.target instanceof Element
              ? mutation.target
              : mutation.target.parentElement;
          const liveRegion = mutationElement?.closest(
            '[aria-live], [role="status"], [role="alert"]',
          );
          if (liveRegion !== null && liveRegion !== undefined) {
            const liveRegionSelector = elementSelector(liveRegion);
            if (!mutatedLiveRegions.includes(liveRegionSelector)) {
              mutatedLiveRegions.push(liveRegionSelector);
            }
          }
          if (mutation.type === 'attributes') {
            const element = mutation.target as Element;
            changes.push({
              ...base,
              type: 'attribute',
              ...(mutation.attributeName === null
                ? {}
                : { attribute: mutation.attributeName }),
              ...(mutation.oldValue === null
                ? {}
                : { oldValue: mutation.oldValue }),
              ...(mutation.attributeName === null ||
              element.getAttribute(mutation.attributeName) === null
                ? {}
                : { newValue: element.getAttribute(mutation.attributeName)! }),
            });
          } else if (mutation.type === 'characterData') {
            changes.push({
              ...base,
              type: 'character_data',
              ...(mutation.oldValue === null
                ? {}
                : { oldValue: normalize(mutation.oldValue) }),
              newValue: normalize(mutation.target.textContent),
            });
          } else {
            changes.push({
              ...base,
              type: 'child_list',
              addedNodes: mutation.addedNodes.length,
              removedNodes: mutation.removedNodes.length,
              newValue: normalize(mutation.target.textContent),
            });
          }
        }
      });
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        characterDataOldValue: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: [
          'aria-live',
          'aria-busy',
          'aria-expanded',
          'aria-hidden',
          'aria-selected',
          'aria-pressed',
          'aria-checked',
          'role',
          'hidden',
          'class',
          'style',
        ],
      });
      stateWindow.__a11yAuditDomObservation = {
        target: selector,
        changes,
        liveRegionsBefore: liveRegions(),
        mutatedLiveRegions,
        truncated: false,
        observer,
      };
    }, target);
  }

  capture(): Promise<DomObservationResult> {
    return this.#page.evaluate(() => {
      type StoredObservation = {
        target: string;
        changes: DomChange[];
        liveRegionsBefore: LiveRegionSnapshot[];
        mutatedLiveRegions: string[];
        truncated: boolean;
        observer: MutationObserver;
      };
      const stateWindow = window as unknown as {
        __a11yAuditDomObservation?: StoredObservation;
      };
      const observation = stateWindow.__a11yAuditDomObservation;
      if (observation === undefined) {
        throw new Error('DOM observation has not been started');
      }
      observation.observer.disconnect();
      const normalize = (value: string | null | undefined): string =>
        value?.replace(/\s+/g, ' ').trim() ?? '';
      const selector = (element: Element): string => {
        if (element.id.length > 0) return `#${CSS.escape(element.id)}`;
        return element.tagName.toLowerCase();
      };
      const root = document.querySelector(observation.target);
      const liveRegionsAfter: LiveRegionSnapshot[] =
        root === null
          ? []
          : [
              ...root.querySelectorAll(
                '[aria-live], [role="status"], [role="alert"]',
              ),
            ].map((element) => ({
              selector: selector(element),
              ...(element.getAttribute('role') === null
                ? {}
                : { role: element.getAttribute('role')! }),
              ...(element.getAttribute('aria-live') === null
                ? {}
                : { ariaLive: element.getAttribute('aria-live')! }),
              ...(element.getAttribute('aria-busy') === null
                ? {}
                : { ariaBusy: element.getAttribute('aria-busy')! }),
              text: normalize(element.textContent),
            }));
      const result = {
        target: observation.target,
        changes: observation.changes,
        liveRegionsBefore: observation.liveRegionsBefore,
        liveRegionsAfter,
        mutatedLiveRegions: observation.mutatedLiveRegions,
        silentLiveRegions: observation.liveRegionsBefore.filter(
          (region) => !observation.mutatedLiveRegions.includes(region.selector),
        ),
        truncated: observation.truncated,
      };
      delete stateWindow.__a11yAuditDomObservation;
      return result;
    });
  }
}
