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

## Known limits

**Some HIP changes have no property section.** New response codes, fee changes and behavioural changes have nowhere natural to put a marker, so those HIPs may read as uncovered even where tests exercise them.

**Property names are not consistent between services.** The same field is `Max Automatic Associations` in the contract specs and `Max Automatic Token Associations` in the crypto specs, so do not rely on matching names when deciding where a marker goes.

**Attribution is a judgement, and it is maintained.** New specifications and new HIPs both need declaring as they arrive. `npm run hip-report` enforces the *form* of a declaration; nothing can enforce that one is present, or that it is right.
