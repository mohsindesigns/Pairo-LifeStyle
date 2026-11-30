// One-time backfill: orders cancelled before payment was taken still show payment status "Pending" (or "Failed").
// From now on cancelling sets it to "Cancelled" automatically (src/models/Order.js); this fixes the existing ones and
// switches off any Stripe payment link still open on them, so nobody can pay for a cancelled order.
// Paid / refunded orders are not touched. Safe to re-run.
//
//   node src/scripts/backfill-cancelled-payment-status.js           # show what would change
//   node src/scripts/backfill-cancelled-payment-status.js --apply   # change it
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env.local') });
dotenv.config({ path: path.join(__dirname, '../../.env') });

const apply = process.argv.includes('--apply');

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/pairo';
  await mongoose.connect(uri);
  const orders = mongoose.connection.collection('orders');

  const filter = { status: 'Cancelled', 'payment.status': { $in: ['Pending', 'Failed', null] } };
  const found = await orders.find(filter, { projection: { orderNumber: 1, 'payment.status': 1, paymentLink: 1 } }).toArray();
  console.log(`${found.length} cancelled order(s) with an unpaid payment status.`);
  for (const o of found) {
    console.log(`  #${o.orderNumber}: payment ${o.payment?.status || '(none)'} -> Cancelled${o.paymentLink?.stripePaymentLinkId && o.paymentLink.active !== false ? ' (+ switch off payment link)' : ''}`);
  }
  if (!apply) {
    console.log('\nDry run. Re-run with --apply to change these.');
    return;
  }

  const res = await orders.updateMany(filter, { $set: { 'payment.status': 'Cancelled' } });
  console.log(`Updated ${res.modifiedCount} order(s).`);

  const withLinks = found.filter((o) => o.paymentLink?.stripePaymentLinkId && o.paymentLink.active !== false);
  if (withLinks.length) {
    if (!process.env.STRIPE_SECRET_KEY) {
      console.warn('STRIPE_SECRET_KEY not set: payment links were not switched off in Stripe.');
    } else {
      const Stripe = require('stripe');
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      for (const o of withLinks) {
        try {
          await stripe.paymentLinks.update(o.paymentLink.stripePaymentLinkId, { active: false });
          await orders.updateOne({ _id: o._id }, { $set: { 'paymentLink.active': false } });
          console.log(`  switched off payment link for #${o.orderNumber}`);
        } catch (e) {
          console.error(`  could not switch off payment link for #${o.orderNumber}: ${e.message}`);
        }
      }
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
