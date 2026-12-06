# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## What is signed

Only Windows builds of Metadata Reviewer that are produced from this repository by the GitHub Actions workflow in [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml). Nothing built outside that workflow, and no third-party binaries we did not build, is submitted for signing under this project's certificate. Bundled third-party components (Electron, ExifTool) keep their own upstream signatures where they have them.

## Team roles

| Role | Members |
|---|---|
| Committers and reviewers | [granudinho](https://github.com/granudinho) |
| Approvers | [granudinho](https://github.com/granudinho) |

Every signing request is approved manually by an approver. All team members use multi-factor authentication on GitHub and SignPath.

## Privacy

Metadata Reviewer does not transfer any information to any networked system. See the [privacy policy](PRIVACY.md).
