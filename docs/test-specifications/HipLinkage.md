---
title: HIP Linkage
nav_order: 10
---

# HIP Linkage

Test specifications declare which HIPs they cover. This lets us answer two questions directly, instead of inferring them from pull request text: **which HIPs have TCK coverage defined**, and **which HIPs have none**.

The declaration is the linkage only. It says nothing about whether tests pass — see [What this does not mean](#what-this-does-not-mean).

## Where a HIP is declared

There are two placements, because HIPs change specifications in two different ways.

### The whole specification

Use frontmatter when the HIP is why the request exists at all. HIP-904 created the airdrop transactions, so the whole specification is attributed to it:

```yaml
---
title: Token Airdrop Transaction
hip: [904]
parent: Token Service
---
```

### A single property

Use a marker inside the property's section when the HIP only added or changed that one property. HIP-904 also added the `-1` sentinel to `maxAutomaticTokenAssociations` on contracts and accounts — but it did not create those transactions, so tagging the whole file would attribute every one of their tests to the HIP:

```markdown
### **Max Automatic Associations**

HIP: [904]

- The maximum number of tokens that can be auto-associated with this smart contract.
```

The marker sits on its own line, directly under the section heading it applies to. Markers inside fenced code blocks are ignored, so protobuf snippets are safe.

## The form

In both places the value is a **list of bare HIP numbers**, even for a single HIP:

```yaml
hip: [904]
hip: [904, 1261]
```

This is the same form the HIP documents use for their own `hip:` field, so a consumer joins on the number with nothing to strip. Prefixed (`HIP-904`), quoted (`"904"`) and bare-scalar (`hip: 904`) forms are rejected rather than corrected — one form in the source means no consumer has to normalise, and downstream tools read these files directly.

Run `npm run hip-report` to check. It fails on any other spelling and names the file and the expected form. The same check runs in CI.

## Which HIP to declare

**The HIP that introduced the request or the property.** Not every HIP that touches it. Many HIPs mention a transaction without changing it, and a fees or metering HIP may reference dozens — attributing all of them makes every number meaningless.

**Nothing, if the request predates the HIP process.** Much of the crypto, file and contract surface, and all of the consensus service, is original HAPI with no HIP behind it. An empty `hip:` is the correct and expected answer there.

**Leave it off rather than guessing.** A wrong tag silently inflates that HIP's coverage and nobody will catch it. A missing one is visibly missing.

### Recording "no HIP applies"

These two states are different, and the distinction matters while backfilling:

| Frontmatter | Meaning |
|---|---|
| `hip: []` | Someone decided, and no HIP applies |
| no `hip:` key | Nobody has decided yet |

Use `hip: []` once you have checked and concluded that nothing applies. Without it, a partly-tagged repository looks identical to one where no HIP applies anywhere, and the reported gaps are noise. `npm run hip-report` prints how many specifications are still unadjudicated.

### Superseded HIPs

**Declare only the current HIP.** Coverage of a HIP that replaces another counts as coverage of what it replaced — HIP-904 replaces HIP-655 and HIP-777, so tagging `904` covers all three.

Do not list the superseded numbers. The `replaces` and `superseded-by` relationships are recorded in the HIP documents themselves, and consumers expand the chain from there. Copying that graph into spec files would create a second copy of it that can drift out of step.

## What this does not mean

**Not completion.** A declared HIP means test specifications exist for it, not that the tests pass, and not that any particular SDK implements it. Pass and fail are per-SDK and per-run; they come from the compatibility workflows, not from this declaration.

**Not a percentage.** Do not compute one from this data. Attribution is per specification or per property, so the number of tests behind a tag varies by orders of magnitude — a whole-specification tag can cover a hundred tests while a property marker covers three.

## Backfilling attributions

Most specifications predate this convention, so their declarations have to be added retrospectively. The work is deliberately split into three steps, so that the judgement happens in one place and the editing in another: **a draft is generated, a human verifies and changes it, and the result is mapped into the specifications mechanically.** Batches live in [`hip-attribution/`](../../hip-attribution/README.md) for the duration of a campaign and are deleted once applied.

**1. Generate a draft.** The `hip-attribution` skill in `.claude/skills/` reads one HIP and proposes which requests it created and which properties it changed, citing a verbatim quote for each claim. `npm run validate-hip-proposal` then checks that every quote really appears in the HIP and that every section names a real heading, so fabricated mappings and invented headings never reach a reviewer.

**2. Verify and change.** Validation proves a proposal is *self-consistent*, not *correct* — the remaining question is whether the quote actually supports the claim, which takes a minute or two per HIP with the citation in hand. The batch file is the thing to edit: correct a HIP number, fix a section, delete a claim that does not hold, lower a confidence. One claim per entry, so acting on one does not disturb the rest. Re-run the validator afterwards.

Send these to the SDK leads named in this document's process rather than deciding alone:

- anything the proposal marked `low` or `medium` confidence
- a HIP whose change has no property section to mark — new response codes, fee and behavioural changes have nowhere natural to go
- a request that appears to have no specification at all, which is a coverage gap rather than an attribution question

**3. Map into the specifications.** `npm run apply-hip-proposals` transcribes the reviewed batch into frontmatter and section markers — `--dry-run` first, and `--confidence high` while lower-confidence claims are still being settled. It decides nothing, so a claim that reaches a specification is one the batch says, and re-running is safe: applying the same batch twice changes nothing.

Prefer one pull request per service directory, and delete the batch file in the pull request that applies it.

### Reviewing a generated proposal

A proposal is only reviewable if a maintainer who was not there when it was generated can check it, and change it, without redoing the work.

**Review the applied diff, not the proposal file.** The declaration in the specification *is* the mapping, so the pull request diff shows exactly what will land — and a reviewer can correct a wrong HIP number or a misplaced marker with a suggested change on the line itself, using the same mechanism as any other review. Intermediate proposal files are an artefact of generating the claims, not the thing to review; they are worth attaching to the pull request so anyone can re-run `npm run validate-hip-proposal` and reproduce the checks, but they should not be merged. Two copies of a mapping can disagree.

**Put the evidence in the pull request description**, one row per claim: HIP, specification, property, confidence, and the verbatim quote that justifies it. Reading a quote against a claim takes moments; finding the quote takes twenty minutes. The quote is already known to exist because the validator checked it, so the only question left is whether it supports the claim.

**Record provenance**: that the claims were machine-generated, which tool produced them, and the commit of the HIP repository they came from. HIPs are edited after publication, so a quote verified today may not match later.

Keep confidence visible per claim. Attention should go first to anything below high confidence, then to claims attributing many properties to one HIP, since those compound if wrong.

Whatever a reviewer changes, `npm run hip-report` still enforces the form, so a hand-edited declaration cannot end up malformed.

**4. Record the negatives.** Set `hip: []` on every specification that was checked and found to have no HIP. Skipping this is what leaves the report unable to distinguish a gap from an unfinished sweep.

**5. Verify.** `npm run hip-report` reports the attributed and unadjudicated counts, and CI fails on a malformed declaration.

Reviewers of a step 3 pull request should check it against the agreed adjudication, and not reopen the attribution question — that is what step 2 was for.

## Known limits

**Some HIP changes have no property section.** New response codes, fee changes and behavioural changes have nowhere natural to put a marker, so those HIPs may read as uncovered even where tests exercise them.

**Property names are not consistent between services.** The same field is `Max Automatic Associations` in the contract specs and `Max Automatic Token Associations` in the crypto specs, so do not rely on matching names when deciding where a marker goes.

**Attribution is a judgement, and it is maintained.** New specifications and new HIPs both need declaring as they arrive. `npm run hip-report` enforces the *form* of a declaration; nothing can enforce that one is present, or that it is right.
