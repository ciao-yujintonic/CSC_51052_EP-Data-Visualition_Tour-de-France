# Data notes (checked 2026-12-10)

## Sources

| File | Content | Used for |
|---|---|---|
| `data/raw/TDF_Stages_History.csv` | Per stage: start, end, winner, four jerseys | Stage facts and results |
| `data/raw/TDF_Riders_History.csv` | Final GC since 1903 | GC history |
| `data/riders/pcs_startlists.csv` | 2022-2026 riders, teams, nationality, URLs | **Source of rider and team ids** |
| `data/riders/rider_profiles.json` | 403 of 427 riders | Name, nationality |
| `data/riders/rider_tdf_history.csv` | GC rows already linked to rider ids | Rider drawer history |
| `data/routes/manifest.csv`, GPX | Routes and elevation | Map, profile |

## Ids and matching (`js/riders.js`)

Rider id = slug of `rider_url`; team id = slug of `team_url` (team ids include the year).
Names are matched within the same year, ignoring case, accents and word order; extra
middle or second surnames are allowed if only one rider fits. Ambiguous or unknown
names get `id: null`.

Result for 2022-2026: all 523 rider references in the stage file (winners and jerseys)
and all 105 team references match.

`stage.result` = `{ winner, team, yellow, green, polka, white }`, each `{ name, id }` or
`null`. For a team time trial `winner` is `null` and only `team` is set.

## Limits

- **2022 stage 1** has four CSV rows. Two are labelled "Transfert"; the other two differ
  in jerseys, and the second repeats stage 2's. The app drops "Transfert" rows and uses
  the first remaining one. Worth checking against an official source.
- **Stage results** are only the top 10, collected from Wikipedia by
  `scripts/build_results.py` (CC BY-SA 4.0, must be credited). All individual winners
  match the stage file. 2026 stage 1 is a team time trial and has no rider rows.
- **No stage type** column.
- **No age, height or weight**: those fields are all empty.
- **No rider photos**: `rider_profiles.json` has image paths, but the files are not in the repo.
- **GC history links** in `rider_tdf_history.csv` are partly name/bib candidates (see its
  `identity_match` column and `rider_collection_audit.json`), not verified identities.

## Open decision: stage type

Either hand-label the 105 stages from an official source (accurate, about an hour), or
derive it from the GPX (climbing and distance; automatic but approximate, and elevation
gain from this data is noisy).
