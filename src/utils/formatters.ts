export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatInrLakhs(amount: number): string {
  const lakhs = amount / 100000;
  return `₹${lakhs.toFixed(lakhs >= 10 ? 1 : 2)}L`;
}

export function sanitizeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function parseJsonResponse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`Empty response received from server (HTTP ${res.status}).`);
  }
  if (trimmed.startsWith('<')) {
    throw new Error(
      `Live updates service is temporarily unavailable (HTTP ${res.status}). Please retry in a moment.`
    );
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      `Received invalid data format from server (HTTP ${res.status}).`
    );
  }
}

