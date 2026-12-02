/**
 * Business details shown on the legal and contact pages.
 * Payment providers (Razorpay) require the legal name, a postal address and a
 * phone number to be visible. Empty values are hidden rather than invented:
 * fill them in before going live.
 */
export const BUSINESS = {
  brand: 'Biswa Artifacts',
  website: 'https://biswa.io',
  email: 'hello@biswa.io',
  /** Registered legal name of the person or company that operates the service. */
  legalName: '',
  /** Postal address (lines). */
  address: [] as string[],
  /** Support phone with country code, e.g. "+91 98765 43210". */
  phone: '',
  /** Hours you answer, e.g. "Mon–Sat, 10:00–18:00 IST". */
  supportHours: 'Monday to Saturday, 10:00–18:00 IST',
  /** City whose courts handle disputes, e.g. "Bengaluru". */
  jurisdictionCity: '',
  /** GSTIN, only if registered. */
  gstin: '',
  /** Grievance officer (Indian IT Rules 2021); defaults to the support contact. */
  grievanceOfficer: '',
  /** Date the current versions of the policies take effect. */
  policiesUpdated: '2 December 2026',
};

/** "the operator" wording when the legal name is not filled in yet. */
export const operator = () => BUSINESS.legalName || BUSINESS.brand;
