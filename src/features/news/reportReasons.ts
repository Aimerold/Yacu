export type ReportReason = {
  value: string;
  label: string;
};

export const REPORT_REASONS: ReportReason[] = [
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'harassment', label: 'Harassment or threats' },
  { value: 'spam', label: 'Spam or advertising' },
  { value: 'impersonation', label: 'Impersonation' },
];
