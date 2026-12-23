type ActorIntent = {
  kind: "actor";
  action: "acquisition" | "sale";
  namedParty: string;
  namedRole: "buyer" | "seller" | "target";
};

type AmountIntent = {
  kind: "amount";
  field: "budget" | "price" | "cost" | "fee" | "valuation" | "payment";
  scope?: string;
  item?: string;
};

type ValueIntent = ActorIntent | AmountIntent;

const actorWording = String.raw`(?:who|(?:what|which) (?:company|business|firm|organization|party|group|person|buyer|seller))`;
const eventWording = String.raw`(?:acquir(?:e[ds]?)|buy|buys|bought|purchas(?:e[ds]?)|take over|took over|sell|sells|sold)`;
const askedActor = new RegExp(
  `^${actorWording} (?:has |had |have |did )?(${eventWording}) (.+)$`,
  "iu",
);
const askedTarget = new RegExp(
  `^${actorWording} did (.+?) (${eventWording})$`,
  "iu",
);
const passiveActor = new RegExp(
  `^${actorWording} (?:was|were) (.+?) (${eventWording}) by$`,
  "iu",
);
const saleWord = /^(?:sell|sells|sold)$/iu;

function normalized(text: string): string {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ");
}

const amountField = /\b(budget|cost|price|fee|valuation|payment)s?\b/iu;
const amountModifiers = String.raw`(?:(?:the|its|their|your|our|confirmed|approved|proposed|estimated|final|original|latest|current|actual|total)\s+)*`;
const endField = new RegExp(
  `^(?:what|which) (?:is|are|was|were) ${amountModifiers}(.+?) (?:budget|cost|price|fee|valuation|payment)s?$`,
  "iu",
);
const fieldForEntity = new RegExp(
  `^(?:what|which) (?:is|are|was|were) ${amountModifiers}(?:budget|cost|price|fee|valuation|payment)s? (?:for|of) (.+)$`,
  "iu",
);
const howMuchPaid =
  /^(?:how much) (?:did|does|do|has|have|was|is) (.+?) (?:pay|pays|paid|spend|spent|cost|costs|charge|charged)(?: (?:on|for) (.+))?$/iu;

/** Classify questions that request a value or a particular actor, independently of retrieved passages. */
export function recallValueIntent(question: string): ValueIntent | undefined {
  const text = question
    .normalize("NFKC")
    .trim()
    .replace(/[?!.]+$/u, "");
  const actor = askedActor.exec(text);
  const passive = !actor ? passiveActor.exec(text) : null;
  const target = !actor && !passive ? askedTarget.exec(text) : null;
  if (actor || passive || target) {
    const actionWord = actor?.[1] ?? passive?.[2] ?? target?.[2] ?? "";
    const name = actor?.[2] ?? passive?.[1] ?? target?.[1] ?? "";
    const namedParty = normalized(name.replace(/^the\s+/iu, ""));
    const action = saleWord.test(actionWord) ? "sale" : "acquisition";
    if (
      namedParty &&
      !/^(?:it|this|that|they|them|the company|the business)$/u.test(namedParty)
    ) {
      return {
        kind: "actor",
        action,
        namedParty,
        namedRole: target ? (action === "sale" ? "seller" : "buyer") : "target",
      };
    }
    return undefined;
  }

  const field = text.match(amountField)?.[1]?.toLowerCase() as
    AmountIntent["field"] | undefined;
  const paid = text.match(howMuchPaid);
  const fieldRequest =
    /^(?:what|which)\s+(?:(?:is|was|are|were)\b|(?:(?:approved|confirmed|total|estimated|proposed)\s+)*(?:budget|cost|price|fee|valuation|payment)s?\b)/iu.test(
      text,
    );
  if (!paid && !(field && (fieldRequest || /^how much\b/iu.test(text))))
    return undefined;
  const explicitlyScoped =
    text.match(fieldForEntity)?.[1] ?? text.match(endField)?.[1];
  const name = explicitlyScoped ?? paid?.[1];
  const scope =
    name && !/^(?:the|its|their|your|our|it|this|that|i|we|you)$/iu.test(name)
      ? normalized(name.replace(/^the\s+/iu, "").replace(/['’]s$/iu, ""))
      : undefined;
  const item = paid?.[2]
    ? normalized(paid[2].replace(/^(?:the|a|an)\s+/iu, ""))
    : undefined;
  return { kind: "amount", field: field ?? "payment", scope, item };
}

function clauses(quote: string): string[] {
  return quote
    .split(
      /(?<=[!?])\s+|(?<=[.])(?<!\b(?:inc|corp|co|ltd)\.)\s+|[;\n]|\s+\b(?:whereas|but|while)\b\s+/iu,
    )
    .map((text) => text.trim())
    .filter((text) => text && !text.endsWith("?"));
}

const actorProvenance =
  /\b(?:no|not|never|never did|doesn't|didn't|wasn't|if|unless|might|could|would|may|planned?|plans|planning|prospective|proposed|pending|rumou?red|reportedl?y|potential|consider(?:s|ed|ing)?|denied|disputed|cancel(?:led|ed))\b/iu;
const acquisitionRetracted =
  /^(?:the|this|that|its)\s+(?:acquisition|deal|transaction|purchase|sale)\b[^.!?]{0,100}\b(?:cancel(?:led|ed)|withdrawn|rescinded|abandoned|denied|retracted|did not (?:close|happen|complete))\b/iu;
const actorVerbs = {
  acquisition: String.raw`(?:acquired|bought|purchased|took over)`,
  sale: String.raw`(?:sold)`,
};

function partyText(value: string): string {
  return value
    .trim()
    .replace(/^(?:the|company|firm)\s+/iu, "")
    .replace(
      /\s+(?:on\s+(?:\d|[\p{Lu}])|in\s+\d{4}|for\s+(?:\p{Sc}|\d)|last\s+(?:year|month|week)|from\s+[\p{Lu}]|after\s+the\s+|following\s+the\s+).*/u,
      "",
    )
    .replace(/[,;!?].*$/u, "")
    .replace(/\.$/u, "")
    .trim();
}

function namesParty(value: string): boolean {
  // Require an identifiable named participant. The role alone cannot answer who.
  return (
    /^(?:[\p{Lu}\d][\p{L}\p{N}&.'’-]*)(?:\s+(?:[\p{Lu}\d][\p{L}\p{N}&.'’-]*|&|of|and|de|the)){0,7}$/u.test(
      value,
    ) &&
    !/^(?:it|they|we|i|he|she|company|business|investor|buyer|seller|vendor|supplier|partner|unnamed|undisclosed|unknown|another|someone|somebody|the company)$/iu.test(
      value,
    )
  );
}

function actorClaim(intent: ActorIntent, clause: string): boolean {
  const stated = clause.replace(/\bMay(?=\s+\d{1,2}\b)/gu, "month");
  if (actorProvenance.test(stated)) return false;
  const verb = actorVerbs[intent.action];
  const passive = new RegExp(
    `^(.+?) (?:was|were|has been|had been) ${verb} by (.+)$`,
    "iu",
  ).exec(clause);
  const active = !passive
    ? new RegExp(`^(.+?) (?:has |had )?${verb} (.+)$`, "iu").exec(clause)
    : undefined;
  const match = passive ?? active;
  if (!match?.[1] || !match[2]) return false;
  const party = partyText(passive ? match[2] : match[1]);
  const target = partyText(passive ? match[1] : match[2]);
  return intent.namedRole === "target"
    ? normalized(target) === intent.namedParty && namesParty(party)
    : normalized(party) === intent.namedParty && namesParty(target);
}

const quantity = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const magnitude = String.raw`(?:\s*(?:[kmb]|thousand|million|billion)\b)?`;
const currency = String.raw`(?:USD|CAD|AUD|NZD|SGD|HKD|EUR|GBP|JPY|CHF|INR|dollars?|euros?|pounds?|yen|rupees?|francs?|cents?)`;
const monetaryAmount = String.raw`(?:\p{Sc}\s*${quantity}${magnitude}|${currency}\s+${quantity}${magnitude}|${quantity}${magnitude}\s*${currency}\b)`;
const bareAmount = String.raw`${quantity}(?![\p{L}\p{N},:/-]|\.\d|\s+(?:minutes?|hours?|days?|weeks?|months?|years?|people|guests?|tickets?)\b)`;
const freeAmount = /\b(?:free of charge|at no cost|no charge|zero cost)\b/iu;

const amountWords: Record<AmountIntent["field"], string> = {
  budget: String.raw`(?:budget(?:s|ed)?|allocat(?:ed|ion)|earmark(?:ed|s)?)`,
  cost: String.raw`(?:costs?|priced?|prices?|expenses?|charged?|quoted?|total(?:ed|led)?|rent)`,
  price: String.raw`(?:priced?|prices?|charged?|quoted?|costs?|retails?)`,
  fee: String.raw`(?:fees?|charges?|charged)`,
  valuation: String.raw`(?:valuations?|valued|worth)`,
  payment: String.raw`(?:payments?|paid|pay|spends?|spent|costs?|charged?|billed|reimburse[dms]?)`,
};
const canceledValue =
  /\b(?:no longer|withdrawn|rescinded|cancel(?:led|ed)|not (?:paying|paid|budgeted|charged|priced|valued)|was in error|incorrect)\b/iu;
const hypotheticalValue =
  /\b(?:if|unless|assuming|were to|in the event that|contingent on|hypothetical|illustrative only|for example)\b/iu;
const retractedAmount =
  /\b(?:(?:this|that|it|the (?:amount|number|figure|value|estimate)) (?:was|is) (?:only |just |merely )?(?:a hypothetical|hypothetical|incorrect|outdated|withdrawn|superseded)|(?:revised|changed|replaced|withdrew|retracted) (?:this|that|the) (?:amount|number|figure|value|estimate))\b/iu;
const amountConnector = String.raw`(?:\s+(?:is|are|was|were|of|at|to|for|by|set|comes|came|stood|stands|remain(?:s|ed)?|about|around|approximately|roughly|under|over|estimated|proposed|tentatively|previously|originally|confirmed|not|will|be|between|up|now))*\s*[:=]?\s*`;

function includesName(clause: string, name: string): boolean {
  return ` ${clause} `.includes(` ${name} `);
}

function ownsAmount(
  clause: string,
  start: number,
  end: number,
  requested: readonly string[],
  sourceNames: readonly string[],
): boolean {
  if (!requested.length) return true;
  const before = ` ${normalized(clause.slice(0, start))} `;
  const assertion = ` ${normalized(clause.slice(start, end))} `;
  const after = normalized(clause.slice(end));
  return requested.some((owner) => {
    const identity = ` ${owner} `;
    if (
      assertion.includes(` for${identity}`) ||
      assertion.includes(` of${identity}`) ||
      after.startsWith(`for ${owner} `) ||
      after === `for ${owner}`
    )
      return true;
    const position = before.lastIndexOf(identity);
    if (position < 0) return false;
    const intervening = before.slice(position + identity.length).trim();
    return (
      intervening.split(/\s+/u).length <= 4 &&
      !/\b(?:tracks?|tracked|reports?|reported|monitors?|monitored|mentions?|mentioned|compares?|compared|manages?|managed|reviews?|reviewed|documents?|documented|and|or)\b/iu.test(
        intervening,
      ) &&
      !sourceNames.some(
        (name) => name !== owner && includesName(intervening, name),
      )
    );
  });
}

function amountClaim(
  intent: AmountIntent,
  clause: string,
  names: readonly string[],
  sourceNames: readonly string[],
): boolean {
  if (canceledValue.test(clause) || hypotheticalValue.test(clause))
    return false;
  const text = normalized(clause);
  const targets = intent.scope ? [intent.scope] : names;
  if (
    (targets.length && !targets.some((name) => includesName(text, name))) ||
    (intent.item && !includesName(text, intent.item))
  )
    return false;
  const field = amountWords[intent.field];
  const localNames = targets.map((name) => name.replaceAll(" ", "[\\s'’-]+"));
  const scopedField = localNames.length
    ? `(?:\\s+(?:for|of)\\s+(?:the\\s+)?(?:${localNames.join("|")})\\b)?`
    : "";
  const ownedPurpose = String.raw`(?:\s+for\s+(?:its|their|our|the) [\p{L}\p{N}'’-]+(?:\s+[\p{L}\p{N}'’-]+){0,3}(?=\s+(?:is|was|are|were|stands|stood|remains?)\b))?`;
  const claim = new RegExp(
    `\\b${field}\\b${scopedField}${ownedPurpose}(${amountConnector})(${monetaryAmount}|${bareAmount})`,
    "giu",
  );
  for (const match of clause.matchAll(claim)) {
    const connector = match[1] ?? "";
    const value = match[2] ?? "";
    if (
      !new RegExp(`^${monetaryAmount}$`, "iu").test(value) &&
      (!/[=:]|\b(?:is|was|were|stands|stood|at|set)\b/iu.test(connector) ||
        (/^\d{4}$/u.test(value) && /\bfor\b/iu.test(connector)))
    )
      continue;
    if (
      ownsAmount(
        clause,
        match.index,
        match.index + match[0].length,
        targets,
        sourceNames,
      )
    )
      return true;
  }
  const adjectiveAmount = new RegExp(
    `${monetaryAmount}\\s+(?:overall\\s+|total\\s+|estimated\\s+|proposed\\s+)?${field}\\b`,
    "giu",
  );
  for (const match of clause.matchAll(adjectiveAmount)) {
    if (
      ownsAmount(
        clause,
        match.index,
        match.index + match[0].length,
        targets,
        sourceNames,
      )
    )
      return true;
  }
  const free = freeAmount.exec(clause);
  return (
    intent.field !== "budget" &&
    intent.field !== "valuation" &&
    Boolean(
      free &&
      ownsAmount(
        clause,
        free.index,
        free.index + free[0].length,
        targets,
        sourceNames,
      ),
    )
  );
}

/** Existing revision, owner, and review eligibility checks still govern every quotation. */
export function matchesValueClaim(
  intent: ValueIntent,
  quote: string,
  entities: readonly string[] = [],
  sourceEntities: readonly string[] = [],
): boolean {
  const names = entities.map(normalized).filter(Boolean);
  const sourceNames = sourceEntities.map(normalized).filter(Boolean);
  return clauses(quote).some((clause, index, passages) =>
    intent.kind === "actor"
      ? actorClaim(intent, clause) &&
        !acquisitionRetracted.test(passages[index + 1] ?? "")
      : amountClaim(intent, clause, names, sourceNames) &&
        !retractedAmount.test(passages[index + 1] ?? ""),
  );
}
