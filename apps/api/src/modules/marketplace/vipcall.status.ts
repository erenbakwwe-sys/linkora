/** VIP Call status code -> our lead status (unknown codes leave the status unchanged). */
export function vipCallToLeadStatus(code: string | null | undefined): string | null {
  switch ((code || '').toLowerCase()) {
    case 'approved':
    case 'accepted':
      return 'CONFIRMED';
    case 'paid':
    case 'sold':
      return 'SOLD';
    case 'qc_rejected':
    case 'rejected':
    case 'storno':
      return 'STORNO';
    case 'returned':
    case 'qc_returned':
      return 'RETURNED';
    default:
      return null;
  }
}
