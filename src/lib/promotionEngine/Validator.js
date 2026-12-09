import { normalizeBogoConfig } from "../bogo.js";

/**
 * Safety and validation layer for Promotions.
 * Detects contradictions, circular logic, and structural errors.
 */
export default class Validator {
  static MAX_DEPTH = 5;
  static MAX_NODES = 50;
  static MAX_PAYLOAD_SIZE = 50 * 1024; // 50KB

  /**
   * Performs a comprehensive check of a promotion definition.
   */
  static validate(promotion) {
    const errors = [];
    const warnings = [];
    
    // 0. Payload Hardening
    try {
      const payloadString = JSON.stringify(promotion.conditions);
      if (payloadString.length > this.MAX_PAYLOAD_SIZE) {
        errors.push({ field: 'conditions', message: `AST payload too large (${Math.round(payloadString.length / 1024)}KB). Max 50KB.` });
      }
    } catch (e) {
      errors.push({ field: 'conditions', message: 'Malformed AST: Circular references or non-serializable nodes detected.' });
    }

    // 1. Basic Metadata
    if (promotion.startDate && promotion.endDate) {
      if (new Date(promotion.startDate) >= new Date(promotion.endDate)) {
        errors.push({ field: 'dates', message: 'Start date must be before end date.' });
      }
    }

    // 2. Recursive Condition Validation & Node Counting
    if (promotion.conditions) {
      let nodeCount = 0;
      const countNodes = (node) => {
        nodeCount++;
        if (node.rules) node.rules.forEach(countNodes);
      };
      countNodes(promotion.conditions);

      if (nodeCount > this.MAX_NODES) {
        errors.push({ field: 'conditions', message: `AST contains too many nodes (${nodeCount}). Max 50.` });
      }

      this.validateConditionGroup(promotion.conditions, errors, warnings, 0);
    }

    // 3. Action Validation
    if (!promotion.actions || promotion.actions.length === 0) {
      errors.push({ field: 'actions', message: 'At least one action is required.' });
    } else {
      promotion.actions.forEach((action, index) => {
        this.validateAction(action, index, errors, warnings);
      });
    }

    // 3b. Condition/Action scope mismatch — the single most common promo-authoring mistake:
    // a condition restricts eligibility to specific product(s)/category(s)/collection(s), but
    // the discount action's target is left on its "Entire Cart" default, so the promo silently
    // discounts everything once the eligibility condition is met, not just the triggering
    // item(s). Warn (not block) since a cart-wide reward for buying a qualifying item is
    // sometimes intentional — but it's worth the admin double-checking.
    const scopedConditionFields = new Set();
    const collectScopedFields = (group) => {
      if (!group) return;
      const { rules = [] } = group;
      rules.forEach(rule => {
        if (rule.operator) {
          collectScopedFields(rule);
        } else if (rule.field === 'product_id' || rule.field === 'category_id' || rule.field === 'collection_id') {
          scopedConditionFields.add(rule.field);
        }
      });
    };
    collectScopedFields(promotion.conditions);

    if (scopedConditionFields.size > 0) {
      (promotion.actions || []).forEach((action, index) => {
        if ((action.type === 'percentage_discount' || action.type === 'fixed_discount') && (!action.target || action.target === 'cart')) {
          warnings.push({
            field: `actions.${index}.target`,
            message: 'This promotion only activates for specific product(s)/category/collection, but this action\'s Target is "Entire Cart" — it will discount the WHOLE cart once that condition is met, not just the qualifying item. If you meant to discount only the qualifying item(s), change Target to "Specific Products/Categories/Collections" and pick the same ones here.'
          });
        }
      });
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  static validateConditionGroup(group, errors, warnings, depth) {
    if (depth > this.MAX_DEPTH) {
      errors.push({ field: 'conditions', message: `Max condition nesting depth (${this.MAX_DEPTH}) exceeded.` });
      return;
    }

    const { operator, rules = [] } = group;
    
    if (rules.length === 0 && operator) {
      warnings.push({ field: 'conditions', message: 'Empty condition group detected.' });
    }

    // Contradiction Detection (Subtotal)
    const subtotalRules = rules.filter(r => r.field === 'subtotal');
    if (subtotalRules.length >= 2 && operator === 'AND') {
      const gts = subtotalRules.filter(r => r.op === '>' || r.op === '>=').sort((a,b) => b.value - a.value);
      const lts = subtotalRules.filter(r => r.op === '<' || r.op === '<=').sort((a,b) => a.value - b.value);
      
      if (gts.length > 0 && lts.length > 0) {
        if (gts[0].value > lts[0].value) {
          errors.push({ 
            field: 'conditions', 
            message: `Contradiction: Subtotal cannot be both > ${gts[0].value} and < ${lts[0].value}.` 
          });
        }
      }
    }

    rules.forEach(rule => {
      if (rule.operator) {
        this.validateConditionGroup(rule, errors, warnings, depth + 1);
      } else if (rule.op === 'in' && !Array.isArray(rule.value)) {
        errors.push({
          field: 'conditions',
          message: `Rule for field "${rule.field}" uses "is in list" but its value is not a list.`
        });
      }
    });
  }

  static validateAction(action, index, errors, warnings) {
    if (action.target === 'product' || action.target === 'category' || action.target === 'collection') {
      if ((!action.targetIds || action.targetIds.length === 0) && action.type !== 'bundle' && action.type !== 'bxgy') {
        errors.push({ 
          field: `actions.${index}.targetIds`, 
          message: `Targeted ${action.target} discount requires at least one ID.` 
        });
      }
    }

    if (action.type === 'percentage_discount' && (action.value > 100 || action.value < 0)) {
      errors.push({ field: `actions.${index}.value`, message: 'Percentage discount must be between 0 and 100.' });
    }

    if (action.type === 'fixed_discount' && action.value < 0) {
      errors.push({ field: `actions.${index}.value`, message: 'Fixed discount cannot be negative.' });
    }

    if (action.type === 'fixed_product_price' && (!action.value || action.value <= 0)) {
      errors.push({ field: `actions.${index}.value`, message: 'Fixed product price must be greater than 0.' });
    }

    if (action.type === 'fixed_product_price' && action.target && action.target !== 'product') {
      errors.push({ field: `actions.${index}.target`, message: 'Fixed Product Price only applies to a specific product target — pick "Product" as the scope.' });
    }

    if ((action.type === 'percentage_discount' || action.type === 'fixed_discount' || action.type === 'quantity_tier') && action.target === 'shipping') {
      errors.push({ field: `actions.${index}.target`, message: '"Shipping Fee" is not a valid target for this action type — use the "Free Shipping" action instead.' });
    }

    if (action.type === 'bxgy') {
      const raw = action.bxgyConfig || {};
      const cfg = normalizeBogoConfig(raw);
      const field = `actions.${index}.bxgyConfig`;
      // Missing pools are warnings (an older promotion can still be paused / archived); the engine gives nothing.
      if (cfg.buyType !== 'all' && cfg.buyIds.length === 0) {
        warnings.push({ field, message: 'Choose what the customer must buy, or this offer will never apply.' });
      }
      if (cfg.mode === 'gift' && cfg.getIds.length === 0) {
        warnings.push({ field, message: 'Choose the gift product, or this offer will never apply.' });
      } else if (cfg.mode === 'any' && cfg.getType !== 'all' && cfg.getIds.length === 0) {
        warnings.push({ field, message: 'Choose which items can be free, or this offer will never apply.' });
      }
      if (raw.discountType === 'percentage' && (Number(raw.discountValue) < 0 || Number(raw.discountValue) > 100)) {
        errors.push({ field, message: 'The percentage off the free item must be between 0 and 100.' });
      }
      if (raw.discountType === 'fixed' && Number(raw.discountValue) < 0) {
        errors.push({ field, message: 'The amount off the free item cannot be negative.' });
      }
      if (raw.maxFreeValue !== null && raw.maxFreeValue !== undefined && raw.maxFreeValue !== '' && Number(raw.maxFreeValue) < 0) {
        errors.push({ field, message: '"Free item worth up to" cannot be negative.' });
      }
      if (raw.maxFreeItems !== null && raw.maxFreeItems !== undefined && raw.maxFreeItems !== '' && !(Number(raw.maxFreeItems) >= 1)) {
        errors.push({ field, message: '"Max free items per order" must be 1 or more (or left empty).' });
      }
    }

    if (action.type === 'quantity_tier') {
      if (!action.quantityTiers || action.quantityTiers.length === 0) {
        errors.push({ field: `actions.${index}.quantityTiers`, message: 'Quantity tiers cannot be empty.' });
      } else {
        action.quantityTiers.forEach((tier, tIdx) => {
          if (!tier.quantity || tier.quantity <= 0) {
            errors.push({ field: `actions.${index}.quantityTiers.${tIdx}.quantity`, message: 'Tier quantity must be greater than 0.' });
          }
          if (!tier.value || tier.value <= 0) {
            errors.push({ field: `actions.${index}.quantityTiers.${tIdx}.value`, message: 'Tier value must be greater than 0.' });
          }
        });
      }
    }

    if (action.type === 'bundle') {
      const config = action.bundleConfig || {};
      if (!config.products || config.products.length === 0) {
        errors.push({ field: `actions.${index}.bundleConfig.products`, message: 'Bundle products cannot be empty.' });
      } else {
        config.products.forEach((prod, pIdx) => {
          if (!prod.productId) {
            errors.push({ field: `actions.${index}.bundleConfig.products.${pIdx}.productId`, message: 'Bundle product ID is required.' });
          }
          if (!prod.quantity || prod.quantity <= 0) {
            errors.push({ field: `actions.${index}.bundleConfig.products.${pIdx}.quantity`, message: 'Bundle product quantity must be greater than 0.' });
          }
        });
      }
      if (!config.value || config.value <= 0) {
        errors.push({ field: `actions.${index}.bundleConfig.value`, message: 'Bundle value must be greater than 0.' });
      }
    }
  }
}
