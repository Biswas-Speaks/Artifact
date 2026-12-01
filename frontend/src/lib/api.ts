/** Same-origin JSON requests. Failed HTTP requests reject with a user-facing message. */
export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed. Please retry.');
  return data as T;
}
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Request failed. Please retry.';
