# Scan Your Color: pilot

Web app for the Scan Your Color (SYC) pilot. It opens from a link, works on phones and computers, and can be saved to a home screen.
Patent pending, U.S. App. No. 19/836,387. © Merch Corporation.

## What is here

| Path | What it is |
| --- | --- |
| `index.html`, `js/app.js` | Shopper app: welcome, optional registration, store pick, camera scan, result, survey, saved scans |
| `admin.html`, `js/admin.js` | Admin pages (sign-in required): pilot data, scan log export and delete, survey builder, store list |
| `listen/`, `js/listen.js` | Talking QR codes (mybanana.app/listen/?g=<guide>): plays an uploaded recording, or the phone reads the guide's script aloud; guides and QR codes are managed in the admin page |
| `store/`, `js/store.js` | Banana Coach for stores (mybanana.app/store, sign-in required): daily display check, coach messages, store report with the Color Request Guide, and store offers. Each login sees only its own store; logins are added in admin under Stores |
| `partner/`, `js/partner.js` | Banana Coach for chains and producers (mybanana.app/partner, sign-in required): chain buyer view (account summary, lead-time guide, photo guide) and producer brand shelf feedback (supply or store, photos, brand messages for approval). Logins are added in admin under Stores |
| `js/concerns.js`, `supabase/functions/notify-concern/` | Quality concerns: store managers and chain buyers send a concern to the quality team of the brand the store carries (photos and counts attached by the database); the brand replies and sets a status. Email notices go out through Resend once the RESEND_API_KEY secret is set |
| `js/i18n.js` | English / Spanish for the shopper app (switch on the welcome screen); translations are written in the file, no outside service |
| `js/coupons-store.js`, `js/coupons-admin.js` | Banana coupons: stores release coupons and redeem them at the register (store page, Coupons tab, or the shopper's phone with the store PIN); shoppers claim them from the welcome screen; stores pay 10% of their minimum purchase per redeemed coupon, out of a $500 setup credit first, then the greater of the monthly minimum or coupon charges after the pilot. Admin switches coupons on and keeps each store's statement under Coupons. Shoppers find coupons from the welcome card, each store's link `mybanana.app/?c=CODE` (on the printable QR sign for the banana display and in the store's posts), and by location or ZIP. Tables and rules: `supabase/migrations/20261204_store_coupons.sql`, `20261205_coupon_links_and_location.sql` |
| `join/`, `js/join.js` | Founding Store sign-up page (mybanana.app/join); requests appear in the admin page under Store sign-ups |
| `admin/brand-education/`, `js/brand-admin.js` | Brand Education admin center (sign-in required): brand directory, education content workflow, pricing, service contracts, manual invoices, reports, access roles and change history |
| `js/reader.js` | Color reader from the SYC working model (four stages) |
| `js/config.js` | Supabase project address, stage names, scan settings |
| `manifest.webmanifest`, `sw.js`, `icons/` | Lets shoppers save the app to a home screen |
| `supabase/functions/purge-old-photos/` | Scheduled job that deletes scan photos older than 120 days |

## Data

All data is stored in the Supabase project `syc-pilot`: scan attempts, scans, scan photos (private bucket `scan-photos`),
phones, registered shoppers, stores, survey questions and survey answers. The table setup lives in that project's migration history.

- Shoppers are never signed in. They can add scans, photos and answers but cannot read anyone's data.
- Only approved admin emails, signed in and confirmed, can read, export or delete.
- Photos are deleted automatically every 30 days once older than 120 days. Records stay until an admin deletes them.

## Running it

It is a static site with no build step. Serve the folder over HTTPS (the camera needs HTTPS); GitHub Pages works.
