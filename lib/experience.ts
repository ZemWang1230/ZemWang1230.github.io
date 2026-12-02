export type ExperienceChapter = {
  id: string;
  label: string;
  role: string;
  org: string;
  period: string;
  summary: string;
  current: boolean;
};

export type ExperienceProject = {
  id: string;
  label: string;
  title: string;
  kind: string;
  summary: string;
  href?: string;
  room: string;
};

export const chapters: ExperienceChapter[] = [
  {
    id: "hashkey-chain",
    label: "HASHKEY",
    role: "Senior R&D Engineer",
    org: "HashKey Chain",
    period: "2026 — Present",
    summary:
      "Focused on the trading and RWA modules — the contracts, and the backend that sits behind them.",
    current: true,
  },
];

export const currentRole = chapters.find((chapter) => chapter.current) ?? chapters[0];

export const projects: ExperienceProject[] = [
  {
    id: "htp",
    label: "HTP",
    title: "HashKey Trading Platform",
    kind: "Trading",
    summary:
      "Secondary-market trading for tokenised stocks, funds, bonds, and other real-world assets.",
    room: "Trading hall",
  },
  {
    id: "tradego",
    label: "TRADEGO",
    title: "TradeGo",
    kind: "RWA",
    summary:
      "On-chain lending for trade finance: each borrower has a dedicated pool, with credit NFTs, bill-of-lading collateral, and loan-note NFTs governing limits and repayment, and stablecoins for disbursement and settlement.",
    room: "Cargo registry",
  },
  {
    id: "luxrwa",
    label: "LUXRWA",
    title: "LuxRWA",
    kind: "RWA",
    summary:
      "On-chain securitization for luxury physical assets: each piece is certified as an ERC-721, then issued as ERC-3643-style share tokens for compliant primary and secondary trading, snapshot dividends, and redemption of the object when one holder owns every share.",
    href: "https://github.com/ZemWang1230/LuxRWA",
    room: "Asset vault",
  },
  {
    id: "timelock",
    label: "TIMELOCK",
    title: "Timelock Dapp",
    kind: "Infrastructure",
    summary:
      "A dapp for Compound Timelock and OpenZeppelin TimelockController: queue a call behind a delay, wait until it is ready, then execute or cancel.",
    room: "Execution control",
  },
];
