import { createFileRoute, Link } from '@tanstack/react-router';
import { LegalPage, ContactDetails, Ul, B } from '@/components/legal/LegalPage';
import { BUSINESS } from '@/lib/business';

export const Route = createFileRoute('/payment-terms')({ component: PaymentTermsPage });

function PaymentTermsPage() {
  return (
    <LegalPage
      current="/payment-terms"
      title="Payment Terms"
      summary={<p>You pay once, in Indian rupees, through Razorpay. A plan lasts 30 days and an add-on lasts the days shown on it. <B>Nothing renews or charges you automatically.</B> We remind you by email before a plan ends.</p>}
      sections={[
        { id: 'prices', title: 'Prices', body: <>
          <p>Current prices for plans and add-ons are on the <Link to="/pricing" className="text-accent hover:underline">Pricing</Link> page. They are in Indian rupees (₹). The amount shown in the payment window is the full amount you pay.{BUSINESS.gstin ? ` Our GSTIN is ${BUSINESS.gstin}; GST is included where it applies.` : ''}</p>
          <p>We may change prices for future purchases. A change never affects a plan or add-on you have already paid for.</p>
        </> },
        { id: 'how-to-pay', title: 'How payment works', body: <>
          <p>Payments are processed by <B>Razorpay</B>. You can pay with UPI, debit or credit cards, net banking and supported wallets. Card numbers, UPI PINs and bank passwords go to Razorpay and its banking partners; we never see or store them. We keep a record of each payment (amount, status, method type and Razorpay reference) so we can show it on your Billing page.</p>
        </> },
        { id: 'plans', title: 'Plans', body: <Ul>
          <li>Each paid plan is a <B>one-time payment for 30 days</B> of access, starting when the payment is confirmed.</li>
          <li>Plans <B>do not renew automatically</B>. To continue, buy the plan again before or after it ends. We email you 7, 3 and 1 days before the end.</li>
          <li><B>Renewing early loses nothing:</B> buying the same plan while it is still active adds 30 days after your current end date.</li>
          <li>Buying a <B>different</B> plan while one is active replaces it from that moment. Unused days of the old plan are not carried over or refunded automatically. Contact us if you changed plan by mistake.</li>
          <li>After a plan ends there is a 5-day grace period, then your account follows the Free plan limits as described in the <Link to="/terms" className="text-accent hover:underline">Terms</Link>.</li>
        </Ul> },
        { id: 'addons', title: 'Add-ons', body: <Ul>
          <li>Add-ons add extra limits (artifacts, storage, AI generations and so on) for the number of days shown, starting at purchase. They stack and also do not renew.</li>
          <li><B>Plan Extension</B> adds 7 days to your current paid plan and costs a quarter of that plan's price.</li>
          <li>When an add-on ends, your limits go back to your plan's. Anything above the limit is handled like an ended plan, with the same reminders.</li>
        </Ul> },
        { id: 'failed', title: 'Failed or pending payments', body: <>
          <p>If a payment fails, nothing is activated and you can try again from the Billing page. If money left your account but the payment shows as failed, it is usually returned to you automatically by the bank or Razorpay within <B>5–7 working days</B>. If it isn't, contact us with the payment reference.</p>
          <p>If a payment succeeds but your plan doesn't activate within 30 minutes, contact us and we will activate it or refund you.</p>
        </> },
        { id: 'receipts', title: 'Receipts and records', body: <>
          <p>Every successful, failed and refunded payment appears on your <Link to="/billing" className="text-accent hover:underline">Billing</Link> page. Razorpay also emails a receipt to the address you enter at checkout. If you need a tax invoice, contact us with the payment reference.</p>
        </> },
        { id: 'refunds', title: 'Refunds and chargebacks', body: <>
          <p>Refunds follow our <Link to="/refund" className="text-accent hover:underline">Refund & Cancellation Policy</Link>. Please contact us before raising a chargeback with your bank: we can usually help faster. If a payment is reversed, the plan or add-on it paid for ends.</p>
        </> },
        { id: 'contact', title: 'Billing questions', body: <ContactDetails /> },
      ]}
    />
  );
}
