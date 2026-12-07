// Microsoft Store (MSIX) packaging. Run on Windows: `npm run package:store`.
// Identity values come from Partner Center → Product management → Product identity.
// The Store signs the package itself, so no certificate is needed for submission.
const id = {
  identityName: process.env.MSIX_IDENTITY_NAME || 'MetadataReviewer.Test',
  publisher: process.env.MSIX_PUBLISHER || 'CN=MetadataReviewerTest',
  publisherDisplayName: process.env.MSIX_PUBLISHER_DISPLAY_NAME || 'Metadata Reviewer (test build)',
};

module.exports = {
  appId: 'org.metadatareviewer.app',
  productName: 'Metadata Reviewer',
  copyright: 'MIT License',
  directories: { output: 'release-store', buildResources: 'build' },
  files: ['dist/**', 'electron/**', 'package.json', '!**/*.map'],
  extraResources: [{ from: 'demo', to: 'demo' }],
  asarUnpack: ['node_modules/exiftool-vendored.exe/**'],
  win: { target: [{ target: 'appx', arch: ['x64'] }], icon: 'build/icon.ico' },
  appx: {
    ...id,
    applicationId: 'MetadataReviewer',
    displayName: 'Metadata Reviewer',
    backgroundColor: '#24508a',
    showNameOnTiles: true,
    languages: ['en-US'],
    capabilities: ['runFullTrust'],
  },
};
