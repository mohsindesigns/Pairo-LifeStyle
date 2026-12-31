import dbConnect from "../db.js";
import Affiliate from "../../models/Affiliate.js";
import AffiliateCommission from "../../models/AffiliateCommission.js";
import AffiliateSettings from "../../models/AffiliateSettings.js";
import AffiliateLedger from "../../models/AffiliateLedger.js";
import mongoose from "mongoose";
import { formatPrice, normalizeCurrency } from "../money.js";
import { getStoreCurrency } from "../storeCurrency-server.js";

// Money in ledger texts the affiliate reads: "$12.5" (USD, as before) or "Rs 3,500" (the store currency).
const ledgerMoney = (n, currency) => (normalizeCurrency(currency) === "USD" ? `$${n}` : formatPrice(n, currency));

export class CommissionEngine {
  /**
   * Calculate and save a pending commission for an order.
   * Runs inside the database session when called during checkout transaction.
   */
  static async calculateCommission(order, affiliate, session = null) {
    await dbConnect();
    
    // 1. Get global settings for snapshot fallback
    let settings = await AffiliateSettings.findOne();
    if (session) settings = await AffiliateSettings.findOne().session(session);
    
    if (!settings) {
      settings = { defaultCommissionRate: 5, minimumPayoutAmount: 50 };
    }

    const rate = affiliate.commissionRate !== undefined && affiliate.commissionRate !== null
      ? affiliate.commissionRate
      : (settings.defaultCommissionRate || 5);
    const commissionType = affiliate.commissionType || 'Percentage';

    // subtotal from order financials
    const subtotal = order.financials?.subtotal || 0;
    
    let commissionAmount = 0;
    if (commissionType === 'Fixed') {
      const totalQty = (order.items || []).reduce((sum, item) => sum + (item.quantity || 1), 0);
      commissionAmount = Math.round((totalQty * rate) * 100) / 100;
    } else {
      commissionAmount = Math.round((subtotal * (rate / 100)) * 100) / 100; // Round to 2 decimal places
    }

    // Build the snapshot for absolute historical persistence
    const productPrices = (order.items || []).map(item => ({
      productId: item.productId,
      name: item.name,
      price: item.priceAtPurchase,
      quantity: item.quantity
    }));

    const commissionData = {
      affiliateId: affiliate._id,
      orderId: order._id,
      orderNumber: order.orderNumber,
      subtotal,
      commissionAmount,
      commissionType,
      status: 'Pending',
      snapshot: {
        commissionRate: rate,
        commissionType,
        productPrices,
        discountTotal: order.financials?.discountTotal || 0,
        shippingCost: order.financials?.shippingCost || 0,
        tax: order.financials?.tax || 0,
        globalSettingsSnapshot: settings
      }
    };

    let commission;
    if (session) {
      [commission] = await AffiliateCommission.create([commissionData], { session });
    } else {
      commission = await AffiliateCommission.create(commissionData);
    }

    console.log(`[CommissionEngine] Calculated pending commission of $${commissionAmount} for order #${order.orderNumber} (Affiliate: ${affiliate.referralCode})`);
    return commission;
  }

  /**
   * Approve a pending commission, transferring amount to the affiliate's balance via the immutable Ledger
   */
  static async approveCommission(commissionId, session = null) {
    await dbConnect();
    
    const query = AffiliateCommission.findById(commissionId);
    if (session) query.session(session);
    const commission = await query;
    
    if (!commission) throw new Error("Commission not found");

    if (commission.status !== 'Pending') {
      console.log(`[CommissionEngine] Commission ${commissionId} is already in state: ${commission.status}. Skipping approval.`);
      return commission;
    }

    commission.status = 'Approved';
    if (session) {
      await commission.save({ session });
    } else {
      await commission.save();
    }

    // Record Credit in the Immutable Financial Ledger (updating Affiliate balance atomically)
    await AffiliateLedger.record({
      affiliateId: commission.affiliateId,
      type: 'Credit',
      amount: commission.commissionAmount,
      source: 'Commission',
      referenceModel: 'AffiliateCommission',
      referenceId: commission._id,
      description: `Commission approved for order #${commission.orderNumber}`
    }, session);

    console.log(`[CommissionEngine] Approved commission of $${commission.commissionAmount} for affiliate: ${commission.affiliateId}`);
    return commission;
  }

  /**
   * Reverse an approved commission (supports pro-rata partial reversals on partial refunds)
   */
  static async reverseCommission(orderId, reason = "Refunded", refundAmount = null, session = null) {
    await dbConnect();
    
    const query = AffiliateCommission.find({ orderId, status: 'Approved' });
    if (session) query.session(session);
    const commissions = await query;
    
    for (const commission of commissions) {
      const affiliateQuery = Affiliate.findById(commission.affiliateId);
      if (session) affiliateQuery.session(session);
      const affiliate = await affiliateQuery;
      if (!affiliate) continue;

      if (refundAmount !== null && refundAmount > 0) {
        // Calculate the ratio of the refund relative to the order subtotal
        const originalSubtotal = commission.subtotal || 1;
        const refundRatio = Math.min(1, Number(refundAmount) / originalSubtotal);
        const targetReversal = Math.round((commission.commissionAmount * refundRatio) * 100) / 100;

        // Cap cumulative reversals at the commission actually earned, so a duplicate or
        // repeated refund event can never drive the affiliate's balance more negative than
        // the original commission. Also marks the commission Reversed once fully clawed back
        // (previously the partial path never updated status, so it stayed 'Approved' forever).
        const alreadyReversed = commission.reversedAmount || 0;
        const remaining = Math.max(0, Math.round((commission.commissionAmount - alreadyReversed) * 100) / 100);
        const reversalAmount = Math.min(targetReversal, remaining);

        if (reversalAmount <= 0) continue;

        commission.reversedAmount = Math.round((alreadyReversed + reversalAmount) * 100) / 100;
        if (commission.reversedAmount >= commission.commissionAmount - 0.005) {
          commission.status = 'Reversed';
        }
        if (session) {
          await commission.save({ session });
        } else {
          await commission.save();
        }

        // Record a Debit in the Immutable Ledger (deducts from balance)
        await AffiliateLedger.record({
          affiliateId: affiliate._id,
          type: 'Debit',
          amount: reversalAmount,
          source: 'Reversal',
          referenceModel: 'AffiliateCommission',
          referenceId: commission._id,
          description: `Partial reversal of ${ledgerMoney(reversalAmount, await getStoreCurrency())} due to partial refund of ${ledgerMoney(refundAmount, await getStoreCurrency())} (Order #${commission.orderNumber})`
        }, session);

        console.log(`[CommissionEngine] Partially reversed commission of $${reversalAmount} for affiliate ${affiliate.referralCode}. Refund amount: $${refundAmount}`);
      } else {
        // Full reversal
        commission.status = 'Reversed';
        if (session) {
          await commission.save({ session });
        } else {
          await commission.save();
        }

        // Record full Debit reversal in ledger
        await AffiliateLedger.record({
          affiliateId: affiliate._id,
          type: 'Debit',
          amount: commission.commissionAmount,
          source: 'Reversal',
          referenceModel: 'AffiliateCommission',
          referenceId: commission._id,
          description: `Full commission reversal for order #${commission.orderNumber}`
        }, session);

        console.log(`[CommissionEngine] Fully reversed commission of $${commission.commissionAmount} for affiliate ${affiliate.referralCode}`);
      }
    }
  }

  /**
   * Cancel a pending commission (e.g. order cancelled before delivery)
   */
  static async cancelCommission(orderId, session = null) {
    await dbConnect();
    const query = { orderId, status: 'Pending' };
    const update = { $set: { status: 'Cancelled' } };
    
    let result;
    if (session) {
      result = await AffiliateCommission.updateMany(query, update).session(session);
    } else {
      result = await AffiliateCommission.updateMany(query, update);
    }
    
    console.log(`[CommissionEngine] Cancelled ${result.modifiedCount} pending commissions for orderId: ${orderId}`);
  }
}
