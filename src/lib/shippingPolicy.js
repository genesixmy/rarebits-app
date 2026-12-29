// Version 1 uses a single MYR fee per order. Store money in integer sen.
export const SHIPPING_ZONES = Object.freeze({
  peninsula: 'Semenanjung Malaysia',
  sabah: 'Sabah',
  sarawak: 'Sarawak',
  labuan: 'Labuan',
});
const zoneKeys = Object.keys(SHIPPING_ZONES);
const money = sen => sen == null ? '' : (sen / 100).toFixed(2);
const inRange = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;

export function readSen(value, max = 999999999) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) return null;
  const [whole, decimal = ''] = text.split(/[.,]/);
  const sen = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  return inRange(sen, 0, max) ? sen : null;
}

export function validShippingPolicy(policy) {
  if (policy?.version !== 1 || typeof policy.pickup !== 'boolean' ||
      typeof policy.freeEnabled !== 'boolean' || !policy.zones ||
      Object.keys(policy.zones).length !== zoneKeys.length ||
      (policy.aboveSen !== null && !inRange(policy.aboveSen, 1, 999999999))) return false;
  const zones = zoneKeys.map(key => policy.zones[key]);
  return zones.every(zone => typeof zone?.enabled === 'boolean' && typeof zone.free === 'boolean' &&
    ((!zone.enabled && zone.rateSen === null) || inRange(zone.rateSen, 0, 999900))) &&
    (!policy.freeEnabled || (policy.aboveSen !== null && zones.some(zone => zone.enabled && zone.free)));
}

export function shippingDraft(policy) {
  return {
    pickup: policy?.pickup ?? false,
    freeEnabled: policy?.freeEnabled ?? false,
    above: money(policy?.aboveSen),
    zones: Object.fromEntries(zoneKeys.map(key => {
      const zone = policy?.zones[key];
      return [key, { enabled: zone?.enabled ?? false, rate: money(zone?.rateSen), free: zone?.free ?? false }];
    })),
  };
}

export function parseShippingDraft(draft) {
  const errors = {};
  const zones = {};
  for (const key of zoneKeys) {
    const { enabled, rate, free } = draft.zones[key];
    const rateSen = readSen(rate, 999900);
    if ((enabled || rate.trim()) && rateSen === null) {
      errors[key] = 'Masukkan RM0 hingga RM9,999 dengan maksimum dua tempat perpuluhan.';
    }
    zones[key] = { enabled, rateSen, free };
  }
  const aboveSen = readSen(draft.above);
  if ((draft.freeEnabled || draft.above.trim()) && !aboveSen) {
    errors.above = 'Masukkan amaun melebihi RM0 hingga RM9,999,999.99.';
  }
  if (draft.freeEnabled && !Object.values(zones).some(zone => zone.enabled && zone.free)) {
    errors.free = 'Pilih sekurang-kurangnya satu kawasan aktif untuk promosi ini.';
  }
  const policy = { version: 1, pickup: draft.pickup, freeEnabled: draft.freeEnabled, aboveSen, zones };
  return { errors, policy: validShippingPolicy(policy) && !Object.keys(errors).length ? policy : null };
}

// Unknown, disabled or unconfigured destinations never imply free shipping.
export function shippingQuote(policy, destination, subtotalSen) {
  if (!validShippingPolicy(policy) || !Number.isSafeInteger(subtotalSen) || subtotalSen < 0) return null;
  if (destination === 'pickup') return policy.pickup ? { feeSen: 0, reason: 'pickup' } : null;
  if (!Object.hasOwn(SHIPPING_ZONES, destination)) return null;
  const zone = policy.zones[destination];
  if (!zone.enabled) return null;
  const waived = policy.freeEnabled && zone.free && subtotalSen > policy.aboveSen;
  return { feeSen: waived ? 0 : zone.rateSen, reason: waived ? 'promotion' : 'flat' };
}
