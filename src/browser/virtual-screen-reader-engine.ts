import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

import type { BrowserContext, Page } from 'playwright';

import type { FocusSnapshot } from './focus-tracker.js';
import {
  collectCrossOriginIframeAccessibleNames,
  type HeuristicIframeAccessibleName,
} from './iframe-accessible-name-heuristic.js';

const require = createRequire(import.meta.url);
const GLOBAL_NAME = '__a11yVirtualScreenReader';
let cachedClassicScript: Promise<string> | undefined;

export interface VirtualScreenReaderSnapshot {
  readonly itemText: string;
  readonly spokenPhrase: string;
  readonly itemTextLog: readonly string[];
  readonly spokenPhraseLog: readonly string[];
  readonly readingOrder: readonly VirtualScreenReaderReadingOrderEntry[];
  readonly focusOrderComparison: VirtualScreenReaderFocusOrderComparison;
  readonly crossOriginIframes: readonly HeuristicIframeAccessibleName[];
}

export interface VirtualScreenReaderFocusOrderComparison {
  readonly focusOrder: readonly {
    readonly sequence: number;
    readonly selector: string;
    readonly accessibleName: string;
    readonly role: string;
  }[];
  readonly matchedCount: number;
  readonly divergences: readonly {
    readonly focusSequence: number;
    readonly selector: string;
    readonly accessibleName: string;
    readonly role: string;
    readonly reason: 'not_visited_or_out_of_order';
  }[];
  readonly consistent: boolean;
}

export interface VirtualScreenReaderReadingOrderEntry {
  readonly sequence: number;
  readonly accessibleName: string | null;
  readonly role: string | null;
  readonly spokenPhrase: string;
}

const SPOKEN_ROLES = new Set([
  'alert',
  'article',
  'banner',
  'button',
  'checkbox',
  'complementary',
  'contentinfo',
  'dialog',
  'document',
  'form',
  'heading',
  'img',
  'link',
  'list',
  'listitem',
  'main',
  'navigation',
  'option',
  'paragraph',
  'radio',
  'region',
  'search',
  'status',
  'switch',
  'tab',
  'table',
  'textbox',
]);

export class VirtualScreenReaderEngine {
  async install(context: BrowserContext): Promise<void> {
    await context.addInitScript({
      content: await loadVirtualScreenReaderClassicScript(),
    });
  }

  async start(page: Page): Promise<void> {
    await page.evaluate((globalName) => {
      const scope = globalThis as unknown as Record<
        string,
        {
          virtual: {
            start(options: {
              container: HTMLElement;
              window: Window;
            }): Promise<void>;
          };
        }
      >;
      return scope[globalName]!.virtual.start({
        container: document.body,
        window,
      });
    }, GLOBAL_NAME);
  }

  async next(page: Page): Promise<void> {
    await page.evaluate((globalName) => {
      const scope = globalThis as unknown as Record<
        string,
        { virtual: { next(): Promise<void> } }
      >;
      return scope[globalName]!.virtual.next();
    }, GLOBAL_NAME);
  }

  async snapshot(
    page: Page,
    focusHistory: readonly Pick<
      FocusSnapshot,
      'selector' | 'accessibleName' | 'role'
    >[] = [],
  ): Promise<VirtualScreenReaderSnapshot> {
    const snapshot = await page.evaluate(async (globalName) => {
      const scope = globalThis as unknown as Record<
        string,
        {
          virtual: {
            itemText(): Promise<string>;
            lastSpokenPhrase(): Promise<string>;
            itemTextLog(): Promise<string[]>;
            spokenPhraseLog(): Promise<string[]>;
          };
        }
      >;
      const virtual = scope[globalName]!.virtual;
      const itemTextLog = await virtual.itemTextLog();
      const spokenPhraseLog = await virtual.spokenPhraseLog();
      return {
        itemText: await virtual.itemText(),
        spokenPhrase: await virtual.lastSpokenPhrase(),
        itemTextLog,
        spokenPhraseLog,
      };
    }, GLOBAL_NAME);
    const readingOrder = snapshot.itemTextLog.map((itemText, index) => {
      const spokenPhrase = snapshot.spokenPhraseLog[index] ?? '';
      const segments = spokenPhrase
        .split(',')
        .map((segment) => segment.trim().toLowerCase());
      return {
        sequence: index + 1,
        accessibleName: itemText.trim() === '' ? null : itemText,
        role: segments.find((segment) => SPOKEN_ROLES.has(segment)) ?? null,
        spokenPhrase,
      };
    });
    const crossOriginIframes =
      await collectCrossOriginIframeAccessibleNames(page);
    return {
      ...snapshot,
      readingOrder,
      focusOrderComparison: compareFocusOrder(focusHistory, readingOrder),
      crossOriginIframes,
    };
  }

  async stop(page: Page): Promise<void> {
    await page.evaluate((globalName) => {
      const scope = globalThis as unknown as Record<
        string,
        { virtual: { stop(): Promise<void> } }
      >;
      return scope[globalName]!.virtual.stop();
    }, GLOBAL_NAME);
  }
}

function compareFocusOrder(
  focusHistory: readonly Pick<
    FocusSnapshot,
    'selector' | 'accessibleName' | 'role'
  >[],
  readingOrder: readonly VirtualScreenReaderReadingOrderEntry[],
): VirtualScreenReaderFocusOrderComparison {
  const focusOrder = focusHistory.map((focus, index) => ({
    sequence: index + 1,
    selector: focus.selector,
    accessibleName: focus.accessibleName,
    role: focus.role,
  }));
  const divergences: Array<
    VirtualScreenReaderFocusOrderComparison['divergences'][number]
  > = [];
  let readingIndex = 0;
  for (const focus of focusOrder) {
    const match = readingOrder.findIndex(
      (item, index) =>
        index >= readingIndex &&
        normalize(item.accessibleName) === normalize(focus.accessibleName) &&
        (item.role === null || item.role === focus.role),
    );
    if (match < 0) {
      divergences.push({
        focusSequence: focus.sequence,
        selector: focus.selector,
        accessibleName: focus.accessibleName,
        role: focus.role,
        reason: 'not_visited_or_out_of_order',
      });
    } else {
      readingIndex = match + 1;
    }
  }
  return {
    focusOrder,
    matchedCount: focusOrder.length - divergences.length,
    divergences,
    consistent: divergences.length === 0,
  };
}

function normalize(value: string | null): string {
  return value?.replace(/\s+/gu, ' ').trim().toLocaleLowerCase() ?? '';
}

export function loadVirtualScreenReaderClassicScript(): Promise<string> {
  cachedClassicScript ??= createClassicScript();
  return cachedClassicScript;
}

async function createClassicScript(): Promise<string> {
  const browserBundle =
    require.resolve('@guidepup/virtual-screen-reader/browser.js');
  const source = await readFile(browserBundle, 'utf8');
  if (/\bimport\s*\(/u.test(source) || /blob:/iu.test(source)) {
    throw new Error(
      'Virtual screen reader browser bundle must not use import() or blob URLs',
    );
  }
  const exportStatement = 'export{Uo as Virtual,X$ as virtual};';
  if (!source.includes(exportStatement)) {
    throw new Error('Unsupported virtual screen reader browser bundle format');
  }
  const classic = source.replace(
    exportStatement,
    `globalThis.${GLOBAL_NAME}={Virtual:Uo,virtual:X$};`,
  );
  if (/\b(?:import|export)\s*(?:\(|\{)/u.test(classic)) {
    throw new Error('Virtual screen reader injection must be a classic script');
  }
  return classic;
}
