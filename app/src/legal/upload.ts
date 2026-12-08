/**
 * The lead's wording for the upload notice, the export line and the delete line of draft triage, approved by him as counsel on
 * 2026-12-07 ("Yes, approved as written"), word for word. The notice's last sentence is CHECK_THEIR_TERMS, built from that constant
 * so it cannot drift from the provider notices. A text still awaiting him would be AWAITING_LEAD, with `approvedOn` null, and
 * scripts/check-bundle.mjs fails any build that holds that placeholder.
 */
import { CHECK_THEIR_TERMS } from './provider-notice.ts';

export const AWAITING_LEAD = "[Awaiting the lead's wording]";

export const UPLOAD_LEGAL: {
  approvedOn: string | null;
  notice: (provider: string, model: string) => string;
  exportLine: string;
  deleteLine: string;
} = {
  approvedOn: '2026-12-07',
  notice: (provider) =>
    `Send a document only if you are allowed to share it. If it belongs to a client or your employer, or holds anyone's personal information, sending it to ${provider} may need their permission, and confidentiality and privilege are yours to protect. Its text goes to ${provider} a part at a time as you work through it, and with any depth session you start from it, under the terms you have in place with them. ${CHECK_THEIR_TERMS}`,
  exportLine:
    'This issues list records my own calls, made while training with the Technology Transactions Trainer. The Trainer is an educational tool and gives no legal advice. Nothing in this list is legal advice from Tucuxi, Inc.',
  deleteLine:
    'It does not reach anything already sent to your provider, which they keep under your terms with them, or any copy of the issues list you exported.',
};
