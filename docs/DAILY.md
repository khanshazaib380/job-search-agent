# Daily routine

About 30–90 minutes a day. Claude searches, scores, writes and tracks; you
choose, check, submit and send.

## Looking beyond Germany

- `./jobs scan --countries NL,SE` or `--europe` (free). Then `./jobs coverage` to see which countries were searched well.
- The digest gets a ranked Europe section. Permit, language and salary come from the posting text only; open the posting before relying on them.
- Details: [EUROPE.md](EUROPE.md).

## Every weekday

| When | Do | Time |
| --- | --- | --- |
| 07:30 | The scan runs by itself (`./jobs schedule`, or `./jobs schedule --europe` for Germany + Europe). | 0 |
| Morning | `./jobs start`, type `morning`, pick jobs from the shortlist. | 10 min |
| Midday | `prepare <company>` for each pick: read the CV changes and answers, approve, check the filled form, click Submit, tell Claude "submitted". Type `/clear` between jobs. | 5–10 min each |
| Evening | `outreach`: check and send the drafted LinkedIn messages and emails yourself. | 20–30 min |

On a busy study day, do only the morning shortlist and the evening outreach.

## Every week

- **Monday:** `weekly review` in Claude: replies, follow-ups due, what is working.
- **Wednesday:** add 5 companies to `my-data/targets.md` and ask Claude to run discover.
- **Friday:** `./jobs backup`.

## Every month

- `./jobs scan monthly` (Google Jobs), then `morning` as usual.
- `./jobs update` to see whether a new engine version is out.

## Staying inside Claude Pro

- One job per conversation, then `/clear`.
- `/model sonnet` for `morning` and `outreach`; switch back for CV and answers.
- Type `/status` to see how much of your allowance is left. Limits reset every
  5 hours, with a weekly cap on top, so spread work over the day.

## When something happens

- **A reply arrives:** paste it into Claude ("I got this reply from …").
- **An interview:** `interview-prep <company>` a few days before.
- **A full-time offer:** `got offer <company>`: salary vs Blue Card threshold, then
  the permit-switch checklist. Start work only once the new permit is issued.
