---
name: hip-attribution
description: "Propose which HIPs a TCK test specification covers, with verifiable citations. Use when backfilling or reviewing HIP frontmatter and section markers in hiero-sdk-tck, or when writing a new test specification and deciding which HIP it belongs to."
---

# HIP attribution

Produce a reviewable proposal for which HIP a test specification covers, so a human adjudicates judgement calls rather than reading whole HIPs.

Read `docs/test-specifications/HipLinkage.md` in the TCK repo first — it is the authority on the rules. This skill is the procedure for applying them.

## Inputs

- **HIP documents:** a clone of `hiero-ledger/hiero-improvement-proposals`; the files are `HIP/hip-<number>.md`.
- **TCK repo:** specifications under `docs/test-specifications/<service>/`.

## The question you are answering

For one HIP, two separate things:

1. **Which requests does it create?** The HIP is the reason the transaction or query exists at all. → whole-specification claim, `hip: [N]` in frontmatter.
2. **Which existing properties does it change?** The request already existed; the HIP added or altered one field. → property claim, `HIP: [N]` marker inside that property's section.

HIP-904 is the worked example of both: it created the airdrop and token-reject transactions, and separately added the `-1` sentinel to `maxAutomaticTokenAssociations` on four pre-existing requests. Tagging those four whole specifications would attribute all of their tests to it.

## Procedure

1. **Read the HIP's Abstract and Specification sections.** These state what it introduces. Ignore Rationale and Motivation — they discuss adjacent requests without changing them.
2. **List the protobuf messages it defines or modifies.** A `message XxxTransactionBody` block is the strongest signal of a HAPI surface change. Note that a modified message is displayed the same way as a new one — read the surrounding prose to tell which.
3. **Map each to a specification** under `docs/test-specifications/`. Do not infer the path from the message name: TCK filenames do not match HAPI names, so `TokenClaimAirdrop` is `TokenAirdropClaimTransaction.md`. Search the directory — and if you get it wrong, the validator suggests the closest real filenames rather than only reporting the miss.
4. **For a property claim, read the target file's actual `###` headings** and use one verbatim. The same field is named differently across services — `Max Automatic Associations` in contract specs, `Max Automatic Token Associations` in crypto specs.
5. **Quote the HIP for every claim.** Verbatim, 25 characters or more, and it must be the sentence that justifies the claim — not a nearby one.
6. **Emit the proposal** in the schema below.
7. **Run the validator and fix what it reports.** Iterate until it passes.

## Rules

- **The introducing HIP only.** Not every HIP that mentions the request. Fee, metering and block-stream HIPs reference dozens of transactions without changing any of them; attributing all of them makes every number meaningless.
- **No claim is the normal answer.** Much of the crypto, file and contract surface, and all of the consensus service, is original HAPI with no HIP behind it. An empty proposal is a valid result — emit it with `creates` and `modifies` both empty.
- **Declare only the current HIP.** If it replaces another (HIP-904 replaces 655 and 777), the replacement's coverage counts for both; consumers expand the chain from the HIP documents. Do not list superseded numbers.
- **Never guess.** If the HIP does not clearly state that it created or changed something, set `confidence` to `low` and explain in `notes`. A wrong tag silently inflates a HIP's coverage and nobody will catch it; a missing one is visibly missing.
- **Out-of-scope HIPs exist.** `type: Informational` or `Process`, and `category: Application` or `Mirror`, generally have no TCK surface. Say so in `notes` rather than forcing a mapping.

## Output schema

```json
{
  "hip": 904,
  "confidence": "high",
  "creates": [
    {
      "spec": "docs/test-specifications/token-service/TokenAirdropTransaction.md",
      "quote": "verbatim sentence from the HIP justifying this claim"
    }
  ],
  "modifies": [
    {
      "spec": "docs/test-specifications/contract-service/ContractCreateTransaction.md",
      "section": "Max Automatic Associations",
      "quote": "verbatim sentence from the HIP justifying this claim"
    }
  ],
  "notes": "anything a reviewer needs, and the reason for any low confidence"
}
```

`confidence` is `high`, `medium` or `low`. A `creates` entry must not carry a `section` — it covers the whole specification.

## Validate

Clone the HIP documents once, then validate from the TCK repository root:

```bash
git clone --depth 1 https://github.com/hiero-ledger/hiero-improvement-proposals.git /tmp/hips
npm run validate-hip-proposal -- --hips /tmp/hips/HIP proposal.json
```

`examples/hip-336.json` is a validated proposal to copy the shape from.

It checks that the HIP file exists and matches its own `hip:` frontmatter, that every quote appears verbatim in the HIP, that every specification path exists, and that every section names a real heading — suggesting near-matches when it does not.

**A passing validation means the proposal is self-consistent, not that it is correct.** It rules out fabricated quotes and invented headings. Whether the HIP genuinely introduced that request is the judgement a human still confirms.

## Hand off

Your output is a proposal, not a change. **Do not edit specification files** — applying an attribution happens after a human has adjudicated it.

Report per HIP: the validated proposal, its confidence, and anything uncertain. Flag explicitly for adjudication by SDK leads:

- any `low` or `medium` confidence proposal
- a HIP whose change has no property section to mark — new response codes, fee or behavioural changes have nowhere natural to go, and will otherwise read as uncovered
- a request that appears to have no specification at all, which is a coverage gap rather than an attribution question

What happens next — adjudication, applying the agreed set per service directory, recording `hip: []` for specifications with no HIP, and verifying — is described under "Backfilling attributions" in `docs/test-specifications/HipLinkage.md`.
