import type {
  AnalyticsRepository,
  DateRange,
  GoalDefinition,
} from "@tidemeter/analytics";
import type { Website } from "@/payload-types";
import { getPreviousPeriod } from "@/lib/utils/date";

type Site = Pick<Website, "id" | "domain" | "name" | "primaryGoal">;
type WeeklyReports = Pick<
  AnalyticsRepository,
  "getStats" | "getGoalReport" | "getBreakdown"
>;

const footer = "Manage these emails in Website Settings → Reports.";

// Keep user-defined names on one line, including in the email subject.
function label(value: string) {
  return value
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, " ")
    .trim()
    .slice(0, 120);
}

function goalLabel(goal: GoalDefinition) {
  return `${goal.type === "event" ? "Event" : "Page"} “${label(goal.value)}”`;
}

function sourceLabel(value: string) {
  // UTM sources come from visitors. Do not mail URLs or email addresses.
  return /[@?#:]|\/\//.test(value) ? "(hidden source)" : label(value);
}

function days({ from, to }: DateRange) {
  return `${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)} UTC`;
}

function rate(value: number | null) {
  if (value === null) return "no eligible sessions";
  return value > 0 && value < 0.01 ? "<0.01%" : `${value.toFixed(2)}%`;
}

export async function weeklyMessage(
  repo: WeeklyReports,
  website: Site,
  dateRange: DateRange,
) {
  const { primaryGoal: goal, domain } = website;
  const previous = getPreviousPeriod(dateRange);

  async function week(range: DateRange) {
    const query = { websiteId: String(website.id), domain, dateRange: range };
    const [stats, report] = await Promise.all([
      repo.getStats(query),
      goal
        ? repo.getGoalReport({ ...query, goal })
        : repo.getBreakdown(query, "referrer_domain", 5),
    ]);
    if ("summary" in report) {
      const sources = report.sources
        .filter((row) => !row.other)
        .slice(0, 5)
        .map(
          (row) =>
            `${sourceLabel(row.value)} · ${row.sessions} · ${row.completions}`,
        );
      return { stats, goal: report.summary, sources };
    }
    return {
      stats,
      sources: report.data.map(
        (row) => `${sourceLabel(row.value)} · ${row.visitors}`,
      ),
    };
  }

  const [current, prior] = await Promise.all([week(dateRange), week(previous)]);
  const lines = [
    days(dateRange),
    `Compared with ${days(previous)}`,
    "",
    `Visitors · ${current.stats.visitors} vs ${prior.stats.visitors}`,
    `Pageviews · ${current.stats.pageviews} vs ${prior.stats.pageviews}`,
  ];
  if (goal && current.goal && prior.goal) {
    lines.push(
      "",
      `Primary goal · ${goalLabel(goal)}`,
      `Completions · ${current.goal.completions} vs ${prior.goal.completions}`,
      `Same-session conversion · ${rate(current.goal.conversionRate)} vs ${rate(prior.goal.conversionRate)}`,
    );
  }

  // Each week's top sources may differ. Missing rows do not imply zero visits.
  lines.push(
    "",
    goal ? "Top sources · sessions · completions" : "Top referrers · visitors",
    days(dateRange),
    current.sources.join("\n") || "No results",
    "",
    days(previous),
    prior.sources.join("\n") || "No results",
  );
  return {
    subject: `TideMeter weekly report · ${label(website.name)}`,
    text: [...lines, "", footer].join("\n"),
  };
}

export async function goalMessage(
  repo: Pick<AnalyticsRepository, "countGoalCompletions">,
  website: Site,
  dateRange: DateRange,
  goals: GoalDefinition[],
) {
  const counts = await repo.countGoalCompletions(
    String(website.id),
    dateRange,
    goals,
  );
  const lines = goals.flatMap((goal, i) =>
    counts[i] > 0 ? [`${goalLabel(goal)} · ${counts[i]}`] : [],
  );
  if (!lines.length) return null;

  const time = (date: Date) =>
    date.toISOString().slice(0, 19).replace("T", " ");
  return {
    subject: `TideMeter goal notification · ${label(website.name)}`,
    text: [
      `${time(dateRange.from)} to ${time(dateRange.to)} UTC`,
      "",
      "Goal completions",
      ...lines,
      "",
      footer,
    ].join("\n"),
  };
}
