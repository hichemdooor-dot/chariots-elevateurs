# Sharing a forklift record

Apply the migration in `supabase/migrations/20261230161000_manage_chariot_shares.sql` before deploying this function. Retain the existing SBI_SHARE_SIGNING_SECRET (at least 32 characters) across deployments. Never expose it or a service key to the browser.

```sh
supabase functions deploy sbi-share-chariot --no-verify-jwt
node --test tests/chariot-share.test.cjs
```

The public view validates the signed token inside the function. All management and preview operations validate the administrator session and current SBI status. The share registry uses RLS with no direct access for anonymous or signed-in clients. It stores identifiers, audience and timestamps, without bearer URLs or copies of business records.

- Client links show technical details and the recorded delivery date when present.
- Production links also include the client name, stock, status and open observations. Free text may contain personal information. Review it before sharing.
- Anyone with the URL can see the current values until expiration or revocation. Expiry is measured from creation or the latest duration change. Expired and revoked links cannot be reactivated. PDFs are independent copies.
- Older app builds can still create 90-day full links. These appear as Fiche complète and can be revoked individually. Links issued before the registry cannot be listed individually. Revoke them together per QR using the legacy control. They otherwise retain their original scope and expiration.
