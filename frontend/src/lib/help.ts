/** All the help text in one place, written in plain words. Tooltips and the Help page both use it. */

export interface HelpTerm {
  title: string;
  text: string;
  /** The id of the Help page section that explains this in more detail. */
  section?: string;
}

export const TERMS = {
  status: {
    title: "Status",
    text: "Up means the last checks passed. Degraded means the site answers but is slow. Down means it failed several checks in a row. Paused means checking is switched off.",
    section: "statuses",
  },
  degraded: {
    title: "Degraded",
    text: "The site is answering, but much slower than usual for several checks in a row. This is a warning only. It does not create an incident.",
    section: "statuses",
  },
  down: {
    title: "Down",
    text: "The site failed 3 checks in a row. UptimeGlass then opens an incident and sends your alerts.",
    section: "statuses",
  },
  method: {
    title: "Method",
    text: "How UptimeGlass asks for the page. GET loads the whole page, so it can look for a keyword. HEAD only asks if the page exists, which is lighter but cannot check a keyword.",
    section: "monitors",
  },
  interval: {
    title: "Check every",
    text: "How often the site is checked, in seconds. 300 means every 5 minutes. The smallest value is 60. Shorter times notice problems sooner.",
    section: "monitors",
  },
  timeout: {
    title: "Timeout",
    text: "How long to wait for an answer before counting the check as failed. If your site is often slow, raise this.",
    section: "monitors",
  },
  expectedStatus: {
    title: "Expected status",
    text: "The answer code that means all is well. Most sites answer 200. If your page redirects to a login, it might answer 401 or 302 instead.",
    section: "monitors",
  },
  keyword: {
    title: "Keyword",
    text: "Optional. The page must contain this text, or the check fails. It catches pages that load but show an error message.",
    section: "monitors",
  },
  uptime: {
    title: "Uptime",
    text: "The share of checks that passed in the time range you picked. 99.9% means about 1 check in 1000 failed.",
    section: "charts",
  },
  average: {
    title: "Average",
    text: "The normal response time in milliseconds, across successful checks. Lower is faster.",
    section: "charts",
  },
  p95: {
    title: "p95",
    text: "The slow end of response times. 95 out of 100 checks were faster than this number. It shows what your slower visitors feel.",
    section: "charts",
  },
  checks: {
    title: "Checks",
    text: "How many times the site was checked in this time range.",
    section: "charts",
  },
  incidents: {
    title: "Open incidents",
    text: "An incident is one outage, from the moment a site goes down until it recovers. Open means it is still going on.",
    section: "incidents",
  },
} as const satisfies Record<string, HelpTerm>;

export type TermId = keyof typeof TERMS;

export interface HelpSection {
  id: string;
  title: string;
  /** Short paragraphs. */
  body: string[];
  /** Numbered steps, when the section is a how-to. */
  steps?: string[];
}

export const SECTIONS: HelpSection[] = [
  {
    id: "start",
    title: "Quick start",
    body: ["You can be watching your first website in about a minute."],
    steps: [
      "Open Monitors and press Add monitor. Give it a name and paste the address of your site, for example https://example.com.",
      "Press Create monitor. UptimeGlass checks it right away and then keeps checking.",
      "Open Alerts and add a place to be told when something breaks: email, Telegram or a webhook. Then open your monitor and switch that channel on.",
      "Optional: open Status pages to share a public page that shows your sites are up.",
    ],
  },
  {
    id: "flow",
    title: "How the pieces fit together",
    body: [
      "A monitor is a website you want to watch. UptimeGlass visits it on a schedule. Each visit is called a check.",
      "If checks keep failing, the monitor turns Down and an incident is opened. That is when your alert channels are told.",
      "When the site answers again, the incident closes by itself and you get a recovery message.",
      "A status page is a separate public page. It shows the monitors you pick, so your customers can see what is happening without asking you.",
    ],
    steps: [
      "Monitor: the website you watch.",
      "Check: one visit, repeated on a schedule.",
      "Status: Up, Degraded or Down, worked out from recent checks.",
      "Incident: opened when a monitor goes Down, closed when it recovers.",
      "Alert: a message sent to your channels when an incident opens or closes.",
      "Status page: the public view of your monitors.",
    ],
  },
  {
    id: "statuses",
    title: "What the statuses mean",
    body: [
      "Up: recent checks passed and the site is answering normally.",
      "Degraded: the site answers, but is much slower than its own normal speed for a few checks in a row. You get a warning on the dashboard, but no incident and no alert.",
      "Down: 3 checks in a row failed. UptimeGlass re-checks every 20 seconds while it confirms, so one network blip does not wake you up. It then opens one incident.",
      "Paused: you switched checking off. Nothing is checked and nothing alerts.",
      "Pending: the monitor was just created and has not been checked yet.",
      "To recover, a Down site needs 2 good checks in a row.",
    ],
  },
  {
    id: "monitors",
    title: "Monitors",
    body: [
      "Add a monitor with its name and address. The address must be public. Private and internal addresses are refused for safety.",
      "Check every sets how often the site is visited. The smallest value is 60 seconds.",
      "Timeout is how long to wait before a check counts as failed.",
      "Expected status is the answer code that means success. Most sites use 200.",
      "Keyword is optional. If you set one, the page must contain that text, or the check fails.",
      "You can pause a monitor when you do maintenance, so it does not raise false alarms. Resume it afterwards.",
    ],
  },
  {
    id: "charts",
    title: "Reading the charts and numbers",
    body: [
      "Uptime is the share of checks that passed in the time range you chose.",
      "Average is the normal response time. p95 is the slow end: 95 out of 100 checks were faster than it.",
      "The latency chart shows response time over time. A sudden rise means the site got slower.",
      "Uptime by day shows one square per day. Green is healthy and red means failures that day. Grey means no data.",
    ],
  },
  {
    id: "incidents",
    title: "Incidents",
    body: [
      "An incident is one outage. It starts when a monitor goes Down and ends when it recovers.",
      "Each outage creates exactly one incident, however many checks fail. You can see how long it lasted and what went wrong, for example a timeout or an unexpected status code.",
      "Use the filters to see only open incidents, or those of one monitor.",
    ],
  },
  {
    id: "alerts",
    title: "Alert channels",
    body: [
      "A channel is a place where UptimeGlass sends messages: email, Telegram or a webhook.",
      "Email and Telegram channels must be verified once, with a code, so nobody can send alerts to an address that is not theirs.",
      "A webhook sends a signed message to your own server. Use the secret shown once at creation to check that a message is genuine.",
      "Adding a channel is not enough. Open a monitor and switch the channel on for it. This lets you send important monitors to a loud channel and others to a quiet one.",
      "You are also warned when an SSL certificate is about to expire, 30, 14 and 7 days before.",
    ],
  },
  {
    id: "status-pages",
    title: "Status pages",
    body: [
      "A status page is a public web page at /status/your-name. Anyone with the link can see it. No login is needed.",
      "Choose which monitors appear and what they are called. Internal names stay private.",
      "The page is refreshed about every 30 seconds.",
      "You can switch a page off without deleting it.",
    ],
  },
  {
    id: "faq",
    title: "Questions people ask",
    body: [
      "Why did my site not go Down at the first failure? UptimeGlass waits for 3 failures in a row. This avoids false alarms from a brief network problem.",
      "Why is a monitor Degraded but there is no incident? Degraded is a warning that the site is slow. Only a real outage opens an incident.",
      "Why was my address refused? Private, internal and local addresses cannot be monitored. This protects the server from being tricked into visiting them.",
      "How long is my history kept? Detailed checks are kept for 30 days. Hourly summaries are kept for a year.",
      "Why does the page say Live or Reconnecting? That light shows the connection that pushes new results to your screen without refreshing.",
    ],
  },
];
