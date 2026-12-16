const fs = require('node:fs');
const path = require('node:path');

/**
 * @file Jest setup of the integrator. The engine specs live in src. The specs of the domain
 * configuration live next to it in configuration/ (not in git), so that folder is searched too
 * when it is there.
 */

const roots = ['<rootDir>/src'];
if (fs.existsSync(path.join(__dirname, 'configuration'))) roots.push('<rootDir>/configuration');

module.exports = {
  extensionsToTreatAsEsm: ['.ts'],
  clearMocks: true,
  testEnvironment: 'node',
  testTimeout: 20000,
  roots,
  testMatch: ['**/?(*.)+(spec|test).[tj]s?(x)'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.ts?$': [
      'ts-jest',
      {
        diagnostics: false,
        useESM: true,
        tsconfig: 'tsconfig.jest.json',
      },
    ],
  },
};
