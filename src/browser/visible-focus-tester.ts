import type { Locator, Page } from 'playwright';
import { PNG } from 'pngjs';

const PIXEL_CHANNEL_THRESHOLD = 8;
const MINIMUM_STATE_CONTRAST = 3;

export interface VisualElementSnapshot {
  readonly boundingBox: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly visible: boolean;
  readonly styles: {
    readonly outlineColor: string;
    readonly outlineStyle: string;
    readonly outlineWidth: string;
    readonly boxShadow: string;
    readonly borderColor: string;
    readonly borderWidth: string;
    readonly backgroundColor: string;
    readonly color: string;
  };
}

export interface VisibleFocusTestResult {
  readonly target: string;
  readonly before: VisualElementSnapshot;
  readonly after: VisualElementSnapshot;
  readonly beforeScreenshot: Buffer;
  readonly afterScreenshot: Buffer;
  readonly styleIndicatorDetected: boolean;
  readonly pixelIndicatorDetected: boolean;
  readonly pixelDifference: PixelDifference;
  readonly colorOnlyContrast: ColorOnlyContrast;
  readonly indicatorType: FocusIndicatorType;
  readonly indicatorDetected: boolean;
}

export type FocusIndicatorType =
  'outline' | 'shadow' | 'border' | 'fill' | 'undefined';

export interface ColorOnlyContrast {
  readonly applicable: boolean;
  readonly foregroundRatio?: number;
  readonly backgroundRatio?: number;
  readonly maximumRatio?: number;
  readonly minimumRequired: number;
  readonly passes: boolean | null;
}

export interface PixelDifference {
  readonly before: { readonly width: number; readonly height: number };
  readonly after: { readonly width: number; readonly height: number };
  readonly changedPixels: number;
  readonly totalPixels: number;
  readonly changedRatio: number;
  readonly channelThreshold: number;
  readonly dimensionsChanged: boolean;
}

export class VisibleFocusTester {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async run(
    target: string | Locator,
    targetName?: string,
  ): Promise<VisibleFocusTestResult> {
    const locator = (
      typeof target === 'string' ? this.#page.locator(target) : target
    ).first();
    const serializedTarget =
      targetName ?? (typeof target === 'string' ? target : 'semantic_target');
    await locator.waitFor({ state: 'visible' });
    const before = await captureVisualSnapshot(locator);
    const beforeScreenshot = await locator.screenshot();
    await locator.focus();
    const after = await captureVisualSnapshot(locator);
    const afterScreenshot = await locator.screenshot();
    const keys: Array<keyof VisualElementSnapshot['styles']> = [
      'outlineColor',
      'outlineStyle',
      'outlineWidth',
      'boxShadow',
      'borderColor',
      'borderWidth',
      'backgroundColor',
      'color',
    ];
    const changedStyleKeys = keys.filter(
      (key) =>
        before.styles[key] !== after.styles[key] &&
        isRenderedStyleSignal(key, before, after),
    );
    const styleIndicatorDetected = changedStyleKeys.length > 0;
    const pixelDifference = comparePngPixels(beforeScreenshot, afterScreenshot);
    const pixelIndicatorDetected = pixelDifference.changedPixels > 0;
    const colorOnlyContrast = evaluateColorOnlyContrast(
      before,
      after,
      changedStyleKeys,
    );
    const observedIndicator = styleIndicatorDetected || pixelIndicatorDetected;
    const indicatorDetected =
      colorOnlyContrast.applicable && colorOnlyContrast.passes !== null
        ? colorOnlyContrast.passes
        : observedIndicator;
    const indicatorType = classifyFocusIndicator(changedStyleKeys);
    return {
      target: serializedTarget,
      before,
      after,
      beforeScreenshot,
      afterScreenshot,
      styleIndicatorDetected,
      pixelIndicatorDetected,
      pixelDifference,
      colorOnlyContrast,
      indicatorType,
      indicatorDetected,
    };
  }
}

export function classifyFocusIndicator(
  changedStyleKeys: readonly (keyof VisualElementSnapshot['styles'])[],
): FocusIndicatorType {
  if (
    changedStyleKeys.some(
      (key) =>
        key === 'outlineColor' ||
        key === 'outlineStyle' ||
        key === 'outlineWidth',
    )
  ) {
    return 'outline';
  }
  if (changedStyleKeys.includes('boxShadow')) return 'shadow';
  if (
    changedStyleKeys.some(
      (key) => key === 'borderColor' || key === 'borderWidth',
    )
  ) {
    return 'border';
  }
  if (
    changedStyleKeys.some((key) => key === 'backgroundColor' || key === 'color')
  ) {
    return 'fill';
  }
  return 'undefined';
}

function isRenderedStyleSignal(
  key: keyof VisualElementSnapshot['styles'],
  before: VisualElementSnapshot,
  after: VisualElementSnapshot,
): boolean {
  if (
    key === 'outlineColor' ||
    key === 'outlineStyle' ||
    key === 'outlineWidth'
  ) {
    return [before, after].some(
      (snapshot) =>
        snapshot.styles.outlineStyle !== 'none' &&
        Number.parseFloat(snapshot.styles.outlineWidth) > 0,
    );
  }
  if (key === 'borderColor') {
    return [before, after].some(
      (snapshot) => Number.parseFloat(snapshot.styles.borderWidth) > 0,
    );
  }
  return true;
}

function evaluateColorOnlyContrast(
  before: VisualElementSnapshot,
  after: VisualElementSnapshot,
  changedStyleKeys: readonly (keyof VisualElementSnapshot['styles'])[],
): ColorOnlyContrast {
  const applicable =
    changedStyleKeys.length > 0 &&
    changedStyleKeys.every(
      (key) => key === 'color' || key === 'backgroundColor',
    );
  if (!applicable) {
    return {
      applicable: false,
      minimumRequired: MINIMUM_STATE_CONTRAST,
      passes: null,
    };
  }

  const foregroundRatio = changedStyleKeys.includes('color')
    ? contrastRatio(before.styles.color, after.styles.color)
    : undefined;
  const backgroundRatio = changedStyleKeys.includes('backgroundColor')
    ? contrastRatio(before.styles.backgroundColor, after.styles.backgroundColor)
    : undefined;
  const ratios = [foregroundRatio, backgroundRatio].filter(
    (ratio): ratio is number => ratio !== undefined,
  );
  const maximumRatio = ratios.length === 0 ? undefined : Math.max(...ratios);
  const fullyEvaluated = ratios.length === changedStyleKeys.length;
  return {
    applicable: true,
    ...(foregroundRatio === undefined ? {} : { foregroundRatio }),
    ...(backgroundRatio === undefined ? {} : { backgroundRatio }),
    ...(maximumRatio === undefined ? {} : { maximumRatio }),
    minimumRequired: MINIMUM_STATE_CONTRAST,
    passes:
      fullyEvaluated && maximumRatio !== undefined
        ? maximumRatio >= MINIMUM_STATE_CONTRAST
        : null,
  };
}

function contrastRatio(before: string, after: string): number | undefined {
  const first = parseOpaqueRgb(before);
  const second = parseOpaqueRgb(after);
  if (first === undefined || second === undefined) return undefined;
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
}

function parseOpaqueRgb(
  value: string,
): readonly [number, number, number] | undefined {
  const match = value.match(
    /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/u,
  );
  if (match === null) return undefined;
  const channels = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ] as const;
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  if (
    channels.some(
      (channel) => !Number.isFinite(channel) || channel < 0 || channel > 255,
    ) ||
    alpha !== 1
  ) {
    return undefined;
  }
  return channels;
}

function relativeLuminance(rgb: readonly [number, number, number]): number {
  const [red, green, blue] = rgb.map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function comparePngPixels(
  beforeBytes: Buffer,
  afterBytes: Buffer,
): PixelDifference {
  const before = PNG.sync.read(beforeBytes);
  const after = PNG.sync.read(afterBytes);
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const totalPixels = width * height;
  let changedPixels = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (
        x >= before.width ||
        y >= before.height ||
        x >= after.width ||
        y >= after.height
      ) {
        changedPixels += 1;
        continue;
      }
      const beforeOffset = (y * before.width + x) * 4;
      const afterOffset = (y * after.width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        if (
          Math.abs(
            before.data[beforeOffset + channel]! -
              after.data[afterOffset + channel]!,
          ) > PIXEL_CHANNEL_THRESHOLD
        ) {
          changedPixels += 1;
          break;
        }
      }
    }
  }

  return {
    before: { width: before.width, height: before.height },
    after: { width: after.width, height: after.height },
    changedPixels,
    totalPixels,
    changedRatio: totalPixels === 0 ? 0 : changedPixels / totalPixels,
    channelThreshold: PIXEL_CHANNEL_THRESHOLD,
    dimensionsChanged:
      before.width !== after.width || before.height !== after.height,
  };
}

function captureVisualSnapshot(
  locator: Locator,
): Promise<VisualElementSnapshot> {
  return locator.evaluate((element) => {
    const rectangle = element.getBoundingClientRect();
    const styles = getComputedStyle(element);
    return {
      boundingBox: {
        x: rectangle.x,
        y: rectangle.y,
        width: rectangle.width,
        height: rectangle.height,
      },
      visible:
        styles.display !== 'none' &&
        styles.visibility !== 'hidden' &&
        Number.parseFloat(styles.opacity) > 0 &&
        rectangle.width > 0 &&
        rectangle.height > 0,
      styles: {
        outlineColor: styles.outlineColor,
        outlineStyle: styles.outlineStyle,
        outlineWidth: styles.outlineWidth,
        boxShadow: styles.boxShadow,
        borderColor: styles.borderColor,
        borderWidth: styles.borderWidth,
        backgroundColor: styles.backgroundColor,
        color: styles.color,
      },
    };
  });
}
