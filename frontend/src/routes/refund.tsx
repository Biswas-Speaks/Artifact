import { createFileRoute, Link } from '@tanstack/react-router';
import { LegalPage, ContactDetails, Ul, B } from '@/components/legal/LegalPage';

export const Route = createFileRoute('/refund')({ component: RefundPage });

function RefundPage() {
  return (
    <LegalPage
      current="/refund"
      title="Refund & Cancellation Policy"
      summary={<p>Ask within <B>7 days</B> of paying and we give you a <B>full refund</B>, no questions asked. Nothing renews automatically, so there is never a subscription to cancel. Refunds go back to the way you paid, usually within 5–7 working days.</p>}
      sections={[
        { id: 'cancel', title: 'Cancelling', body: <>
          <p>Plans and add-ons are one-time payments that <B>do not renew</B>, so you never need to cancel to avoid a future charge. If you don't buy again, your plan simply ends on its end date and you keep everything it includes until then.</p>
          <p>What happens to your work after a plan ends is explained in the <Link to="/terms" className="text-accent hover:underline">Terms</Link>. In short: 5 days of grace, then extra sites go offline. Nothing is deleted straight away, and renewing brings it all back.</p>
        </> },
        { id: 'eligibility', title: 'When you can get a refund', body: <Ul>
          <li><B>Within 7 days</B> of a plan or add-on payment: full refund, for any reason.</li>
          <li><B>Charged but not activated</B>: if a payment went through but the plan or add-on was never activated, full refund at any time.</li>
          <li><B>Duplicate payments</B>: if you were charged twice for the same purchase, the extra payment is refunded in full.</li>
          <li><B>Service problems</B>: if a fault on our side stopped you using paid features for a significant part of the period, we refund the affected part.</li>
          <li>After 7 days, unused days are not refunded, except as above or where the law requires.</li>
          <li>No refund is given when an account is closed for seriously breaking the <Link to="/terms" className="text-accent hover:underline">Terms</Link>.</li>
        </Ul> },
        { id: 'how', title: 'How to ask for a refund', body: <>
          <p>Use the <Link to="/contact" className="text-accent hover:underline">contact form</Link> and choose "Refund request", or email us. Include your account email and the payment reference from your <Link to="/billing" className="text-accent hover:underline">Billing</Link> page. We reply within 2 working days.</p>
        </> },
        { id: 'processing', title: 'How refunds are paid', body: <Ul>
          <li>Refunds are made through Razorpay to the <B>original payment method</B>: the same card, bank account or UPI ID.</li>
          <li>We start the refund within 2 working days of approving it. Your bank usually shows it within <B>5–7 working days</B>.</li>
          <li>Once refunded, the plan or add-on it paid for ends. Your work follows the normal steps for an ended plan, so nothing is lost straight away.</li>
          <li>The refund appears on your Billing page with its date and amount.</li>
        </Ul> },
        { id: 'failed', title: 'Failed payments', body: <p>If money was taken but the payment failed, you don't need to ask: the bank or Razorpay returns it automatically, usually within 5–7 working days. Contact us if it hasn't arrived after that.</p> },
        { id: 'contact', title: 'Contact', body: <ContactDetails /> },
      ]}
    />
  );
}
