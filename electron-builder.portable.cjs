module.exports = {
  appId: 'com.akis.reader',
  productName: 'Akis',
  electronVersion: '44.5.1',
  toolsets: { nsis: '1.2.1' },
  win: {
    target: [{ target: 'portable', arch: ['x64'] }],
    icon: 'public/app.ico',
    signAndEditExecutable: false,
    signExecutable: false,
  },
  portable: {
    artifactName: 'Akis-Windows-Portable.exe',
    requestExecutionLevel: 'user',
    // Use a separate temporary folder for each launch; NSIS removes it on exit.
    unpackDirName: true,
  },
};
