# TideMeter roadmap based on DataFast

29 December 2026 · TideMeter 0.1.26, commit `12a9c4c` · Product proposal

**First release — show which campaigns and landing pages lead to signups.** Let each site pick a goal and see sessions, conversions and conversion rate together. A newsletter can measure subscriptions, an agency can show leads and a SaaS team can compare trials. All three can start with historical data if the event or success page was already recorded.

DataFast's most useful idea for TideMeter is making [one chosen outcome](https://datafa.st/docs/set-number-one-kpi) visible throughout the dashboard. Its [revenue attribution](https://datafa.st/docs/api/website/breakdowns/referrers) is the biggest new capability for sites that sell something. Build it on the same reports once the source of a conversion is dependable.

**Implementation status.** Priorities 1–3 and 5–7 are implemented. [Sources](../apps/web/src/components/analytics/breakdown-tabs.tsx) groups traffic by channel and shows referrers and all five UTM tags. In [Goals](../apps/web/src/components/analytics/goals-dashboard.tsx), teams can pin an event or success page, compare same-session conversions by channel, source, campaign and entry page, and break down events by allowed properties. Teams can [save segments](../apps/web/src/components/analytics/saved-segments.tsx) for a website and open the visits behind [funnel](../apps/web/src/components/analytics/funnels-page.tsx) completions and drop-offs. [Tracking Code](../apps/web/src/components/dashboard/tracking-code.tsx) generates HTML attributes for clicks and section views, with optional event properties, visibility thresholds and minimum viewing times. Sites can also track outbound clicks by destination hostname. With email configured, users can subscribe to weekly comparisons and selected goal notifications in [Website Settings → Reports](../apps/web/src/components/dashboard/report-settings.tsx). Website editors can mark releases and campaigns with [dated notes on the traffic chart](../apps/web/src/components/analytics/traffic-chart.tsx). Ranks 4 and 8 remain proposals.

## Baseline before Goals (0.1.26)

The comparison covers the application, tracker, both analytics adapters and companion documentation at `12a9c4c`, alongside DataFast’s public documentation and changelog. The ranking reflects the needs of [TideMeter's stated audience](https://tidemeter.com/about), the decisions each feature supports, implementation effort and privacy costs. Customer interviews and production usage data were unavailable. Treat the order as a hypothesis to test.

| Area | TideMeter 0.1.26 | What DataFast adds |
| --- | --- | --- |
| Traffic | The [overview](../apps/web/src/components/analytics/overview.tsx) has six traffic metrics, period comparisons, an active count and clickable breakdowns. [Sources](../apps/web/src/components/analytics/breakdown-tabs.tsx) shows referrers and three UTM fields. The [collector](../apps/web/src/lib/ingestion/processor.ts) captures all five when permitted. | [Channel groups](https://datafa.st/changelog/channel-filters) and [goal or revenue trends](https://datafa.st/changelog/metric-trend-charts) make traffic quality easier to compare. |
| Goals | The [tracker](../packages/tracker/src/index.ts) sends custom events. [Allowed properties](../apps/web/src/lib/ingestion/privacy.ts) can be stored. Events appear in journeys and funnel steps. The [reporting model](../packages/analytics/src/types.ts) lacks standalone goal totals, rates and property breakdowns. | [Goal trends and shortcuts](https://datafa.st/changelog/goal-analytics-redesign), [property counts](https://datafa.st/docs/api/website/goals/properties) and a site-wide primary goal. |
| Funnels and segments | [Funnels](../apps/web/src/components/analytics/funnels-page.tsx) measure ordered URL and event steps with drop-off. Overview filters are bookmarkable. The [funnel API](../apps/web/src/app/api/stats/[websiteId]/funnel/route.ts) accepts filters, but the [UI](../apps/web/src/components/analytics/funnels-page.tsx) sends the funnel ID and dates. | [Named segments](https://datafa.st/docs/datafast-filters) and [filtered funnels](https://datafa.st/docs/conversion-funnels) with source, country and revenue at each step. |
| Visitors | [Profiles](../apps/web/src/components/analytics/visitor-profile.tsx) already have event timelines, devices and an activity heatmap. [Retention](../apps/web/src/components/analytics/retention-page.tsx) covers identified accounts by day, week or month. | [Goal-to-journey navigation](https://datafa.st/changelog/goal-analytics-redesign) helps people investigate outcomes. Long-term anonymous journeys have [limits in cookieless mode](https://datafa.st/docs/gdpr-cookieless-tracking). |
| Payments and automation | A browser can send a `purchase` event. There is no verified transaction record or revenue report. TideMeter has [authenticated statistics](../apps/web/src/lib/auth.ts), team roles, [shared dashboards](../apps/web/src/app/api/share/[shareId]/route.ts) and an [email adapter](../apps/web/src/lib/email.ts). | [Payment connections](https://datafa.st/docs/connect-payment-provider), [server-confirmed events](https://datafa.st/docs/api/website/goals/create), [weekly reports](https://datafa.st/changelog/email-reports) and [goal alerts](https://datafa.st/docs/api/account/alerts/create). |

## Build order

Ranks 1–3 help any team with an observable goal and reuse existing events. Rank 4 gives selling sites a stronger measure of value, with extra setup and reliability costs. Ranks 5–8 address specific measurement and reporting needs. Effort estimates compare scope across features, including both database adapters where applicable.

| Rank | User decision | Where to add it and first useful scope | Effort |
| --- | --- | --- | --- |
| **1** | Which sources bring signups or leads? | **Overview → Goals.** Pick an event or success page, pin a primary goal and compare conversions by source, campaign and entry page. Include the previous period. | Medium |
| **2** | Which channels and offers deserve more effort? | **Sources and goal details.** Group search, paid, email, social, referral and AI referrals. Keep raw values available. Expose UTM content and term. Break down the chosen event by allowed properties such as `plan`. | Medium |
| **3** | Where do promising visitors leave? | **Filter bar → Funnels → User Journeys.** Save a per-site segment, carry dates and filters between views, and open the visits that completed or abandoned a step. Start with “mobile visitors from email who reached pricing.” | Medium |
| **4** | Which campaigns bring paying customers? | **Website Settings → Integrations and Overview → Revenue.** Start with trusted server events, a payments API and one Stripe Checkout integration. Add net revenue, payments, refunds and unmatched amounts to the same acquisition reports. | Large |
| **5** | How can I measure a button or pricing section without writing JavaScript? | **Tracking Code.** Generate opt-in [HTML click attributes](https://datafa.st/docs/custom-goals) and [section visibility events](https://datafa.st/docs/scroll-tracking). Add [outbound clicks](https://datafa.st/docs/api/website/breakdowns/exit-clicks) by destination domain. Keep a click distinct from a confirmed signup. | Small–medium |
| **6** | Did results change this week, or did an important lead arrive? | **Website Settings → Reports.** Send a weekly goal and source comparison, then optional email alerts on selected goals. Require configured email, check access at send time and prevent duplicate deliveries across replicas. | Medium |
| **7** | Did a release coincide with a change? | **Overview chart.** Add dated [manual notes](https://datafa.st/changelog/notes-and-analytics-improvements) for deployments and campaigns. Consider [GitHub overlays](https://datafa.st/docs/github-integration) only if people regularly add release notes. | Small |
| **8** | Which organic pages should we improve? | **Sources → Search.** Offer [Google Search Console](https://datafa.st/docs/google-search-console) clicks, impressions and click-through rate by query and page. Show observed landing-page conversions separately. Any keyword-level revenue would be an estimate. | Large |

**When to change the order.** If the first pilot teams sell through Stripe and will connect test checkouts, move revenue immediately after rank 1. If most cannot track an outcome yet, move the tracking helpers up instead. For agencies already sharing client reports, prioritize weekly delivery over payment work.

## First release acceptance criteria

### A team can choose a campaign to repeat

Example of the proposed report using **illustrative numbers** and a primary goal of `signup` over the last 30 days.

| Campaign | Entry page | Sessions | Sessions with signup | Conversion rate |
| --- | --- | ---: | ---: | ---: |
| Social launch | `/` | 1,000 | 20 | 2% |
| Partner newsletter | `/pricing` | 300 | 24 | 8% |

The newsletter brought four more signups with 700 fewer sessions. The team could repeat the placement and test the pricing page with social traffic. Both the channel and landing page changed, so the comparison alone cannot isolate the cause.

### A campaign can get credit after its tag disappears

In the first session from the [sample traffic generator](../apps/web/src/lib/seed-demo.ts), the visitor lands on `/` with the `launch` campaign, visits `/pricing` and `/signup`, triggers `signup`, then visits `/welcome`. Only the landing event carries the tag.

| How the sample is counted | Signups credited to launch |
| --- | ---: |
| Require the signup event itself to contain the campaign | 0 |
| Select the session by its entry campaign, then look for signup | 1 |

This synthetic example illustrates how the new funnel filters work. Both [PostgreSQL](../packages/analytics/src/adapters/postgres.ts) and [ClickHouse](../packages/analytics/src/adapters/clickhouse.ts) use matching pageviews to select visits, then check all events in those visits within the date range for ordered steps.

### A site owner can answer the question without a new deployment

1. Choose an existing event such as `signup` or a pageview of a success path. Preview matches in retained history. Explain when no matching event has arrived. Give editors control of the primary goal and let viewers explore it.
2. Show **eligible sessions, converted sessions, conversion rate and total completions**. Use sessions with a pageview in the selected range. Count a session once if it contains a matching event or success page in that range. If one of ten sessions contains two signups, show two completions, one converted session and a **10%** conversion rate. A zero denominator displays a dash. Keep the existing [visitor-based funnel rate](../packages/analytics/src/funnel.ts) separately labeled.
3. Assign one source per session using entry UTM source, then external referrer, then **Direct / unknown**. Keep sessions with missing tags. Calculate rates before truncating results, group the long tail under **Other**, and show sample sizes. The existing [top-row percentages](../packages/analytics/src/adapters/postgres.ts) answer a different question.
4. Verify identical results on both databases with the demo case, repeat actions, missing tags, excluded parameters, two websites and a session boundary. Keep the tracker unchanged. Add a read-only demo goal, update the API and dashboard guides and test that shared links expose no new fields.

**Measurement limit.** [Visitor IDs rotate at midnight UTC](../apps/web/src/lib/ingestion/processor.ts). [New sessions](../packages/analytics/drizzle/0002_active_sessions.coordinator.sql) start after 30 minutes of inactivity or a visitor ID change. A visit at 10:29 and signup at 10:31 now stay together. Historical fixed-block sessions retain their original IDs. Use explicit, unambiguous account links for a later cross-day report.

## Revenue release criteria

- **Separate collection from verification.** The [browser collector](../apps/web/src/app/api/collect/route.ts) uses a [bounded event buffer](../apps/web/src/lib/ingestion/buffer.ts). Keep financial records on a durable, authenticated server path. [API key records](../apps/web/src/payload/collections/api-keys.ts) exist. Add site permission checks, write scopes and revocation before using keys for server events.
- **Start with one checkout flow.** Support a [provider-independent payment API](https://datafa.st/docs/api/website/payments/create) and verified Stripe notifications. DataFast's [Stripe Checkout guide](https://datafa.st/docs/stripe-checkout-api) passes identifiers from cookies in checkout metadata. For TideMeter, give the merchant backend a short-lived, opaque reference to the current session, scoped to one website. Attach it to the checkout so a delayed payment can be matched without persistent visitor cookies. Store no card details or raw customer emails. Leave ambiguous matches unassigned.
- **Make totals auditable.** Deduplicate retries by site, provider and transaction or refund ID. Track partial refunds separately, distinguish renewals from new purchases and keep currencies separate. Show matched and unmatched net revenue, the match rate and revenue per eligible session. A linked session with an unknown source differs from a payment with no linked session.
- **Test before adding providers.** Send the same $100 payment notification twice, refund $20 and add a separate $50 payment with no linked session. The report should show $130 net, with $80 attributed and $50 unmatched. Require explicit financial access, exclude revenue from public shares and cover retention and history deletion.

## What to validate before expanding

Run a short pilot with two SaaS teams, two lead-generation or content sites and one agency. Ask each to pick an outcome, compare two sources by volume and conversion rate, and name one action they would take. A proposed release target is four of five completing this unaided in five minutes. Follow up after a week to see which report they used again. Use voluntary feedback without adding installation telemetry.

Defer [ad spend and return on ad spend](https://datafa.st/changelog/meta-ads-attribution) until payments reconcile. Defer [session replay](https://datafa.st/docs/session-replay) because it increases storage and redaction work, and DataFast itself excludes cookieless visits. Treat [crawler traffic](https://datafa.st/docs/bot-traffic-tracking) as a separate server-side product from human referrals via AI assistants. Revisit [Plausible imports](https://datafa.st/docs/import-from-plausible), mobile apps, live maps and [AI tooling](https://datafa.st/docs) when users show a recurring need that the core reports cannot meet.
