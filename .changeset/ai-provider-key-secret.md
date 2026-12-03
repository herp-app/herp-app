---
"herp-app-ai": minor
---

admin: 🔒 A provider's API key is a secret field. herp keeps it encrypted in its secret store, never in the record; a read, a workflow or a job shows only whether a key is set. Only the AI app reads the value, each time it asks the provider and only when a key is stored.
admin: ⚠️ The update removes the old plain text keys from the providers, so no key stays in a record. **Enter each provider's API key again** after the update.
admin: ⚠️ Providers belong to the installation, not to a tenant (`disableTenantScope`): every tenant and every workflow sees the same providers, and the AI Prompt node and the assistant no longer look in a tenant first. The update removes the tenant the providers were stored with.
dev: The migration `0001__provider-key-secret-one-provider-set` (0.3.0) removes `providerApiKey` and `tenant` from the provider records, like email 0.4.0; the update then links the secret field under the same key.
dev: The field `providerApiKey` is now `Field__secret.6b109cfb29fb9e2dac0e33d2` (the string field `Field__string.6ae1ccbb858a8b1435b58f94` is gone). `readProvider` reads the key with `revealSecret(hid, ["providerApiKey"])` of the app's own connector; a plain text value in a record is never used.
