import { z } from 'zod';

/**
 * Patterns disallowed in public school community messages to protect children and households.
 */
const PII_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'phone number', regex: /(?:\+?\d[\d\s\-()]{7,}\d)/ },
  { label: 'email address', regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i },
  {
    label: 'specific home/apartment address',
    regex:
      /\b(?:house|flat|apt|apartment|plot|door|street|st\.|lane|block)\s*(?:no\.?|number|#)?\s*[A-Z0-9-]*\d+[A-Z0-9-]*\b/i
  },
  {
    label: 'child name or personal family identifier',
    regex: /\b(?:my\s+(?:son|daughter|kid|child)\s+[A-Z][a-z]+)\b/
  },
  {
    label: 'household financial or budget figure',
    regex: /(?:₹|\$|INR|USD)\s*\d+/i
  }
];

export function detectCommunityPii(text: string): string[] {
  const hits: string[] = [];
  for (const rule of PII_PATTERNS) {
    if (rule.regex.test(text)) {
      hits.push(rule.label);
    }
  }
  return hits;
}

const noticeTextFields = ['corridorZone', 'schoolWindow', 'message'] as const;
type NoticeTextField = (typeof noticeTextFields)[number];

export function findNoticePrivacyIssues(notice: Record<NoticeTextField, string>) {
  return noticeTextFields.flatMap((field) => {
    const labels = detectCommunityPii(notice[field]);
    return labels.length ? [{ field, labels }] : [];
  });
}

export const CommunityNoticeInputSchema = z
  .object({
    category: z.enum(['no-idling', 'carpool-corridor', 'smog-alert']),
    corridorZone: z
      .string()
      .trim()
      .min(3, 'Enter a general landmark or corridor zone (at least 3 characters).')
      .max(60, 'Corridor zone must be 60 characters or fewer.'),
    schoolWindow: z
      .string()
      .trim()
      .min(3, 'Enter a general arrival or pickup window (e.g., 07:45-08:05).')
      .max(40, 'Time window must be 40 characters or fewer.'),
    message: z
      .string()
      .trim()
      .min(10, 'Message must be at least 10 characters.')
      .max(240, 'Keep community messages under 240 characters.')
  })
  .superRefine((data, ctx) => {
    for (const { field, labels } of findNoticePrivacyIssues(data)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `Privacy guard blocked this post because it appears to contain: ${labels.join(', ')}. Use only a general corridor landmark and school window.`
      });
    }
  });
