import { useState } from 'react';

type AvatarUser = { id: string; username: string; full_name?: string | null; avatar_version?: number };

export const avatarUrl = (u: AvatarUser) =>
  u.avatar_version ? `/api/avatars/${u.id}?v=${u.avatar_version}` : null;

const PALETTE = ['#6755f6', '#e84fb0', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#8b5cf6', '#14b8a6'];

function initials(u: AvatarUser) {
  const src = (u.full_name || u.username || '?').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : src.slice(0, 2);
  return letters.toUpperCase();
}

function colourFor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

/** Profile picture, or coloured initials when there is none (or it fails to load). */
export function Avatar({ user, size = 32, className = '' }: { user: AvatarUser; size?: number; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const url = avatarUrl(user);
  const label = user.full_name || user.username;
  if (url && broken !== url) {
    return (
      <img src={url} alt={label} width={size} height={size} loading="lazy" decoding="async"
        onError={() => setBroken(url)}
        className={`shrink-0 rounded-full object-cover ring-1 ring-border ${className}`}
        style={{ width: size, height: size }} />
    );
  }
  return (
    <span role="img" aria-label={label}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ${className}`}
      style={{ width: size, height: size, background: colourFor(user.id), fontSize: Math.max(10, Math.round(size * 0.38)) }}>
      {initials(user)}
    </span>
  );
}
