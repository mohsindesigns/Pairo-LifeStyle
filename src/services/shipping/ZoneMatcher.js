/**
 * ZoneMatcher
 * 
 * Pure function module — no database access, no side effects.
 * 
 * Matches a customer's shipping address against a list of pre-loaded
 * ShippingZone documents. Uses a specificity scoring system inspired by
 * CSS specificity: more specific geographic rules win over general ones.
 * 
 * Specificity weights (higher = more specific):
 *   postal_code       100
 *   postal_code_range  90
 *   city               70
 *   state / province   50
 *   country            30
 *   region             10
 *   custom              5
 */

import { COUNTRIES } from '../../lib/countries.js';

// Zones store ISO country codes ("US"); checkout sends the country's name ("United States") and,
// when it has it, the code. Both spellings of the address's country and state are compared.
const COUNTRY_CODE_BY_NAME = Object.fromEntries(COUNTRIES.map(c => [c.name.toLowerCase(), c.code.toLowerCase()]));
const COUNTRY_NAME_BY_CODE = Object.fromEntries(COUNTRIES.map(c => [c.code.toLowerCase(), c.name.toLowerCase()]));
// Everyday spellings customers type (and older Pairo orders store) for a few countries.
Object.assign(COUNTRY_CODE_BY_NAME, { usa: 'us', 'u.s.a.': 'us', 'u.s.': 'us', 'united states of america': 'us', uk: 'gb', 'great britain': 'gb', england: 'gb', uae: 'ae' });
const norm = (v) => String(v ?? '').trim().toLowerCase();

function countryAliases(address) {
  const out = new Set();
  for (const v of [address.country, address.countryCode].map(norm).filter(Boolean)) {
    out.add(v);
    if (COUNTRY_CODE_BY_NAME[v]) out.add(COUNTRY_CODE_BY_NAME[v]);
    if (COUNTRY_NAME_BY_CODE[v]) out.add(COUNTRY_NAME_BY_CODE[v]);
  }
  return out;
}
function stateAliases(address) {
  return new Set([address.state, address.stateCode].map(norm).filter(Boolean));
}

/** @type {Record<string, number>} */
const RULE_WEIGHTS = {
  postal_code:       100,
  postal_code_range:  90,
  city:               70,
  state:              50,
  province:           50,
  country:            30,
  region:             10,
  custom:              5
};

/**
 * Evaluate a single MatchRule against the customer address.
 * Comparison is case-insensitive and trimmed.
 * 
 * @param {{ type: string, values: string[] }} rule
 * @param {{ country?: string, state?: string, city?: string, zip?: string }} address
 * @returns {boolean}
 */
function evaluateRule(rule, address) {
  const normalizedValues = rule.values.map(v => v.trim().toLowerCase());

  // Country and state may be written as a name or a code: any spelling matches.
  if (rule.type === 'country' || rule.type === 'state' || rule.type === 'province') {
    if (normalizedValues.length === 0) return true;
    const aliases = rule.type === 'country' ? countryAliases(address) : stateAliases(address);
    return normalizedValues.some(v => aliases.has(v));
  }

  const getField = () => {
    switch (rule.type) {
      case 'city':               return (address.city || '').trim().toLowerCase();
      case 'postal_code':        return (address.zip || '').trim().toLowerCase();
      case 'postal_code_range': {
        // values[0] = start, values[1] = end
        const zip = parseInt((address.zip || '').replace(/\D/g, ''), 10);
        const start = parseInt((rule.values[0] || '0').replace(/\D/g, ''), 10);
        const end   = parseInt((rule.values[1] || '999999').replace(/\D/g, ''), 10);
        return (zip >= start && zip <= end) ? '__range_match__' : '';
      }
      case 'region':
      case 'custom':             return (address.country || address.state || '').trim().toLowerCase();
      default:                   return '';
    }
  };

  const fieldValue = getField();

  if (rule.type === 'postal_code_range') {
    return fieldValue === '__range_match__';
  }

  // Empty values list = wildcard (matches anything)
  if (normalizedValues.length === 0) return true;

  return normalizedValues.includes(fieldValue);
}

/**
 * Find the best matching ShippingZone for a given address.
 * 
 * Algorithm:
 *   1. All zones with no matchRules are considered wildcard zones (match everything).
 *   2. For each zone with rules, all rules must match (AND logic).
 *   3. Winner = highest combined specificity score.
 *   4. Tie-break = highest zone.priority.
 * 
 * @param {Array<object>} zones  - ShippingZone documents (pre-fetched from DB)
 * @param {object}        address - { country, state, city, zip }
 * @returns {object|null} The winning zone document, or null if no match
 */
export function matchZone(zones, address) {
  let bestZone        = null;
  let highestScore    = -1;
  let highestPriority = -Infinity;

  for (const zone of zones) {
    // Wildcard zone — matches everything at score 0
    if (!zone.matchRules || zone.matchRules.length === 0) {
      const p = zone.priority ?? 0;
      if (highestScore < 0 || (highestScore === 0 && p > highestPriority)) {
        bestZone        = zone;
        highestScore    = 0;
        highestPriority = p;
      }
      continue;
    }

    let zoneScore = 0;
    let allMatch  = true;

    for (const rule of zone.matchRules) {
      if (!evaluateRule(rule, address)) {
        allMatch = false;
        break;
      }
      zoneScore += RULE_WEIGHTS[rule.type] ?? 5;
    }

    if (!allMatch) continue;

    const p = zone.priority ?? 0;
    if (
      zoneScore > highestScore ||
      (zoneScore === highestScore && p > highestPriority)
    ) {
      bestZone        = zone;
      highestScore    = zoneScore;
      highestPriority = p;
    }
  }

  return bestZone;
}
