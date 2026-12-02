/** VIP Call status code -> our lead status (unknown codes leave the status unchanged). */
export function vipCallToLeadStatus(code: string | null | undefined): string | null {
  switch ((code || '').toLowerCase()) {
    // Approved by Aroundhome (fee confirmed, paid in due_month) counts as a sale
    case 'approved':
    case 'accepted':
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
