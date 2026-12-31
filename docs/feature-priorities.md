# What to build next in TideMeter

31 December 2026 · TideMeter `main` at `f5c4113` · Product assessment

**Start with a verified first pageview. Then let a site owner see what happened to signups after a release.** These improvements help a developer launching an app, a team running campaigns and an individual publishing a newsletter. For a product with paying customers, the highest-value expansion is a server-confirmed conversion tied to its source, followed by Stripe Checkout.

TideMeter already covers six of the eight proposals in the [earlier DataFast roadmap](datafast-feature-roadmap.md). This review includes the weekly emails, goal notifications and chart notes on `main` after the [0.1.31 changelog entry](../CHANGELOG.md). It compares the source and user guides with official competitor documentation. The ratings are product judgments. No TideMeter usage data or customer interviews informed them.

## Rated list

I rated the first useful release for each audience from **1** (occasional use) to **5** (solves a core problem). **Ease** runs from **1** (substantial integration or data work) to **5** (small change using existing data). The four columns have equal weight. The score is their sum out of 20. Ties favor work that helps other features or answers a recurring question. Developers here build apps, teams share responsibility for results, and individuals run sites such as blogs, portfolios or newsletters.

| Rank | Addition | Developers | Teams | Individuals | Ease | Score | First useful release |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | Verify tracking and test events | 5 | 5 | 5 | 4 | **19** | Show the last saved pageview and goal with troubleshooting steps when either is missing. |
| 2 | Goal trends and investigation | 5 | 5 | 5 | 3 | **18** | Plot conversion rate and counts with release notes. Open the sources and visits behind a change. |
| 3 | Custom dates and comparisons | 4 | 5 | 5 | 4 | **18** | Pick exact dates, compare two launches and preserve the chosen range across reports. |
| 4 | Server-confirmed goals | 5 | 5 | 4 | 2 | **16** | Count a created account, accepted lead or confirmed subscription exactly once, even on retries. |
| 5 | Traffic and goal drop alerts | 5 | 5 | 3 | 3 | **16** | Email when pageviews stop or signups disappear while traffic continues. Include a link to investigate. |
| 6 | Full breakdowns and filtered CSV | 4 | 4 | 5 | 3 | **16** | Find the 11th referral or 100th article. Export the entire filtered aggregate report. |
| 7 | Event-based segments and retention | 5 | 5 | 3 | 2 | **15** | Select `signup` with `plan=pro`, then measure which accounts publish a project and return. |
| 8 | Verified Stripe revenue by source | 5 | 5 | 3 | 1 | **14** | Show payments less refunds by campaign and entry page, with unmatched amounts visible. |
| 9 | Multi-site overview | 4 | 4 | 3 | 3 | **14** | Add last activity, seven-day traffic change and the primary goal to each site card. |
| 10 | Form and download tracking | 3 | 3 | 5 | 3 | **14** | Offer opt-in form submission and file-link events. Omit field values and URL queries. |
| 11 | Common paths before and after a goal | 4 | 4 | 3 | 2 | **13** | Pick a page or event and see the most common previous or next steps, exits and counts across visits. |
| 12 | Google Search Console | 3 | 4 | 5 | 1 | **13** | Find high-impression pages with few clicks and compare the signups those landing pages generate. |
| 13 | Team invitations and client reports | 3 | 5 | 2 | 2 | **12** | Let owners invite a viewer. Give clients expiring, revocable links restricted to a segment and selected goal totals. |
| 14 | Page speed and error impact | 5 | 4 | 2 | 1 | **12** | Start with opt-in Core Web Vitals by page and device. Later add redacted error counts by release. |

**Change the order for a known audience.** After verifying collection and fixing attribution, a SaaS developer should move server-confirmed goals and Stripe to the front. A publisher should move form and download tracking and Search Console up. For a team managing client sites, start with CSV exports, the multi-site overview and restricted client reports. A low-traffic personal site may benefit more from the existing weekly summary than from alerts.

## Two accuracy fixes implemented after this review

**Distinguish subdomains.** The [collector](../apps/web/src/app/api/collect/route.ts#L210) now passes the validated origin hostname to the [processor](../apps/web/src/lib/ingestion/processor.ts). The dashboard shows a hostname breakdown and [filter](../apps/web/src/components/analytics/filter-bar.tsx#L41). Older blank hostnames remain unknown. [DataFast](https://datafa.st/docs/api/website/breakdowns/hostnames) and [Umami](https://docs.umami.is/docs/metric-definitions) both expose hostname data.

**Preserve a visit across a clock boundary.** An arrival from a newsletter at 10:29 and signup at 10:31 used to fall in different sessions. The [session coordinator](../packages/analytics/drizzle/0002_active_sessions.coordinator.sql) now uses [30 minutes of inactivity](https://plausible.io/docs/metrics-definitions) within the existing daily anonymous identity. Both stores retain the original campaign across clock boundaries. Previous session IDs stay unchanged.

## Competitor comparison

These are documented product capabilities. The table names paid or hosted features where the distinction affects the recommendation. [Umami's edition guide](https://docs.umami.is/docs/cloud) lists revenue, attribution, funnels and boards in self-hosted Umami, with email reports exclusive to Cloud. [Plausible's edition comparison](https://github.com/plausible/analytics#can-plausible-be-self-hosted) excludes funnels and ecommerce revenue goals from Community Edition. TideMeter already offers self-hosted funnels and optional email delivery together.

| User question | TideMeter today | DataFast | Umami | Plausible |
| --- | --- | --- | --- | --- |
| Is tracking working? | [Manual visit, refresh and browser tools](../README.md#add-your-first-website) | [Script and framework guides](https://datafa.st/docs/getting-started) | [Install and check for a visit](https://docs.umami.is/docs/collect-data) | [Automatic check and test traffic excluded from stats](https://plausible.io/docs/troubleshoot-integration) |
| Did this release help? | [Goal summary and previous-period tables](../apps/web/src/components/analytics/goals-dashboard.tsx), [notes on traffic](../apps/web/src/components/analytics/traffic-chart.tsx), [preset dates](../packages/ui/src/date-range-picker.tsx#L134) | [Conversion trends](https://datafa.st/changelog/metric-trend-charts) and [GitHub commits](https://datafa.st/docs/github-integration) | [Period and year comparisons](https://docs.umami.is/docs/compare) | [Custom comparison periods](https://plausible.io/docs/compare-stats) and [filtered CSV](https://plausible.io/docs/export-stats) |
| Which signups were confirmed? | [Browser events](../packages/tracker/src/index.ts#L24) and success pages. Stats require [user access](../apps/web/src/lib/auth.ts#L25). | [Backend goals](https://datafa.st/docs/api/website/goals/create) and [website keys](https://datafa.st/docs/api/authentication) | [Node client](https://docs.umami.is/docs/api/node-client) | [Server events API](https://plausible.io/docs/events-api) |
| Which source earned money? | An event can carry allowed properties. There is no payment reconciliation or revenue report. | [Payment providers](https://datafa.st/docs/connect-payment-provider) and [Stripe Checkout attribution](https://datafa.st/docs/stripe-checkout-api) | [Revenue events](https://docs.umami.is/docs/revenue) and [Cloud payment and refund imports](https://docs.umami.is/docs/cloud/payment-providers) | [Monetary values on events, Business plan](https://plausible.io/docs/ecommerce-revenue-tracking) |
| What do visitors do next? | [Individual visits, predefined funnels and identified-account retention](../README.md#features) | [Ordered funnels](https://datafa.st/docs/conversion-funnels) | [Common paths](https://docs.umami.is/docs/journey) and [event cohorts](https://docs.umami.is/docs/cohorts) | [Forward and reverse paths, Business plan](https://plausible.io/docs/user-journeys) |
| What needs attention across sites? | [Site cards show enabled status](../apps/web/src/components/dashboard/website-list.tsx#L105-L122). [Weekly reports and goal notifications](../apps/web/src/lib/reports/messages.ts) cover one site. | [Goal alerts](https://datafa.st/docs/api/account/alerts/create) | [Multi-site boards](https://docs.umami.is/docs/using-boards) | [Consolidated view](https://plausible.io/docs/consolidated-views) and [traffic spike and drop alerts](https://plausible.io/docs/traffic-spikes) |
| Which searches deserve better content? | Search referrals, UTM tags and entry-page goals | [Search Console and estimated keyword revenue](https://datafa.st/docs/google-search-console) | [Search Console in Cloud](https://docs.umami.is/docs/cloud/google-search-console) | [Search Console queries and page filters](https://plausible.io/docs/google-search-console-integration) |

## How to make the first releases useful

### 1. Confirm the first saved pageview

[New sites start enabled](../apps/web/src/components/dashboard/add-website-dialog.tsx#L65-L69). A [202 response](../apps/web/src/app/api/collect/route.ts#L231-L250) is possible after an [IP or bot exclusion](../apps/web/src/lib/ingestion/processor.ts#L81-L90) and before a [buffered write](../apps/web/src/lib/ingestion/buffer.ts#L56-L71). An owner looking at an empty dashboard has little evidence about which step succeeded.

- Show **Waiting for first pageview**, **Last saved 2 minutes ago** or **Tracking disabled**. Keep the enabled setting separate from delivery status.
- Then let the owner open their site and try a goal. In a short-lived private test, show the masked path, accepted property names and any server-observed exclusion. Keep test visits out of production reports and respect Do Not Track. If no request arrived, offer checks for the snippet, browser settings and content policy. The server cannot tell which one blocked it.
- Test with a valid install, an excluded IP, an unapproved property and a delayed write. Success means the owner can tell what happened without inspecting network requests or logs.

### 2. Explain a change in conversions

Add a calendar and a primary-goal line to the existing chart. Show eligible and converted sessions beside the rate. Keep release notes visible. Clicking a point should open that interval with the same segment and a comparison table. Rank sources by the change in converted sessions, retain the underlying counts and link to matching visits for authorized users.

**Illustrative example** for two weeks around a pricing-page release.

| Channel | Before | After | Change in converted sessions |
| --- | ---: | ---: | ---: |
| Search | 40 / 1,000 (4%) | 40 / 1,000 (4%) | 0 |
| Newsletter | 40 / 500 (8%) | 8 / 100 (8%) | −32 |
| All | 80 / 1,500 (5.33%) | 48 / 1,100 (4.36%) | −32 |

Both channel rates held steady. The smaller newsletter audience explains all 32 missing conversions in this example. The owner should check the mailing schedule before rolling back the page. A release note alone cannot establish cause.

For reliable comparisons, join both periods by source before taking the top rows. The [traffic overview](../apps/web/src/app/(app)/[websiteId]/page.tsx#L135-L144) requests ten rows and [traffic percentages](../packages/analytics/src/breakdown.ts#L9-L23) use the displayed rows as their denominator. Label that denominator. Missing from a top-ten list does not imply zero. Export all matching aggregate rows with dates and filters.

### 3. Count outcomes the backend can confirm

Start with a confirmed signup or newsletter subscription. TideMeter has [API key records](../apps/web/src/payload/collections/api-keys.ts) and a browser collector that [requires a matching origin](../apps/web/src/app/api/collect/route.ts#L201-L227). Give the backend a separate site-scoped permission to write conversions. Support revocation, retries with the same event ID and a short-lived visit reference. Keep browser clicks distinct from confirmed results. Count unmatched results separately.

Then add one payment provider. Verify Stripe notifications, deduplicate payments and refunds, separate currencies and show how much revenue could be linked to a visit. Keep financials private by default. Preserve daily ID rotation and the [limits of cookieless attribution](https://datafa.st/docs/gdpr-cookieless-tracking). The [earlier payment acceptance tests](datafast-feature-roadmap.md#revenue-release-criteria) still apply.

## Where to stop

- **Alerts** should distinguish missing traffic from missing goals and suppress noisy low-volume comparisons. Send one recovery message when collection resumes.
- **Product analytics** should build on [allowed property counts](../apps/web/src/components/analytics/event-properties.tsx) and [identified-account retention](../packages/analytics/src/types.ts#L215-L237). Let a team select a starting event and a return event. Do not join anonymous visitors across days.
- **Content analytics** can follow Plausible's [download](https://plausible.io/docs/file-downloads-tracking) and [form](https://plausible.io/docs/form-submissions-tracking) options. A form submission is an attempt. A backend event can confirm acceptance. Keep search-query totals separate from observed landing-page conversions.
- **Collaboration** should extend [admin-managed memberships](../apps/web/src/payload/collections/team-members.ts#L39-L60) and [traffic-only public links](../apps/web/src/app/api/share/[shareId]/route.ts#L59-L102). Borrow [owner-managed membership](https://docs.umami.is/docs/manage-a-team) and [segment-restricted links](https://plausible.io/docs/shared-links). Exclude visitor timelines, account IDs and payments.
- **Developer diagnostics** can borrow [real-user performance](https://docs.umami.is/docs/performance) and [error grouping](https://docs.umami.is/docs/error-tracking) from Umami. Defer full replay, raw error payloads and a dashboard builder until users demonstrate a need that simpler reports cannot address.

**Pilot before expanding.** Ask two developers, two small teams and one independent publisher to install TideMeter, verify a goal and use the example above to decide what to investigate. A proposed target is four of five completing each task unaided. After a week, ask which report changed a decision. If the selling teams can supply test checkouts, prioritize payment reconciliation. If publishers cannot capture an outcome, prioritize form and download helpers.
