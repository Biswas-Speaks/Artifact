/** Convert Markdown text to sanitised HTML (all user text is escaped). */
export function renderMarkdown(source: string): string;
/** Plain-text excerpt of Markdown, at most `max` characters. */
export function markdownExcerpt(source: string, max?: number): string;
