import { createFileRoute, Link } from '@tanstack/react-router';
import { LegalPage, ContactDetails, Ul, B } from '@/components/legal/LegalPage';
import { BUSINESS } from '@/lib/business';

export const Route = createFileRoute('/shipping')({ component: ShippingPage });

function ShippingPage() {
  return (
    <LegalPage
      current="/shipping"
      title="Shipping & Delivery Policy"
      summary={<p>{BUSINESS.brand} is an online service. <B>Nothing is shipped.</B> Plans and add-ons are delivered to your account instantly once payment is confirmed, with no delivery charges.</p>}
      sections={[
        { id: 'what', title: 'What you receive', body: <p>Everything we sell is digital: access to plan features and extra limits in your {BUSINESS.brand} account. There are no physical goods, so there is no shipping address, courier or delivery fee.</p> },
        { id: 'when', title: 'Delivery time', body: <Ul>
          <li>Plans and add-ons are <B>activated automatically</B>, usually within a few seconds of Razorpay confirming the payment.</li>
          <li>You'll see the change on your <Link to="/billing" className="text-accent hover:underline">Billing</Link> page and in your limits straight away. No reload is needed.</li>
          <li>Occasionally a bank confirms a payment late. Activation then happens as soon as the confirmation reaches us, normally within 30 minutes.</li>
        </Ul> },
        { id: 'where', title: 'Where it is delivered', body: <p>To the {BUSINESS.brand} account that was signed in when you paid. The service is available worldwide, wherever {BUSINESS.website.replace('https://', '')} can be reached.</p> },
        { id: 'problems', title: 'If it hasn’t arrived', body: <>
          <p>If your plan or add-on isn't active 30 minutes after a successful payment, contact us with the payment reference. We will activate it or refund you in full, as described in the <Link to="/refund" className="text-accent hover:underline">Refund Policy</Link>.</p>
          <ContactDetails />
        </> },
      ]}
    />
  );
}
