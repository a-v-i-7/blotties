import type { Lang } from '../types.ts';
import { en } from './en.ts';
import { es } from './es.ts';
import { fr } from './fr.ts';
import { de } from './de.ts';
import { pt } from './pt.ts';
import { it } from './it.ts';

const split = (s: string) => [...new Set(s.split(/[,\n]/).map((w) => w.trim()).filter(Boolean))];

export const WORDS: Record<Lang, string[]> = {
  en: split(en), es: split(es), fr: split(fr), de: split(de), pt: split(pt), it: split(it),
};

export const LANG_NAMES: Record<Lang, string> = {
  en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', it: 'Italiano',
};
