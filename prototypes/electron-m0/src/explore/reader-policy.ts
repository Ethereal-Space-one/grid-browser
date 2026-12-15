import { checkedUrl } from '../intent';

type ReaderRequest = Readonly<{ resourceType: string; method: string; url: string }>;
type ReaderDecision = 'allow' | 'unsupported' | 'submission-blocked';

/**
 * Original pages are for reading. Guard requests at the reader's isolated
 * session so the rule applies even when Chromium initiates or redirects a
 * top-level navigation during refresh or history traversal.
 * Website subframes/resources are not covered by this top-level policy.
 */
export function readerRequestDecision(request: ReaderRequest): ReaderDecision {
  if (request.resourceType !== 'mainFrame') return 'allow';
  try { checkedUrl(request.url); } catch { return 'unsupported'; }
  return request.method === 'GET' || request.method === 'HEAD' ? 'allow' : 'submission-blocked';
}
