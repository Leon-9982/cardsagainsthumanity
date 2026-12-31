import type { BlackCard, CardPack, WhiteCard } from './types';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/<br\s*\/?>/gi, ' / ')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .trim();
}

function normalizeBlackText(raw: string): string {
  return decodeHtmlEntities(raw).replace(/_{2,}/g, '_');
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `custom-${Date.now()}`;
}

function inferPick(text: string, rawPick: unknown): 1 | 2 | 3 {
  if (rawPick === 2 || rawPick === 3 || rawPick === 1) return rawPick;
  const parsed = Number(rawPick);
  if (parsed === 2 || parsed === 3 || parsed === 1) return parsed;
  const blanks = (text.match(/_/g) ?? []).length;
  if (blanks >= 3) return 3;
  if (blanks === 2) return 2;
  return 1;
}

function parseBlackEntry(
  packId: string,
  packName: string,
  entry: unknown,
  index: number,
): BlackCard | null {
  if (typeof entry === 'string') {
    const text = normalizeBlackText(entry);
    if (!text) return null;
    return {
      id: `${packId}-b-${index}`,
      text,
      pick: inferPick(text, undefined),
      packName,
    };
  }
  if (entry && typeof entry === 'object') {
    const obj = entry as Record<string, unknown>;
    const rawText = obj.text ?? obj.question ?? obj.prompt;
    if (typeof rawText !== 'string') return null;
    const text = normalizeBlackText(rawText);
    if (!text) return null;
    return {
      id: `${packId}-b-${index}`,
      text,
      pick: inferPick(text, obj.pick ?? obj.numAnswers),
      packName,
    };
  }
  return null;
}

function parseWhiteEntry(
  packId: string,
  packName: string,
  entry: unknown,
  index: number,
): WhiteCard | null {
  if (typeof entry === 'string') {
    const text = decodeHtmlEntities(entry);
    if (!text) return null;
    return { id: `${packId}-w-${index}`, text, packName };
  }
  if (entry && typeof entry === 'object') {
    const obj = entry as Record<string, unknown>;
    const rawText = obj.text ?? obj.answer ?? obj.content;
    if (typeof rawText !== 'string') return null;
    const text = decodeHtmlEntities(rawText);
    if (!text) return null;
    return { id: `${packId}-w-${index}`, text, packName };
  }
  return null;
}

function parseSinglePack(raw: Record<string, unknown>, fallbackName: string, index: number): CardPack | null {
  const nameRaw = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : fallbackName;
  const id = `custom-${slugify(nameRaw)}-${index}-${Date.now().toString(36)}`;
  const rawBlack = Array.isArray(raw.black)
    ? raw.black
    : Array.isArray(raw.blackCards)
      ? raw.blackCards
      : [];
  const rawWhite = Array.isArray(raw.white)
    ? raw.white
    : Array.isArray(raw.whiteCards)
      ? raw.whiteCards
      : [];

  const black = rawBlack
    .map((item, i) => parseBlackEntry(id, nameRaw, item, i))
    .filter((item): item is BlackCard => item !== null);
  const white = rawWhite
    .map((item, i) => parseWhiteEntry(id, nameRaw, item, i))
    .filter((item): item is WhiteCard => item !== null);

  if (black.length === 0 && white.length === 0) return null;
  return {
    id,
    name: nameRaw,
    custom: true,
    black,
    white,
  };
}

/**
 * Parses standard JSON Against Humanity formats:
 * 1) Array of packs: `[{ name, black: [{ text, pick }], white: [{ text } | string] }]`
 * 2) Single pack: `{ name, black: [...], white: [...] }`
 * 3) Legacy export: `{ blackCards: [{ text, pick }], whiteCards: [string] }`
 */
export function parseCardPacksJson(jsonText: string, fallbackName = 'Imported Deck'): CardPack[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file. Please check the file contents and try again.');
  }

  const packs: CardPack[] = [];

  if (Array.isArray(parsed)) {
    parsed.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        const pack = parseSinglePack(item as Record<string, unknown>, `${fallbackName} ${idx + 1}`, idx);
        if (pack) packs.push(pack);
      }
    });
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.packs)) {
      obj.packs.forEach((item, idx) => {
        if (item && typeof item === 'object') {
          const pack = parseSinglePack(item as Record<string, unknown>, `${fallbackName} ${idx + 1}`, idx);
          if (pack) packs.push(pack);
        }
      });
    } else {
      const pack = parseSinglePack(obj, fallbackName, 0);
      if (pack) packs.push(pack);
    }
  }

  if (packs.length === 0) {
    throw new Error(
      'No valid cards found. Expected JSON Against Humanity format ({ black, white } or { blackCards, whiteCards }).',
    );
  }

  return packs;
}
