/**
 * The welcome tour for new users: what each part of the site is for and how its numbers are counted.
 * Pure data + the rule for when to offer it. Every visible string is a msg() (ADR 0007).
 * The wording of the metric steps follows ADR 0020, 0023 and 0024 — change them together.
 */
import { msg } from "../i18n/core";

export const TOUR_STATUSES = ["new", "skipped", "done"] as const;
export type TourStatus = typeof TOUR_STATUSES[number];

/** Section the step opens behind the tour card, so the user sees what is described. */
export type TourSection = "home" | "overview" | "journal" | "playbook" | "strategy-control";

/** Example picture shown in the tour card: a small mock of what the step describes. */
export type TourVisual = "sections" | "clocks" | "import" | "review" | "r-scale" | "outcomes" | "checklist" | "prop";

export type TourStep = {
  key: string;
  section: TourSection | null;
  /** `data-tour` anchors highlighted on the page; every one found is outlined, missing ones are skipped. */
  targets: string[];
  visual: TourVisual | null;
  /** One short line shown next to the highlighted element (phone: the second half of a step). */
  hint: string | null;
  title: string;
  body: string;
  points: string[];
};

export const TOUR_STEPS: readonly TourStep[] = [
  {
    key: "welcome", section: "home", targets: ["nav", "nav-phone"], visual: "sections", hint: msg("Sections live here: Home, Overview, Journal, Playbook and more."),
    title: msg("A journal that keeps you to your system"),
    body: msg("MQVault records your trades, counts what they really give you and stops you before you break your own rules. Two minutes — here is how it works."),
    points: [msg("Home: today, limits and what needs a review"), msg("Overview: statistics and prop progress"), msg("Journal: every trade with its review"), msg("Playbook: your rules as a checklist before entry")],
  },
  {
    key: "accounts", section: "home", targets: ["account-switcher"], visual: "clocks", hint: msg("Pick an account here, or all of them at once. Each account keeps its own broker time zone."),
    title: msg("Accounts and time zones"),
    body: msg("Add each trading account — personal or prop. Two clocks matter:"),
    points: [msg("Your time zone (Settings) decides what “today” means for your days, weeks and calendar."), msg("The broker time zone of an account is the time your terminal shows. CSV import, manual entry and the prop day follow it."), msg("Accounts of different brokers can have different broker zones.")],
  },
  {
    key: "trades", section: "journal", targets: ["journal-import", "journal-add"], visual: "import", hint: msg("Import a CSV from your broker or add a trade by hand."),
    title: msg("Bring in your trades"),
    body: msg("Three ways, mix them as you like:"),
    points: [msg("CSV export from your broker — duplicates are skipped."), msg("MT5 Bridge — a small program on your PC that syncs trades automatically."), msg("By hand in the journal.")],
  },
  {
    key: "review", section: "journal", targets: ["journal-review", "journal-list"], visual: "review", hint: msg("Open a trade to review it; “Day review” goes through the whole day."),
    title: msg("Review every trade"),
    body: msg("A trade is worth more when you know why you took it. In the journal mark the setup, emotion and mistakes, add a screenshot. Home reminds you what is not reviewed yet."),
    points: [msg("Risk and R are counted from the initial stop, not from a stop moved later."), msg("Several entries into one move can be linked into one idea.")],
  },
  {
    key: "metrics", section: "overview", targets: ["widget-winrate", "widget-avg_r"], visual: "r-scale", hint: msg("Win rate counts wins against losses; break-even is shown under it."),
    title: msg("How the numbers are counted"),
    body: msg("Every figure uses closed trades only; an open trade has no result yet."),
    points: [
      msg("R = net P&L ÷ initial risk. −1R is a full stop, +2R is twice the risk."),
      msg("Break-even: |R| below 0.1 (you can change it in Playbook). It is neither a win nor a loss."),
      msg("Win rate = wins ÷ (wins + losses); break-even trades are shown as their own share."),
      msg("Expectancy and average R say whether the system earns. 35 % wins at 2–3R is a winning system."),
      msg("Profit factor = gross profit ÷ gross loss; above 1 is profitable."),
    ],
  },
  {
    key: "outcomes", section: "overview", targets: ["widget-r_distribution", "widget-drawdown"], visual: "outcomes", hint: msg("Where your trades end, and how deep and long the drawdowns were."),
    title: msg("R outcomes and drawdown"),
    body: msg("Two charts answer the questions a trader asks most:"),
    points: [msg("R outcomes: how many trades end at a full stop, at break-even, and which targets the winners reach."), msg("Drawdown: the deepest fall from a balance peak, in the order trades closed, and how long recovery took.")],
  },
  {
    key: "playbook", section: "playbook", targets: ["playbook-status"], visual: "checklist", hint: msg("Today’s state: trading window, limits and the risk to use now."),
    title: msg("Playbook: rules before the entry"),
    body: msg("Write your trading system as numbers: trading windows, trades and stops per day, risk, minimum R:R. A trade plan is saved only when every point of the checklist passes."),
    points: [msg("Stops of the day count trades closed today — also those opened yesterday."), msg("Risk steps down after a losing streak and back up after wins, as your rules say."), msg("Each trade is marked on plan or off plan, so you see what breaking rules costs.")],
  },
  {
    key: "prop", section: "overview", targets: ["prop-progress", "account-switcher"], visual: "prop", hint: msg("Choose a prop account to see the target and the room to each limit."),
    title: msg("Prop accounts"),
    body: msg("Enter the rules of your challenge on the account card and follow the distance to each limit:"),
    points: [msg("Profit target: what is left to reach it."), msg("Max loss (static): the room to the floor and the lowest balance so far."), msg("Daily loss: trades closed that day on the broker clock, limit from the balance at the start of the day."), msg("Facts only — there is no pass or fail verdict; open positions are not included.")],
  },
  {
    key: "done", section: "home", targets: [], visual: null, hint: null,
    title: msg("You are ready"),
    body: msg("Start with the first steps on Home: add an account and bring in your trades. You can take this tour again any time in Settings, and every section is explained in Help."),
    points: [],
  },
];

/**
 * Offer the tour once, to a workspace that is really new: no accounts and no trades yet. An existing user
 * is not interrupted; they can open it from Settings or Help (`?tour=1`).
 */
export function shouldOfferTour(status: TourStatus, accounts: number, trades: number): boolean {
  return status === "new" && accounts === 0 && trades === 0;
}

export function sanitizeTourStatus(value: unknown): TourStatus {
  return TOUR_STATUSES.includes(value as TourStatus) ? value as TourStatus : "new";
}
