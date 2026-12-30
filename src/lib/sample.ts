/** A made-up npm lockfile with duplicates, a deprecated package and an install script. */
export const sampleLock = JSON.stringify({
  name: 'sample-shop',
  lockfileVersion: 3,
  packages: {
    '': {
      name: 'sample-shop',
      dependencies: { react: '^18.3.1', 'old-http': '^2.0.0', 'form-kit': '^4.1.0', 'chart-kit': '^1.2.0' },
      devDependencies: { 'fast-bundler': '^5.0.0' },
    },
    'node_modules/react': { version: '18.3.1', license: 'MIT', dependencies: { 'loose-envify': '^1.1.0' } },
    'node_modules/loose-envify': { version: '1.4.0', license: 'MIT', dependencies: { 'js-tokens': '^4.0.0' } },
    'node_modules/js-tokens': { version: '4.0.0', license: 'MIT' },
    'node_modules/old-http': { version: '2.88.2', license: 'Apache-2.0', deprecated: 'No longer maintained.', dependencies: { 'form-data': '~2.3.2', uuid: '^3.3.2' } },
    'node_modules/form-data': { version: '4.0.1', license: 'MIT' },
    'node_modules/old-http/node_modules/form-data': { version: '2.3.3', license: 'MIT' },
    'node_modules/uuid': { version: '3.4.0', license: 'MIT', deprecated: 'Please upgrade to version 7 or higher.' },
    'node_modules/form-kit': { version: '4.1.3', license: 'MIT', dependencies: { lodash: '^4.17.21', 'form-data': '^4.0.0' } },
    'node_modules/lodash': { version: '4.17.21', license: 'MIT' },
    'node_modules/chart-kit': { version: '1.2.0', license: 'BSD-3-Clause', dependencies: { lodash: '^3.10.0', 'color-math': '^2.0.0' } },
    'node_modules/chart-kit/node_modules/lodash': { version: '3.10.1', license: 'MIT' },
    'node_modules/color-math': { version: '2.0.1', license: 'ISC' },
    'node_modules/fast-bundler': { version: '5.4.0', license: 'MIT', dev: true, hasInstallScript: true },
  },
});
