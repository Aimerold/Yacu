import { supabase } from '@/lib/supabase';

export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'inappropriate'
  | 'impersonation'
  | 'other';

export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'spam', label: 'Spam or advertising' },
  { value: 'harassment', label: 'Harassment or threats' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'impersonation', label: 'Impersonation' },
  { value: 'other', label: 'Other' },
];

/** Signale un utilisateur. */
export async function reportUser(params: {
  reportedUserId: string;
  reason: ReportReason;
  details?: string;
}): Promise<void> {
  const details = params.details?.trim();

  const { error } = await supabase.from('reports').insert({
    reported_user_id: params.reportedUserId,
    reason: params.reason,
    details: details ? details : null,
  });

  if (error) throw new Error(error.message);
}