/**
 * Widely known technology, cloud, payment, consulting and consumer-internet companies. A written
 * scenario that names one is not kept: every company in a scenario is invented. Matched as whole
 * words in any case. A best-effort guard, not a complete one: a name that is also an ordinary
 * English word (a fruit, a shape, a building material, a color, a verb, an adjective) is left out
 * because it would misfire on plain prose, and no list can hold every real company.
 */
export const REAL_NAMES: readonly string[] = [
  // Technology and cloud
  'Google', 'Microsoft', 'IBM', 'Salesforce', 'Nvidia', 'Cisco', 'Hewlett Packard',
  'VMware', 'Samsung', 'Huawei', 'Tencent', 'Alibaba', 'ByteDance', 'AWS', 'Cloudflare',
  'ServiceNow', 'Databricks', 'Palantir', 'Okta', 'Twilio', 'Zendesk', 'HubSpot', 'DocuSign', 'Dropbox',
  'Atlassian', 'GitHub', 'GitLab', 'CrowdStrike', 'Palo Alto Networks', 'OpenAI', 'Shopify',
  // Payments
  'PayPal', 'Mastercard', 'American Express', 'Venmo', 'Coinbase',
  // Consulting
  'Accenture', 'Deloitte', 'McKinsey', 'KPMG', 'PwC', 'Ernst & Young', 'Infosys',
  // Consumer internet
  'Facebook', 'Instagram', 'WhatsApp', 'LinkedIn', 'TikTok', 'Snapchat', 'Pinterest', 'Reddit', 'Netflix',
  'Spotify', 'YouTube', 'Lyft', 'Airbnb', 'DoorDash', 'Instacart', 'eBay',
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One pattern over every name: whole words, any case, any run of spaces between a name's words. */
const PATTERN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${REAL_NAMES.map((n) => escape(n).replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'iu');

/** The REAL_NAMES entry this text holds as whole words, in the list's spelling, or null. */
export function realNameIn(text: string): string | null {
  const m = PATTERN.exec(text);
  if (!m) return null;
  const found = m[0].replace(/\s+/g, ' ').toLowerCase();
  return REAL_NAMES.find((n) => n.toLowerCase() === found) ?? m[0];
}
