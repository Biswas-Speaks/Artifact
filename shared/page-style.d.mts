export type PageWidth = 'narrow' | 'normal' | 'wide' | 'full';
export type Paper = 'plain' | 'lined' | 'grid' | 'dots';
export type ImageFit = 'cover' | 'contain' | 'tile';
export interface PageImage { id: string; url: string; opacity: number; fit: ImageFit; blur: number }
export interface PageStyle { width: PageWidth; color: string | null; paper: Paper; image: PageImage | null; publish: boolean }
export const PAGE_WIDTHS: PageWidth[];
export const PAPERS: Paper[];
export const FITS: ImageFit[];
export const WIDTH_PX: Record<PageWidth, number | null>;
export const PAGE_COLORS: string[];
export const DEFAULT_STYLE: Readonly<PageStyle>;
export const DARK_TEXT: string;
export const LIGHT_TEXT: string;
export function safeImageUrl(url: unknown): boolean;
export function normalizePageStyle(input: unknown): { ok: true; style: PageStyle; error?: undefined } | { ok: false; error: string; style?: undefined };
export function contrastRatio(a: string, b: string): number;
export function textColorFor(background: string): string;
export function pageTone(style: PageStyle | null | undefined): 'dark' | 'light';
export function paperPattern(paper: Paper, ink?: string): { image: string; size: string } | null;
export function imageLayer(image: PageImage | null): { image: string; size: string; repeat: string; opacity: string; filter: string } | null;
export function pageStyleCss(style: unknown): string;
