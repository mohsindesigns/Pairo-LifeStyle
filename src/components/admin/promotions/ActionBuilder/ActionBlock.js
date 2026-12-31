import React, { useMemo } from 'react';
import { Trash2, X } from 'lucide-react';
import ThemedSelect from "@/components/ui/ThemedSelect";
import { normalizeBogoConfig, bogoSummary, bogoExample, isBogoConfigured } from "@/lib/bogo";
import { useMoney } from "@/lib/useStoreCurrency";

const MultiSelect = ({ selectedIds = [], options = [], onChange, placeholder = "Select item...", label }) => {
  const handleAdd = (id) => {
    if (id && !selectedIds.includes(id)) {
      onChange([...selectedIds, id]);
    }
  };

  const handleRemove = (id) => {
    onChange(selectedIds.filter(selected => selected !== id));
  };

  return (
    <div className="flex flex-col gap-2">
      <ThemedSelect
        value=""
        onChange={(e) => handleAdd(e.target.value)}
        aria-label={label || placeholder}
        className="wp-select wp-full"
      >
        <option value="">{placeholder}</option>
        {options.map(opt => (
          <option key={opt._id || opt.id} value={opt._id?.toString() || opt.id}>
            {opt.name}
          </option>
        ))}
      </ThemedSelect>
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5 overflow-y-auto" style={{ maxHeight: 140 }}>
          {selectedIds.map(id => {
            const option = options.find(opt => (opt._id?.toString() || opt.id) === id);
            return (
              <span key={id} className="wp-chip" style={{ maxWidth: '100%' }}>
                <span className="truncate">{option ? option.name : id}</span>
                <button
                  type="button"
                  onClick={() => handleRemove(id)}
                  aria-label={`Remove ${option ? option.name : id}`}
                  className="min-w-6 min-h-6 max-[782px]:min-w-10 max-[782px]:min-h-10"
                  style={{ justifyContent: 'center', alignItems: 'center' }}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

// Small presentational helpers (layout only).
const Field = ({ label, children, className = '' }) => (
  <label className={`block min-w-0 ${className}`}>
    <span className="wp-label">{label}</span>
    {children}
  </label>
);

const Group = ({ title, aside, children }) => (
  <div className="min-w-0" style={{ border: '1px solid var(--wp-border-2)', background: 'var(--wp-alt)', padding: 12 }}>
    <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 10 }}>
      <h3 className="wp-strong flex-1" style={{ fontSize: 13, margin: 0 }}>{title}</h3>
      {aside}
    </div>
    <div className="flex flex-col gap-3">{children}</div>
  </div>
);

const iconBtnDanger = { borderColor: 'var(--wp-danger)', color: 'var(--wp-danger)', padding: 0, minWidth: 40 };

export default function ActionBlock({ action, index, onUpdate, onRemove, catalogData }) {
  const { products = [], categories = [], collections = [] } = catalogData || {};
  // Amounts are in the store currency ("$" / "Rs").
  const sym = useMoney().symbol.trim();
  const types = [
    { value: 'percentage_discount', label: 'Percentage Discount' },
    { value: 'fixed_discount', label: 'Fixed Amount Discount' },
    { value: 'free_shipping', label: 'Free Shipping' },
    { value: 'fixed_product_price', label: 'Fixed Product Price' },
    { value: 'bxgy', label: 'Buy X Get Y (BOGO)' },
    { value: 'quantity_tier', label: 'Quantity Break / Tiered Pricing' },
    { value: 'bundle', label: 'Product Bundle' },
  ];

  // "Shipping Fee" is intentionally not offered here: ActionExecutor only ever
  // reads target as cart/product/category/collection for these action types,
  // so a "shipping" target silently discounted the entire cart subtotal instead
  // (or, for quantity_tier, always computed $0). Free Shipping is its own
  // dedicated action type below, not a target of these actions.
  // Fixed Product Price can only apply to specific products. Its "Applies to" list has that single choice, which can
  // never fire a change event, so the stored target used to stay "cart" and the product picker never appeared.
  const target = action.type === 'fixed_product_price' ? 'product' : action.target;
  const targets = action.type === 'fixed_product_price'
    ? [{ value: 'product', label: 'Specific Products' }]
    : [
        { value: 'cart', label: 'Entire Cart' },
        { value: 'product', label: 'Specific Products' },
        { value: 'category', label: 'Specific Categories' },
        { value: 'collection', label: 'Specific Collections' },
      ];

  // Helper to add a new quantity break tier
  const handleAddTier = () => {
    const tiers = action.quantityTiers ? [...action.quantityTiers] : [];
    tiers.push({ quantity: 1, priceType: 'per_unit', value: 0 });
    onUpdate(index, 'quantityTiers', tiers);
  };

  // Helper to update a specific tier field
  const handleUpdateTier = (tIdx, field, val) => {
    const tiers = [...action.quantityTiers];
    tiers[tIdx] = { ...tiers[tIdx], [field]: val };
    onUpdate(index, 'quantityTiers', tiers);
  };

  // Helper to remove a tier
  const handleRemoveTier = (tIdx) => {
    const tiers = action.quantityTiers.filter((_, i) => i !== tIdx);
    onUpdate(index, 'quantityTiers', tiers);
  };

  // Helper to add product to bundle
  const handleAddBundleProduct = () => {
    const config = action.bundleConfig || { products: [], priceType: 'fixed_price', value: 0 };
    const prods = config.products ? [...config.products] : [];
    prods.push({ productId: '', quantity: 1 });
    onUpdate(index, 'bundleConfig', { ...config, products: prods });
  };

  // Helper to update bundle product
  const handleUpdateBundleProduct = (pIdx, field, val) => {
    const config = { ...action.bundleConfig };
    const prods = [...config.products];
    prods[pIdx] = { ...prods[pIdx], [field]: val };
    config.products = prods;
    onUpdate(index, 'bundleConfig', config);
  };

  // Helper to remove bundle product
  const handleRemoveBundleProduct = (pIdx) => {
    const config = { ...action.bundleConfig };
    config.products = config.products.filter((_, i) => i !== pIdx);
    onUpdate(index, 'bundleConfig', config);
  };

  const targetNoun = target === 'product' ? 'Products' : target === 'category' ? 'Categories' : 'Collections';

  return (
    <div className="min-w-0" style={{ border: '1px solid var(--wp-border)', background: '#fff', marginBottom: 12 }}>
      {/* Action Header */}
      <div className="flex items-center gap-2" style={{ minHeight: 40, padding: '0 12px', background: 'var(--wp-alt)', borderBottom: '1px solid var(--wp-border-2)' }}>
        <span className="wp-strong flex-1">Action #{index + 1}</span>
        <button type="button" onClick={() => onRemove(index)} className="wp-btn" style={iconBtnDanger} aria-label={`Remove action ${index + 1}`}>
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Action Settings */}
      <div className="flex flex-col gap-4" style={{ padding: 12 }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Discount type">
            <ThemedSelect
              value={action.type}
              onChange={(e) => onUpdate(index, 'type', e.target.value)}
              className="wp-select wp-full"
            >
              {types.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </ThemedSelect>
          </Field>

          {action.type !== 'bxgy' && action.type !== 'bundle' && (
            <Field label="Applies to">
              <ThemedSelect
                value={target}
                onChange={(e) => onUpdate(index, 'target', e.target.value)}
                className="wp-select wp-full"
              >
                {targets.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </ThemedSelect>
            </Field>
          )}
        </div>

        {/* BOGO (Buy X Get Y): rules in src/lib/bogo.js, which also words the live summary below */}
        {action.type === 'bxgy' && (
          <BogoSettings action={action} index={index} onUpdate={onUpdate} products={products} categories={categories} collections={collections} />
        )}

        {/* QUANTITY TIER BLOCK */}
        {action.type === 'quantity_tier' && (
          <Group
            title="Quantity breaks"
            aside={
              <button type="button" onClick={handleAddTier} className="wp-btn">
                Add tier
              </button>
            }
          >
            {(action.quantityTiers || []).map((tier, tIdx) => (
              <div key={tIdx} className="flex flex-wrap items-end gap-2" style={{ background: '#fff', border: '1px solid var(--wp-border-2)', padding: 8 }}>
                <Field label="Min qty" className="flex-1" >
                  <input
                    type="number"
                    value={tier.quantity}
                    onChange={(e) => handleUpdateTier(tIdx, 'quantity', parseInt(e.target.value) || 1)}
                    className="wp-input wp-full"
                    style={{ minWidth: 80 }}
                  />
                </Field>
                <Field label="Price type" className="flex-1">
                  <ThemedSelect
                    value={tier.priceType}
                    onChange={(e) => handleUpdateTier(tIdx, 'priceType', e.target.value)}
                    className="wp-select wp-full"
                    style={{ minWidth: 120 }}
                  >
                    <option value="per_unit">Price/Unit</option>
                    <option value="total">Total Price</option>
                    <option value="percentage">% Discount</option>
                    <option value="fixed_discount">{sym} Discount</option>
                  </ThemedSelect>
                </Field>
                <Field label="Value" className="flex-1">
                  <input
                    type="number"
                    value={tier.value}
                    onChange={(e) => handleUpdateTier(tIdx, 'value', parseFloat(e.target.value) || 0)}
                    className="wp-input wp-full"
                    style={{ minWidth: 80 }}
                  />
                </Field>
                <button
                  type="button"
                  onClick={() => handleRemoveTier(tIdx)}
                  className="wp-btn"
                  style={iconBtnDanger}
                  aria-label={`Remove tier ${tIdx + 1}`}
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            {(!action.quantityTiers || action.quantityTiers.length === 0) && (
              <p className="wp-muted" style={{ margin: 0, padding: 12, textAlign: 'center', border: '1px dashed var(--wp-border)', background: '#fff' }}>
                No quantity tiers defined. Click &quot;Add tier&quot; above.
              </p>
            )}

            {(target === 'product' || target === 'category' || target === 'collection') && (
              <div className="min-w-0">
                <span className="wp-label">Qualifying target {targetNoun}</span>
                <MultiSelect
                  selectedIds={action.targetIds || []}
                  options={target === 'product' ? products : target === 'category' ? categories : collections}
                  onChange={(vals) => onUpdate(index, 'targetIds', vals)}
                  placeholder={`Choose qualifying ${targetNoun}...`}
                />
              </div>
            )}
          </Group>
        )}

        {/* PRODUCT BUNDLE BLOCK */}
        {action.type === 'bundle' && (
          <Group
            title="Bundle requirements"
            aside={
              <button type="button" onClick={handleAddBundleProduct} className="wp-btn">
                Add product
              </button>
            }
          >
            {((action.bundleConfig || {}).products || []).map((prod, pIdx) => (
              <div key={pIdx} className="flex flex-wrap items-end gap-2" style={{ background: '#fff', border: '1px solid var(--wp-border-2)', padding: 8 }}>
                <Field label="Product" className="flex-1" >
                  <ThemedSelect
                    value={prod.productId}
                    onChange={(e) => handleUpdateBundleProduct(pIdx, 'productId', e.target.value)}
                    className="wp-select wp-full"
                    style={{ minWidth: 160 }}
                  >
                    <option value="">-- Select Product --</option>
                    {products.map(p => (
                      <option key={p._id || p.id} value={p._id?.toString() || p.id}>
                        {p.name}
                      </option>
                    ))}
                  </ThemedSelect>
                </Field>
                <Field label="Quantity">
                  <input
                    type="number"
                    value={prod.quantity}
                    onChange={(e) => handleUpdateBundleProduct(pIdx, 'quantity', parseInt(e.target.value) || 1)}
                    className="wp-input"
                    style={{ width: 90 }}
                  />
                </Field>
                <button
                  type="button"
                  onClick={() => handleRemoveBundleProduct(pIdx)}
                  className="wp-btn"
                  style={iconBtnDanger}
                  aria-label={`Remove bundle product ${pIdx + 1}`}
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            {(!action.bundleConfig?.products || action.bundleConfig.products.length === 0) && (
              <p className="wp-muted" style={{ margin: 0, padding: 12, textAlign: 'center', border: '1px dashed var(--wp-border)', background: '#fff' }}>
                No bundle products defined. Click &quot;Add product&quot; above.
              </p>
            )}

            {/* Bundle Discount / Pricing */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Bundle pricing type">
                <ThemedSelect
                  value={action.bundleConfig?.priceType || 'fixed_price'}
                  onChange={(e) => onUpdate(index, 'bundleConfig', { ...action.bundleConfig, priceType: e.target.value })}
                  className="wp-select wp-full"
                >
                  <option value="fixed_price">Fixed Bundle Price</option>
                  <option value="discount_percentage">Percentage Discount</option>
                  <option value="discount_fixed">Fixed Amount Discount</option>
                </ThemedSelect>
              </Field>
              <Field label="Bundle price / value">
                <input
                  type="number"
                  value={action.bundleConfig?.value || 0}
                  onChange={(e) => onUpdate(index, 'bundleConfig', { ...action.bundleConfig, value: parseFloat(e.target.value) || 0 })}
                  className="wp-input wp-full"
                />
              </Field>
            </div>
          </Group>
        )}

        {/* standard discount/fixed pricing inputs for general targets */}
        {action.type !== 'bxgy' && action.type !== 'quantity_tier' && action.type !== 'bundle' && action.type !== 'free_shipping' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={`Discount value (${action.type === 'fixed_discount' || action.type === 'fixed_product_price' ? sym : '%'})`}>
              <input
                type="number"
                min="0"
                max={action.type === 'percentage_discount' ? 100 : undefined}
                value={action.value || 0}
                onChange={(e) => onUpdate(index, 'value', Math.max(0, parseFloat(e.target.value) || 0))}
                className="wp-input wp-full"
              />
            </Field>
            {(target === 'product' || target === 'category' || target === 'collection') && (
              <div className="min-w-0">
                <span className="wp-label">Target {targetNoun}</span>
                <MultiSelect
                  selectedIds={action.targetIds || []}
                  options={target === 'product' ? products : target === 'category' ? categories : collections}
                  onChange={(vals) => onUpdate(index, 'targetIds', vals)}
                  placeholder={`Choose target ${targetNoun}...`}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Buy X Get Y

const poolOptions = { product: 'products', category: 'categories', collection: 'collections' };
const poolNouns = { product: 'products', category: 'categories', collection: 'collections' };
const optionalNumber = (v) => (v === '' || v === null || v === undefined ? null : Math.max(0, Number(v) || 0));

function BogoSettings({ action, index, onUpdate, products, categories, collections }) {
  const { currency, symbol } = useMoney();
  const sym = symbol.trim();
  const raw = action.bxgyConfig || {};
  const cfg = normalizeBogoConfig(raw);
  const set = (patch) => onUpdate(index, 'bxgyConfig', { ...raw, ...patch });
  const catalog = { products, categories, collections };
  const listFor = (type) => catalog[poolOptions[type]] || [];
  const names = useMemo(() => {
    const byId = (list) => Object.fromEntries((list || []).map((x) => [String(x._id || x.id), x.name]));
    return { products: byId(products), categories: byId(categories), collections: byId(collections) };
  }, [products, categories, collections]);
  const summary = bogoSummary(cfg, names, currency);
  const example = bogoExample(cfg, products, names, currency);
  const mode = cfg.mode;
  const buyType = raw.buyType || 'product';
  const getType = raw.getType || 'product';

  const chooseMode = (next) => {
    if (next === mode) return;
    if (next === 'gift') set({ getMode: 'gift', getType: 'product', getTargetIds: [], mustBeSameProduct: false });
    // "Any item from": start from the buy pool (the usual "buy 2 get the cheapest of 3 free").
    else set({ getMode: 'any', getType: buyType, getTargetIds: [...(raw.buyTargetIds || [])] });
  };

  return (
    <div className="flex flex-col gap-3">
      <Group title="When the customer buys">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Quantity">
            <input
              type="number"
              min="1"
              value={raw.buyQty || 1}
              onChange={(e) => set({ buyQty: Math.max(1, parseInt(e.target.value) || 1) })}
              className="wp-input wp-full"
            />
          </Field>
          <Field label="From" className="sm:col-span-2">
            <ThemedSelect
              value={buyType}
              onChange={(e) => set({ buyType: e.target.value, buyTargetIds: [] })}
              className="wp-select wp-full"
            >
              <option value="product">Specific products</option>
              <option value="category">Specific categories</option>
              <option value="collection">Specific collections</option>
              <option value="all">Any product (the whole store)</option>
            </ThemedSelect>
          </Field>
        </div>
        {buyType !== 'all' && (
          <div className="min-w-0">
            <span className="wp-label">Qualifying {poolNouns[buyType]}</span>
            <MultiSelect
              selectedIds={raw.buyTargetIds || []}
              options={listFor(buyType)}
              onChange={(vals) => set({ buyTargetIds: vals })}
              placeholder={`Choose ${poolNouns[buyType]}...`}
              label={`Add a qualifying ${buyType}`}
            />
          </div>
        )}
      </Group>

      <Group title="What the customer gets">
        <div className="flex flex-col gap-1" role="radiogroup" aria-label="What the customer gets">
          <label className="wp-check">
            <input type="radio" name={`bogo-mode-${index}`} checked={mode === 'any'} onChange={() => chooseMode('any')} />
            <span>Any item from these products / categories / collections / the whole store</span>
          </label>
          <label className="wp-check">
            <input type="radio" name={`bogo-mode-${index}`} checked={mode === 'gift'} onChange={() => chooseMode('gift')} />
            <span>A specific gift product</span>
          </label>
        </div>

        {mode === 'gift' ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Gifts per offer">
                <input
                  type="number"
                  min="1"
                  value={raw.getQty || 1}
                  onChange={(e) => set({ getQty: Math.max(1, parseInt(e.target.value) || 1) })}
                  className="wp-input wp-full"
                />
              </Field>
              <div className="min-w-0 sm:col-span-2">
                <span className="wp-label">Gift product</span>
                <MultiSelect
                  selectedIds={raw.getTargetIds || []}
                  options={products}
                  onChange={(vals) => set({ getTargetIds: vals })}
                  placeholder="Choose the gift product..."
                  label="Add a gift product"
                />
              </div>
            </div>
            <p className="wp-desc">
              Once the cart meets the buy requirement, the cart and the cart drawer offer the gift and the shopper picks its size.
              A gift with no sizes to choose is added automatically (the shopper can remove it). If the gift is already in the cart,
              that item is the free one. If the cart stops qualifying, a gift the store added is taken out again; a gift the shopper
              added themselves goes back to its normal price.
            </p>
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Quantity free">
                <input
                  type="number"
                  min="1"
                  value={raw.getQty || 1}
                  onChange={(e) => set({ getQty: Math.max(1, parseInt(e.target.value) || 1) })}
                  className="wp-input wp-full"
                />
              </Field>
              <Field label="From" className="sm:col-span-2">
                <ThemedSelect
                  value={getType}
                  onChange={(e) => set({ getType: e.target.value, getTargetIds: [] })}
                  className="wp-select wp-full"
                >
                  <option value="product">Specific products</option>
                  <option value="category">Specific categories</option>
                  <option value="collection">Specific collections</option>
                  <option value="all">Any product (the whole store)</option>
                </ThemedSelect>
              </Field>
            </div>
            {getType !== 'all' && (
              <div className="min-w-0">
                <span className="wp-label">Free item {poolNouns[getType]}</span>
                <MultiSelect
                  selectedIds={raw.getTargetIds || []}
                  options={listFor(getType)}
                  onChange={(vals) => set({ getTargetIds: vals })}
                  placeholder={`Choose ${poolNouns[getType]}...`}
                  label={`Add a free item ${getType}`}
                />
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Which item is free">
                <ThemedSelect
                  value={cfg.pick}
                  onChange={(e) => set({ useCheapest: e.target.value === 'cheapest' })}
                  className="wp-select wp-full"
                >
                  <option value="cheapest">Cheapest item (recommended)</option>
                  <option value="most_expensive">Most expensive item</option>
                </ThemedSelect>
              </Field>
            </div>
            <label className="wp-check">
              <input
                type="checkbox"
                checked={!!raw.mustBeSameProduct}
                onChange={(e) => set({ mustBeSameProduct: e.target.checked })}
              />
              <span>Must be the same product (buy 2 of Jacket A, get a 3rd Jacket A free; any size counts)</span>
            </label>
            <p className="wp-desc">
              An item counts either towards the buy quantity or as the free one, never both: with &ldquo;buy 2, get 1&rdquo; the
              customer needs 3 qualifying items in the cart.
            </p>
          </>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Discount on the free item">
            <ThemedSelect
              value={raw.discountType || 'free'}
              onChange={(e) => set({ discountType: e.target.value, discountValue: e.target.value === 'percentage' ? 50 : e.target.value === 'fixed' ? 10 : 100 })}
              className="wp-select wp-full"
            >
              <option value="free">Free (100% off)</option>
              <option value="percentage">Percentage off</option>
              <option value="fixed">Amount off ({sym})</option>
            </ThemedSelect>
          </Field>
          {raw.discountType && raw.discountType !== 'free' && (
            <Field label={raw.discountType === 'percentage' ? 'Percent off' : `Amount off (${sym})`}>
              <input
                type="number"
                min="0"
                max={raw.discountType === 'percentage' ? 100 : undefined}
                value={raw.discountValue ?? 0}
                onChange={(e) => set({ discountValue: Math.max(0, parseFloat(e.target.value) || 0) })}
                className="wp-input wp-full"
              />
            </Field>
          )}
          <Field label={`Free item worth up to (${sym}, optional)`}>
            <input
              type="number"
              min="0"
              placeholder="No limit"
              value={raw.maxFreeValue ?? ''}
              onChange={(e) => set({ maxFreeValue: optionalNumber(e.target.value) })}
              className="wp-input wp-full"
            />
          </Field>
        </div>
        <p className="wp-desc" style={{ marginTop: -4 }}>If the free item costs more than this, only this amount is taken off.</p>
      </Group>

      <Group title="Repeat">
        <div className="flex flex-col gap-1" role="radiogroup" aria-label="Repeat">
          <label className="wp-check">
            <input type="radio" name={`bogo-repeat-${index}`} checked={!cfg.repeat} onChange={() => set({ repeat: false })} />
            <span>Apply once per order</span>
          </label>
          <label className="wp-check">
            <input type="radio" name={`bogo-repeat-${index}`} checked={cfg.repeat} onChange={() => set({ repeat: true })} />
            <span>Repeat for every {cfg.mode === 'gift' ? cfg.buyQty : cfg.buyQty + cfg.getQty} items (e.g. {cfg.mode === 'gift' ? `${cfg.buyQty * 2} bought → 2 gifts` : `${(cfg.buyQty + cfg.getQty) * 2} items → ${cfg.getQty * 2} free`})</span>
          </label>
        </div>
        {cfg.repeat && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Max free items per order (optional)">
              <input
                type="number"
                min="1"
                placeholder="No limit"
                value={raw.maxFreeItems ?? ''}
                onChange={(e) => set({ maxFreeItems: e.target.value === '' ? null : Math.max(1, parseInt(e.target.value) || 1) })}
                className="wp-input wp-full"
              />
            </Field>
          </div>
        )}
      </Group>

      <div className="wp-notice wp-notice-info" style={{ alignItems: 'flex-start', margin: 0 }} aria-live="polite">
        <div className="flex flex-col gap-1 min-w-0">
          <p className="wp-strong" style={{ color: 'var(--wp-text)' }}>{summary}</p>
          <p>{example ? `Example — ${example}` : 'Choose the qualifying products to see a worked example with real prices.'}</p>
          {isBogoConfigured(cfg) ? null : <p style={{ color: '#d63638' }}>Choose what the customer buys and what they get, or this offer will never apply.</p>}
        </div>
      </div>
    </div>
  );
}
