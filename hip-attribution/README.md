# HIP attribution batches

**Files here are transient.** They are the review surface for a backfill campaign, not a record. Once a batch has been applied, delete it — the declarations in the specifications are the mapping, and a second copy of it can disagree.

The rules for what to declare are in [HipLinkage.md](../docs/test-specifications/HipLinkage.md).

## The loop

**1. Draft.** The `hip-attribution` skill reads one HIP and proposes which requests it created and which properties it changed, citing a verbatim quote for each claim. Batches land here.

```bash
npm run validate-hip-proposal -- --hips <hip-repo>/HIP hip-attribution/batch-*.json
```

Validation confirms every quote appears verbatim in its HIP and every property names a real section heading. It proves a batch is self-consistent — not that it is correct.

**2. Verify and edit.** A human reads each quote against its claim and decides. This file is the thing to change: correct a HIP number, fix a section, delete a claim that does not hold, lower a confidence. One claim per entry, so a reviewer can act on one without disturbing the rest. Re-run the validator after editing.

**3. Map.** Apply the reviewed batch to the specifications:

```bash
npm run apply-hip-proposals -- --dry-run    # show what would change
npm run apply-hip-proposals
npm run hip-report                          # verify
```

The applier only transcribes what the batch says; it decides nothing. `--confidence high` applies only high-confidence proposals, which is useful while lower-confidence ones are still being adjudicated.

Then delete the batch file in the same pull request that applies it.

## Format

```json
{
  "generatedBy": "hip-attribution skill",
  "hipRepoCommit": "abc1234",
  "generatedAt": "2026-08-11",
  "proposals": [
    {
      "hip": 1064,
      "confidence": "high",
      "creates": [{ "spec": "docs/…/NodeCreateTransaction.md", "quote": "…" }],
      "modifies": [
        { "spec": "docs/…/NodeCreateTransaction.md", "section": "DeclineReward", "quote": "…" }
      ],
      "notes": "why, and the reason for any low confidence"
    }
  ]
}
```

`creates` means the HIP is why the request exists, and becomes `hip: [N]` frontmatter. `modifies` means the HIP added or changed that one property, and becomes a `HIP: [N]` marker inside its section. A `creates` claim must not name a section. Record `hipRepoCommit`: HIPs are edited after publication, so a quote verified today may not match later.
