export interface NoteTemplate { key: string; name: string; description: string; body: string; style: Record<string, unknown> }
export const NOTE_TEMPLATES: NoteTemplate[];
export function builtinTemplate(key: string): NoteTemplate | null;
