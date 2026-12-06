# Metadata Reviewer

An offline desktop tool that helps courts, attorneys and examiners see what a file's metadata can prove, and where that proof stops.

It puts into practice the five-question framework from the research paper *Beyond the Visible Record: A Practical Framework for Evaluating Metadata in Court* (Russell, Lao and Russell, in submission). Each piece of evidence is tested against five questions: **source, meaning, integrity, attribution and corroboration**. Every claim ends with a conclusion no broader than the evidence supports.

![Dashboard](docs/screenshots/dashboard.png)

## The paper behind it

This software is the companion tool to the research paper **"Beyond the Visible Record: A Practical Framework for Evaluating Metadata in Court"** by Jon David Russell, Al Lao and Randall Jesus Russell (CYVORA). The paper is **currently in submission**. Once it's published, a citation and link will be added here.

The paper argues that metadata should be evaluated against the specific claim it is offered to support, through five connected questions:

| Question | What it asks |
|---|---|
| Source | What generated the metadata? |
| Meaning | What event does the field record? |
| Integrity | How was the evidence preserved? |
| Attribution | What connects the evidence to a person? |
| Corroboration | What supports or challenges the inference? |

Metadata Reviewer turns that framework into a working tool. It answers source, meaning and integrity automatically where the file allows it, and guides the user through attribution and corroboration, which need human judgment and other evidence.

> Prototype. It helps you reason about evidence. It does not decide admissibility or weight, and it is not a substitute for a qualified forensic examiner.

## What it does

- **Case manager.** Create a case, add evidence by dragging files in, and keep everything in one encrypted case file.
- **Evidence inspectors by type:**
  - **Photos:** device, capture times side by side, time-zone offset, GPS, editing software, thumbnail.
  - **Word, Excel and PowerPoint files:** author fields, internal dates, editing time, revision number, template, tracked changes, comments, editing-session IDs, macros.
  - **PDF:** producer and creator, each saved revision side by side (incremental saves), XMP history, signatures.
  - **Email (.eml):** fields the sender wrote kept apart from the route added by servers, hop by hop, plus SPF, DKIM and DMARC results and attachment fingerprints.
  - **Network logs (.log, .csv, .json):** time basis (with or without a zone), originating hosts, forwarded copies, IP summary, a filterable entry table.
  - **Any file:** file system times and every field ExifTool can read (thousands of formats).
- **Connections between exhibits.** The tool finds where two pieces of evidence agree or conflict (close in time, same place, same device, same IP address, same names, identical files or email attachments) and shows them on an evidence map. Each connection says whether the two records are truly independent: an edited copy of a photo agreeing with its original is flagged as the same source, not corroboration. You can confirm or dismiss suggestions, link exhibits by hand with your own explanation, and add a connection to a claim's corroboration in one click.
- **Five-question findings.** Each finding says what was observed, what it supports, and what it does not show. There are no scores and no verdicts.
- **Claims.** State the proposition, link the evidence, tick the findings that bear on it, separate the file, device, account and person, list corroborating records and whether each is independent, then record a conclusion. When new evidence arrives, the earlier conclusion is kept and a revised version records what changed.
- **Timeline.** Every time value in the case, labelled with the clock that produced it. Times with no known zone are flagged.
- **Case history.** An append-only, hash-chained log of every action, with a button to verify the chain.
- **Report.** Export a court-ready PDF or HTML report with each claim's five-question record and every file's SHA-256.

## Screenshots

| Five-question findings | Email header route |
|---|---|
| ![Photo findings](docs/screenshots/photo-findings.png) | ![Email](docs/screenshots/email.png) |
| **PDF revisions side by side** | **Claim with versioned conclusion** |
| ![PDF](docs/screenshots/pdf.png) | ![Claim](docs/screenshots/claim.png) |
| **Connections map** | **Timeline with clock basis** |
| ![Connections](docs/screenshots/connections.png) | ![Timeline](docs/screenshots/timeline.png) |
| **Court-ready report** | |
| ![Report](docs/screenshots/report.png) | |

## Privacy and security

- **Nothing leaves the computer.** There is no server, account or analytics, and the app blocks all network requests.
- **No database.** A case is a single `.mrcase` file that you hold, copy or delete.
- **Encryption.** AES-256-GCM, with the key derived from your passphrase using scrypt (N=2^17, r=8, p=1). The passphrase is never stored. If you lose it, nobody can open the case.
- **Evidence is never modified.** Files are only read, and each is fingerprinted with SHA-256 when added. "Verify fingerprints" re-checks them later.
- **Auto-lock** after 15 idle minutes once the case is saved.

## Download

Download the portable Windows build from [Releases](https://github.com/granudinho/metadata-reviewer/releases). Windows builds are made by GitHub Actions from this repository. Code signing is being set up: free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/). See the [code signing policy](CODE_SIGNING_POLICY.md) and the [privacy policy](PRIVACY.md).

## Run it

**Windows (portable build):** unzip `Metadata Reviewer-win32-x64.zip` and run `Metadata Reviewer.exe`. Windows may warn that the app is unrecognised because it is not code-signed. Choose "More info", then "Run anyway". Start with **Try the demo** to load a fictional sample case.

**From source** (Windows, macOS or Linux, Node.js 20 or later):

```
npm install
npm start
```

Other commands:

- `npm run test:engine` runs the metadata engine on the demo files in plain Node.
- `npm run package:win` builds the portable Windows folder in `release/`.
- `"Metadata Reviewer.exe" --self-test` reads the bundled demo files and prints a summary.

## Project layout

```
electron/main.cjs      window, offline lock-down, file dialogs, report export
electron/extract.cjs   metadata extraction (ExifTool, Office XML, PDF, email, logs)
electron/findings.cjs  five-question findings, case-wide checks, timeline
electron/casefile.cjs  encrypted .mrcase format
src/                   React interface (dashboard, inspectors, claims, report)
demo/                  fictional sample evidence
```

## Limits of this prototype

- It reads metadata. It does not recover deleted data, carve disk images or detect pixel-level manipulation.
- Digital signatures are detected but not validated.
- Outlook `.msg`, packet captures (PCAP), video container metadata beyond ExifTool's fields, phone extractions and memory images are future work.
- Case files point to evidence by its path and fingerprint. They do not embed copies of the evidence.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/). Committers, reviewers and approvers: [granudinho](https://github.com/granudinho). Full details: [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md). Privacy: this program does not transfer any information to other networked systems ([privacy policy](PRIVACY.md)).

## Credits

Framework: Jon David Russell, Al Lao and Randall Jesus Russell (CYVORA). Metadata reading by [ExifTool](https://exiftool.org) (Phil Harvey) via exiftool-vendored. Released under the MIT License.
