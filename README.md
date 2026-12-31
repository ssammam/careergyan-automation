# CareerGyan Leads Management Tool

Role-based backend & frontend operations dashboard for **CareerGyan**, combining WhatsApp Cloud API automation, Meta Ads Manager lead ingestion, marketing webhooks, Care call logging, 24-hour WhatsApp window enforcement, and batch CSV exports.

## Key Features

- **Role-Based Logins (`Admin`, `Manager`, `Care`)**
  - **Admin** (`admin@careergyan.in` / `Admin@2026`): Full access — user logins, 2-flow settings, Ads & Marketing webhooks, campaigns, wallet, and leads.
  - **Manager** (`manager@careergyan.in` / `Manager@2026`): All leads across connected ads, Care agent assignment, batch CSV export, webhooks, and campaigns.
  - **Care Counsellor** (`care1@careergyan.in` / `Care@2026`): Assigned/unassigned leads, click-to-call phone numbers, call outcomes & notes, status updates, and post-call WhatsApp messages.
- **Immediate 2-Flow Lead Automation** (`/api/webhooks/meta-leads`, `/api/webhooks/marketing`, `/api/whatsapp/webhook`)
  1. **Flow 1**: Sends an immediate welcome / enquiry confirmation message on lead receipt.
  2. **Flow 2**: Immediately sends the **₹100 Registration Payment Link** (`CAREERGYAN_REGISTRATION_PAYMENT_URL`).
  - Standard interactive CareerGyan WhatsApp bot flows (Career Counselling, Study Abroad, Exams, 2-step Booking) run on top whenever the lead replies.
- **Smart 24-Hour WhatsApp Window Enforcement** (`/api/whatsapp/send`)
  - Within 24 hours of the lead's last inbound WhatsApp message: sends free-form messages normally (with quick post-call presets like *Thank You*, *Schedule Follow-Up*, *₹100 Link*).
  - Beyond 24 hours (or fresh Meta Ads leads with no WhatsApp reply yet): requires selecting an **approved Meta WhatsApp template** (`careergyan_post_call_thanks`, `careergyan_schedule_followup`, `careergyan_registration_payment_100`, etc.).
- **Multi-Ad Search, Filters & Batch CSV Export** (`/api/leads/export`)
  - Search and filter by source, connected Ad/Campaign, Batch ID, Lead Status, and ₹100 Payment Status, then export the filtered batch to CSV.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure Meta WhatsApp / Ads credentials & your `CAREERGYAN_REGISTRATION_PAYMENT_URL`:
   ```bash
   copy .env.example .env
   ```
3. Run locally:
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000) and sign in with one of the default role accounts (change passwords in **Roles & Logins** before deploying to production).
