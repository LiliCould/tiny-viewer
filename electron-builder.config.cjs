const APP_NAME = 'tiny-viewer';

/** 集中管理 Windows 打包身份、资源与 NSIS 安装器选项。 */
module.exports = {
  appId: 'cn.lilicould.tinyviewer',
  productName: APP_NAME,
  executableName: APP_NAME,
  directories: {
    output: 'dist',
    buildResources: 'build',
  },
  files: ['out/**', 'package.json'],
  extraResources: [
    { from: 'build/icon.png', to: 'icon.png' },
    { from: 'build/icon-dark.png', to: 'icon-dark.png' },
  ],
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'build/icon.ico',
    artifactName: '${productName}-${version}-${arch}-setup.${ext}',
    forceCodeSigning: false,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    selectPerMachineByDefault: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: APP_NAME,
    include: 'build/installer.nsh',
    multiLanguageInstaller: true,
    installerLanguages: ['zh_CN', 'en_US'],
    displayLanguageSelector: true,
    uninstallDisplayName: APP_NAME,
    deleteAppDataOnUninstall: false,
  },
};
