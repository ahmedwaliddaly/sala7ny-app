// Text used only by the admin dashboard.
export const en = {
  'nav.admin': 'Admin',
  'a.title': 'Platform',
  'a.centers': 'Centers',
  'a.approve': 'Approve',
  'a.reject': 'Reject',
  'a.suspend': 'Suspend',
  'a.status': 'Status',
  'a.contact': 'Contact',
  'a.st.pending': 'Waiting',
  'a.st.approved': 'Live',
  'a.st.rejected': 'Rejected',
  'a.st.suspended': 'Suspended',
  'a.pending': 'Waiting for approval',
  'auth.sub.admin': 'For the Sala7ny team.',
} as const;

export const ar: Record<keyof typeof en, string> = {
  'nav.admin': 'الإدارة',
  'a.title': 'المنصة',
  'a.centers': 'المراكز',
  'a.approve': 'موافقة',
  'a.reject': 'رفض',
  'a.suspend': 'إيقاف',
  'a.status': 'الحالة',
  'a.contact': 'التواصل',
  'a.st.pending': 'مستني',
  'a.st.approved': 'شغال',
  'a.st.rejected': 'مرفوض',
  'a.st.suspended': 'موقوف',
  'a.pending': 'مستني الموافقة',
  'auth.sub.admin': 'لفريق صلّحني.',
};
