- [x] Convert all public and admin interface copy to natural U.S. English
# Roadmap
- [x] Opt-in variants: additive schema, reconciliation, inventory, storefront, cart and atomic checkout
- [x] Variant tests, security scan, responsive verification and unchanged-catalog check
- [x] Add and verify a preview-only home-page brand carousel
- [x] Panel with sidebar: dashboard, products, categories, inventory, orders, customers, services, requests, payments, promotions, tracking, settings
- [x] Public + admin REST API with role checks
- [x] Order history with previous status and admin; cancel/archive instead of delete
- [x] International product quotes: secure request, admin review, final quote emails, private fee estimator and isolated tests
- [ ] Real Zelle email (waiting on user — editable in Panel → Settings)
- [x] Automatic transactional customer order status emails with WhatsApp contact button, dedup, and admin manual retry (preview only; optional additive schema in `review/0023_order_status_notifications.sql`)
- [ ] Real card/PayPal charges (needs a payment provider)
- [ ] International quote online payment and customer acceptance link (intentionally unavailable pending a separate verified integration)

- [x] Delivery follow-up: 20% international markup, domestic quotes, package review and consolidated disclosures
- [x] Common pricing preview/toggle, currency preferences and verified-paid bilingual confirmations
- [x] Retire domestic common-pricing UI and restore original base prices across domestic catalog/cart/checkout/API/orders
- [x] Restore one common domestic selling price with transparent base components and review-only server activation SQL
- [ ] Apply the reviewed common-pricing server activation (waiting on owner review; paid pickup/U.S. quotes remain guarded)
- [x] Focused database/unit/browser verification and preview-only delivery

- [ ] Approved quote online payment / separate shipping invoices (blocked: verified quote acceptance, account capabilities and full invoice/payment integration not available; manual coordination only)
- [ ] Multi-currency settlement / live FX (blocked: no verified FX integration or account capability confirmation; USD charges only)
